import { app, BrowserWindow, dialog, ipcMain } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  AUDIO_EXTENSIONS,
  AudioPart,
  AudioSource,
  AudioTags,
  EDIT_SAMPLE_RATE,
  OpenedAudio,
} from "../shared/audio";
import { IPC } from "../shared/types";
import {
  indexMp3,
  makeInfoFrame,
  makeReservoirFrame,
  Mp3Index,
  readTags,
  RESERVOIR_FRAMES,
  writeTags,
} from "./mp3";

// ---------- Audio editor ----------
// Files are only ever read, never changed, until the operator saves. Their
// sound stays on disk: the control window asks for the stretch it needs.

interface OpenSource {
  name: string;
  filePath: string;
  index: Mp3Index;
}

const MAX_FILE_BYTES = 1024 * 1024 * 1024;
const COPY_BYTES = 4 * 1024 * 1024;

const sources = new Map<string, OpenSource>();

/** Converted files, and originals that were saved over while in use */
function workFolder(): string {
  return path.join(app.getPath("userData"), "audio-editor");
}

function workPath(id: string): string {
  return path.join(workFolder(), `${path.basename(id)}.mp3`);
}

function closeSources(): void {
  sources.clear();
  fs.rmSync(workFolder(), { recursive: true, force: true });
}

function addSource(id: string, name: string, filePath: string, index: Mp3Index): AudioSource {
  sources.set(id, { name, filePath, index });
  return { id, name, frames: index.offsets.length };
}

function getSource(id: string): OpenSource {
  const source = sources.get(id);
  if (!source) throw new Error("This recording is no longer open");
  return source;
}

function byteRange(index: Mp3Index, from: number, to: number): { start: number; end: number } {
  return { start: index.offsets[from], end: index.offsets[to - 1] + index.sizes[to - 1] };
}

async function readRange(filePath: string, start: number, end: number): Promise<Buffer> {
  const file = await fs.promises.open(filePath, "r");
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(end - start), 0, end - start, start);
    if (bytesRead < end - start) throw new Error(`${filePath} has changed on disk`);
    return buffer;
  } finally {
    await file.close();
  }
}

async function openAudio(filePath: string): Promise<OpenedAudio> {
  const { size } = await fs.promises.stat(filePath);
  if (size > MAX_FILE_BYTES) throw new Error("File too large");
  const data = await fs.promises.readFile(filePath);
  const name = path.basename(filePath, path.extname(filePath));
  const index = indexMp3(data);
  if (!index) return { kind: "convert-file", name, data };

  const source = addSource(crypto.randomUUID(), name, filePath, index);
  const tags = readTags(data);
  if (index.sampleRate === EDIT_SAMPLE_RATE && !index.mono) return { kind: "ready", source, tags };
  const { sampleRate, samplesPerFrame } = index;
  return { kind: "convert-mp3", source, tags, sampleRate, samplesPerFrame };
}

/** One stretch of the finished file: an optional repair frame, then sound
 * copied from a source. */
interface Piece {
  source: OpenSource;
  from: number;
  to: number;
  reservoir: Uint8Array | null;
  firstFrame: number;
  firstByte: number;
}

async function planPieces(parts: AudioPart[]) {
  const pieces: Piece[] = [];
  let frames = 0;
  let bytes = 0;
  let constantBitrate = true;
  let bitrate: number | null = null;
  let firstSound: Uint8Array | null = null;

  // Parts that follow on from each other in the original need no join.
  const runs: AudioPart[] = [];
  for (const part of parts) {
    const last = runs[runs.length - 1];
    if (last && last.sourceId === part.sourceId && last.end === part.start) last.end = part.end;
    else runs.push({ ...part });
  }

  for (const { sourceId, start: from, end: to } of runs) {
    const source = getSource(sourceId);
    const { index, filePath } = source;
    const before = Math.max(0, from - RESERVOIR_FRAMES);
    const { start, end } = byteRange(index, before, from + 1);
    const lead = await readRange(filePath, start, end);
    const leadFrames: Uint8Array[] = [];
    for (let i = before; i <= from; i++) {
      const at = index.offsets[i] - start;
      leadFrames.push(lead.subarray(at, at + index.sizes[i]));
    }
    const reservoir = makeReservoirFrame(leadFrames);
    firstSound = firstSound ?? leadFrames[leadFrames.length - 1];
    pieces.push({ source, from, to, reservoir, firstFrame: frames, firstByte: bytes });

    // At a constant bitrate frame sizes differ by one byte at most.
    for (let i = from; i < to; i++) {
      bitrate = bitrate ?? index.sizes[i];
      if (Math.abs(index.sizes[i] - bitrate) > 1) constantBitrate = false;
    }
    if (reservoir) constantBitrate = false;
    const sound = byteRange(index, from, to);
    frames += to - from + (reservoir ? 1 : 0);
    bytes += sound.end - sound.start + (reservoir?.length ?? 0);
  }
  if (!firstSound) throw new Error("Nothing to save");

  const positionAt = (frame: number): number => {
    let piece = pieces[0];
    for (const p of pieces) if (p.firstFrame <= frame) piece = p;
    let offset = frame - piece.firstFrame;
    if (offset === 0) return piece.firstByte;
    if (piece.reservoir) offset--;
    const { offsets } = piece.source.index;
    return (
      piece.firstByte +
      (piece.reservoir?.length ?? 0) +
      offsets[piece.from + offset] -
      offsets[piece.from]
    );
  };
  return { pieces, info: makeInfoFrame(frames, bytes, constantBitrate, positionAt, firstSound) };
}

async function isSameFile(a: string, b: string): Promise<boolean> {
  try {
    const [x, y] = await Promise.all(
      [a, b].map((p) => fs.promises.stat(p, { bigint: true }))
    );
    return x.ino === y.ino && x.dev === y.dev;
  } catch {
    return false; // the target doesn't exist yet
  }
}

async function writeAudio(target: string, parts: AudioPart[], tags: AudioTags): Promise<void> {
  const { pieces, info } = await planPieces(parts);
  // Written beside the target and then swapped in, so a full disk or a power
  // cut can't damage a recording that is being saved over.
  const temp = `${target}.tmp`;
  try {
    const out = await fs.promises.open(temp, "w");
    try {
      await out.writeFile(writeTags(tags));
      await out.writeFile(info);
      for (const { source, from, to, reservoir } of pieces) {
        if (reservoir) await out.writeFile(reservoir);
        const { start, end } = byteRange(source.index, from, to);
        for (let at = start; at < end; at += COPY_BYTES) {
          await out.writeFile(
            await readRange(source.filePath, at, Math.min(end, at + COPY_BYTES))
          );
        }
      }
      await out.sync();
    } finally {
      await out.close();
    }

    // Saving over a file that is on the timeline: keep the original aside,
    // so that undo and further edits still work.
    for (const [id, source] of sources) {
      if (!(await isSameFile(source.filePath, target))) continue;
      await fs.promises.mkdir(workFolder(), { recursive: true });
      await fs.promises.copyFile(source.filePath, workPath(id));
      source.filePath = workPath(id);
    }
    await fs.promises.rename(temp, target);
  } catch (error) {
    await fs.promises.rm(temp, { force: true });
    throw error;
  }
}

export function registerAudioEditor(getWindow: () => BrowserWindow | null): void {
  // Left behind if the app was closed with the editor in use
  closeSources();

  const pickFiles = async (options: Electron.OpenDialogOptions): Promise<string[]> => {
    const window = getWindow();
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? [] : result.filePaths;
  };

  ipcMain.handle(IPC.AUDIO_PICK, () =>
    pickFiles({
      title: "Add audio files",
      defaultPath: app.getPath("music"),
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Audio", extensions: AUDIO_EXTENSIONS }],
    })
  );

  ipcMain.handle(IPC.AUDIO_PICK_PHOTO, async (): Promise<Uint8Array | null> => {
    const [filePath] = await pickFiles({
      title: "Choose a photo",
      defaultPath: app.getPath("pictures"),
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp", "gif", "bmp"] }],
    });
    return filePath ? fs.promises.readFile(filePath) : null;
  });

  ipcMain.handle(IPC.AUDIO_OPEN, (_event, filePath: string) => openAudio(filePath));

  ipcMain.handle(IPC.AUDIO_READ, (_event, id: string, from: number, to: number) => {
    const { index, filePath } = getSource(id);
    const { start, end } = byteRange(index, from, to);
    return readRange(filePath, start, end);
  });

  ipcMain.handle(IPC.AUDIO_CONVERTED_APPEND, async (_event, id: string, mp3: Uint8Array) => {
    await fs.promises.mkdir(workFolder(), { recursive: true });
    await fs.promises.appendFile(workPath(id), mp3);
  });

  ipcMain.handle(
    IPC.AUDIO_CONVERTED_FINISH,
    async (_event, id: string, name: string): Promise<AudioSource> => {
      const index = indexMp3(await fs.promises.readFile(workPath(id)));
      if (!index) throw new Error("The file has no sound in it");
      return addSource(id, name, workPath(id), index);
    }
  );

  ipcMain.handle(IPC.AUDIO_CLOSE, () => closeSources());

  ipcMain.handle(
    IPC.AUDIO_SAVE,
    async (_event, parts: AudioPart[], tags: AudioTags): Promise<string | null> => {
      const first = getSource(parts[0].sourceId);
      const converted = path.dirname(first.filePath) === workFolder();
      const folder = converted ? app.getPath("music") : path.dirname(first.filePath);
      const title = tags.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").replace(/[. ]+$/, "").trim();
      const options: Electron.SaveDialogOptions = {
        title: "Save audio",
        defaultPath: path.join(folder, `${title || `${first.name} (edited)`}.mp3`),
        filters: [{ name: "MP3 audio", extensions: ["mp3"] }],
      };
      const window = getWindow();
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return null;
      await writeAudio(result.filePath, parts, tags);
      return result.filePath;
    }
  );
}
