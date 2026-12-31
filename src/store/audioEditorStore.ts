import { create } from "zustand";
import { AudioPart, AudioSource, AudioTags, EMPTY_TAGS } from "../shared/audio";
import { AudioFileError, measurePeaks, openAudioFile, preparePhoto } from "../engine/audioFiles";
import { AudioPlayer, playTimeline } from "../engine/audioPlayer";
import {
  FrameRange,
  keepRange,
  makePart,
  movePart,
  removeRange,
  splitAt,
  totalLength,
} from "../engine/audioTimeline";

interface AudioEditorStore {
  sources: Record<string, AudioSource>;
  /** Loudness of every frame, by source; filled in as the file is read */
  peaks: Record<string, Float32Array>;
  /** Goes up whenever peaks were filled in, to redraw the picture */
  peaksVersion: number;
  parts: AudioPart[];
  past: AudioPart[][];
  future: AudioPart[][];
  tags: AudioTags;
  selection: FrameRange | null;
  /** Where playing starts, in frames */
  playhead: number;
  playing: boolean;
  /** What the editor is busy with, for example converting a file */
  busy: string | null;
  error: string | null;
  savedPath: string | null;

  pickFiles: () => Promise<void>;
  addFiles: (filePaths: string[]) => Promise<void>;
  setSelection: (selection: FrameRange | null) => void;
  setPlayhead: (frame: number) => void;
  removeSelection: () => void;
  keepSelection: () => void;
  split: () => void;
  move: (index: number, step: 1 | -1) => void;
  removePart: (index: number) => void;
  undo: () => void;
  redo: () => void;
  setTag: (field: Exclude<keyof AudioTags, "photo">, value: string) => void;
  pickPhoto: () => Promise<void>;
  removePhoto: () => void;
  togglePlay: () => void;
  stopPlaying: () => void;
  save: () => Promise<void>;
  startOver: () => Promise<void>;
}

const EMPTY = {
  sources: {},
  peaks: {},
  parts: [],
  past: [],
  future: [],
  tags: EMPTY_TAGS,
  selection: null,
  playhead: 0,
  playing: false,
  busy: null,
  error: null,
  savedPath: null,
} satisfies Partial<AudioEditorStore>;

// Lives outside the component tree, so closing the window keeps the work.
let player: AudioPlayer | null = null;
const SAVING = "Saving…";
/** Changes when the editor is emptied, so running work knows to stop */
let session = 0;

/** The frame being heard, or the resting playhead */
export function currentPosition(): number {
  return player?.position() ?? useAudioEditorStore.getState().playhead;
}

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath;
}

export const useAudioEditorStore = create<AudioEditorStore>((set, get) => {
  function stopPlaying() {
    if (!player) return;
    const playhead = Math.round(player.position());
    player.stop();
    player = null;
    set({ playing: false, playhead });
  }

  /** Every change to the timeline goes through here, so it can be undone. */
  function edit(parts: AudioPart[], playhead = get().playhead) {
    if (parts === get().parts) return;
    stopPlaying();
    set({
      past: [...get().past, get().parts],
      future: [],
      parts,
      selection: null,
      playhead: Math.min(playhead, totalLength(parts)),
      savedPath: null,
    });
  }

  function step(from: "past" | "future", to: "past" | "future") {
    const parts = get()[from][get()[from].length - 1];
    if (!parts) return;
    stopPlaying();
    const history = {
      [from]: get()[from].slice(0, -1),
      [to]: [...get()[to], get().parts],
    } as Pick<AudioEditorStore, "past" | "future">;
    set({
      ...history,
      parts,
      selection: null,
      playhead: Math.min(get().playhead, totalLength(parts)),
      savedPath: null,
    });
  }

  async function loadPeaks(source: AudioSource) {
    const started = session;
    const peaks = new Float32Array(source.frames);
    set({ peaks: { ...get().peaks, [source.id]: peaks } });
    try {
      await measurePeaks(
        source,
        (from, piece) => {
          peaks.set(piece, from);
          set({ peaksVersion: get().peaksVersion + 1 });
        },
        () => session !== started
      );
    } catch {
      if (session === started) {
        set({ error: `"${source.name}" could not be read. Was the file moved or deleted?` });
      }
    }
  }

  return {
    ...EMPTY,
    peaksVersion: 0,

    pickFiles: async () => {
      if (get().busy) return;
      await get().addFiles(await window.obh.pickAudioFiles());
    },

    addFiles: async (filePaths) => {
      if (get().busy || filePaths.length === 0) return;
      const started = session;
      const problems: string[] = [];
      set({ error: null });
      for (const filePath of filePaths) {
        const name = fileName(filePath);
        set({ busy: `Opening ${name}…` });
        try {
          const { source, tags } = await openAudioFile(filePath, (fraction) => {
            if (session === started) {
              set({ busy: `Converting ${name}… ${Math.floor(fraction * 100)}%` });
            }
          });
          if (session !== started) return;
          // The first recording's own details are the best starting point.
          const untouched = Object.values(get().tags).every((value) => !value);
          set({
            sources: { ...get().sources, [source.id]: source },
            tags: get().parts.length === 0 && untouched ? tags : get().tags,
          });
          edit([...get().parts, makePart(source.id, 0, source.frames)]);
          void loadPeaks(source);
        } catch (error) {
          if (session !== started) return;
          const reason =
            error instanceof AudioFileError
              ? error.message
              : "it may be damaged, moved, or not a sound file.";
          problems.push(`${name} could not be added: ${reason}`);
        }
      }
      set({ busy: null, error: problems.length > 0 ? problems.join(" ") : null });
    },

    setSelection: (selection) => {
      stopPlaying();
      set(selection ? { selection, playhead: selection.from } : { selection });
    },

    setPlayhead: (frame) => {
      stopPlaying();
      set({ playhead: Math.max(0, Math.min(frame, totalLength(get().parts))) });
    },

    removeSelection: () => {
      const { selection, parts } = get();
      if (selection) edit(removeRange(parts, selection), selection.from);
    },

    keepSelection: () => {
      const { selection, parts } = get();
      if (selection) edit(keepRange(parts, selection), 0);
    },

    split: () => {
      const frame = Math.round(currentPosition());
      edit(splitAt(get().parts, frame), frame);
    },

    move: (index, by) => edit(movePart(get().parts, index, by)),

    removePart: (index) => edit(get().parts.filter((_, i) => i !== index)),

    undo: () => step("past", "future"),
    redo: () => step("future", "past"),

    setTag: (field, value) =>
      set({ tags: { ...get().tags, [field]: value }, savedPath: null }),

    pickPhoto: async () => {
      try {
        const data = await window.obh.pickPhoto();
        if (!data) return;
        const photo = await preparePhoto(data);
        set({ tags: { ...get().tags, photo }, savedPath: null, error: null });
      } catch {
        set({ error: "That picture could not be opened. Try a JPG or PNG photo." });
      }
    },

    removePhoto: () => set({ tags: { ...get().tags, photo: null }, savedPath: null }),

    togglePlay: () => {
      if (get().playing) {
        stopPlaying();
        return;
      }
      const { parts, selection, playhead } = get();
      const end = selection?.to ?? totalLength(parts);
      const inside = playhead >= (selection?.from ?? 0) && playhead < end;
      const start = inside ? playhead : (selection?.from ?? 0);
      if (end <= start) return;
      player = playTimeline(parts, start, end, (error) => {
        player = null;
        set({
          playing: false,
          playhead: selection?.from ?? 0,
          ...(error ? { error: "This recording could not be played." } : {}),
        });
      });
      set({ playing: true });
    },

    stopPlaying,

    save: async () => {
      const { busy, parts, tags } = get();
      if (busy || parts.length === 0) return;
      stopPlaying();
      set({ busy: SAVING, error: null, savedPath: null });
      try {
        const savedPath = await window.obh.saveAudio(parts, tags);
        set({ busy: null, savedPath });
      } catch {
        set({
          busy: null,
          error:
            "The audio could not be saved there. Check that the disk is not full and that the file is not open in another program. Your recordings were not changed.",
        });
      }
    },

    startOver: async () => {
      if (get().busy === SAVING) return;
      session++;
      stopPlaying();
      set(EMPTY);
      await window.obh.closeAudio();
    },
  };
});
