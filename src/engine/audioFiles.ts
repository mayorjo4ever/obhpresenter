import { Mp3Encoder } from "@breezystack/lamejs";
import {
  AudioSource,
  AudioTags,
  EDIT_SAMPLE_RATE,
  EMPTY_TAGS,
  OpenedAudio,
  SAMPLES_PER_FRAME,
} from "../shared/audio";
import { toPcm16 } from "./mp3Recorder";

/** Decoding needs a few earlier frames before the sound comes out right. */
const LEAD_IN_FRAMES = 10;
/** A multiple of 5, so that a piece is a whole number of samples after its
 * sample rate is changed. About 26 seconds. */
const PIECE_FRAMES = 1000;
/** Higher than the recorder's, because this sound is compressed twice */
const CONVERTED_KBPS = 192;
/** Files that aren't MP3 have to be unpacked in memory all at once. */
const MAX_CONVERT_SECONDS = 60 * 60;

/** A problem worded for the operator */
export class AudioFileError extends Error {}

type Stereo = [Float32Array, Float32Array];

// Only decodes, never plays, so one is enough for everything.
let decoder: OfflineAudioContext | null = null;

async function decode(data: Uint8Array): Promise<AudioBuffer> {
  decoder = decoder ?? new OfflineAudioContext(2, 1, EDIT_SAMPLE_RATE);
  return decoder.decodeAudioData(new Uint8Array(data).buffer);
}

/** The sound of frames `from` to `to`, joining exactly onto its neighbours */
export async function decodeFrames(
  sourceId: string,
  from: number,
  to: number,
  samplesPerFrame = SAMPLES_PER_FRAME
): Promise<Stereo> {
  const start = Math.max(0, from - LEAD_IN_FRAMES);
  const buffer = await decode(await window.obh.readAudio(sourceId, start, to));
  const wanted = Math.round((to - from) * samplesPerFrame);
  const skip = Math.max(0, buffer.length - wanted);
  return [
    buffer.getChannelData(0).subarray(skip),
    buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0).subarray(skip),
  ];
}

/** Fills in the loudest sample of every frame, a piece at a time */
export async function measurePeaks(
  source: AudioSource,
  onPiece: (from: number, peaks: Float32Array) => void,
  isCancelled: () => boolean
): Promise<void> {
  for (let from = 0; from < source.frames && !isCancelled(); from += PIECE_FRAMES) {
    const to = Math.min(source.frames, from + PIECE_FRAMES);
    const [left, right] = await decodeFrames(source.id, from, to);
    const peaks = new Float32Array(to - from);
    for (let i = 0; i < left.length; i++) {
      const loudness = Math.max(Math.abs(left[i]), Math.abs(right[i]));
      const frame = Math.floor(i / SAMPLES_PER_FRAME);
      if (loudness > peaks[frame]) peaks[frame] = loudness;
    }
    if (!isCancelled()) onPiece(from, peaks);
  }
}

/** Encodes in short bursts, so the slides stay responsive meanwhile */
async function encode(
  encoder: Mp3Encoder,
  [left, right]: Stereo,
  id: string,
  onProgress: (fraction: number) => void
): Promise<void> {
  const step = SAMPLES_PER_FRAME * 20;
  let pending: Uint8Array[] = [];
  let burstStart = performance.now();
  for (let at = 0; at < left.length; at += step) {
    pending.push(
      new Uint8Array(
        encoder.encodeBuffer(
          toPcm16(left.subarray(at, at + step)),
          toPcm16(right.subarray(at, at + step))
        )
      )
    );
    if (performance.now() - burstStart > 12) {
      await window.obh.appendConvertedAudio(id, await joinBytes(pending));
      pending = [];
      onProgress(at / left.length);
      await new Promise((resolve) => setTimeout(resolve, 0));
      burstStart = performance.now();
    }
  }
  await window.obh.appendConvertedAudio(id, await joinBytes(pending));
}

async function joinBytes(pieces: Uint8Array[]): Promise<Uint8Array> {
  return new Uint8Array(await new Blob(pieces as BlobPart[]).arrayBuffer());
}

/** Length in seconds without unpacking the file */
function readDuration(data: Uint8Array): Promise<number> {
  const url = URL.createObjectURL(new Blob([data as BlobPart]));
  return new Promise<number>((resolve, reject) => {
    const audio = new Audio();
    audio.preload = "metadata";
    audio.onloadedmetadata = () => resolve(audio.duration);
    audio.onerror = () => reject(new AudioFileError("it is not a sound file this app can read."));
    audio.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

async function convert(
  opened: Exclude<OpenedAudio, { kind: "ready" }>,
  onProgress: (fraction: number) => void
): Promise<AudioSource> {
  const id = crypto.randomUUID();
  const encoder = new Mp3Encoder(2, EDIT_SAMPLE_RATE, CONVERTED_KBPS);

  if (opened.kind === "convert-mp3") {
    const { source, sampleRate, samplesPerFrame } = opened;
    const outputPerFrame = (samplesPerFrame * EDIT_SAMPLE_RATE) / sampleRate;
    for (let from = 0; from < source.frames; from += PIECE_FRAMES) {
      const to = Math.min(source.frames, from + PIECE_FRAMES);
      const sound = await decodeFrames(source.id, from, to, outputPerFrame);
      await encode(encoder, sound, id, (fraction) =>
        onProgress((from + fraction * (to - from)) / source.frames)
      );
    }
  } else {
    const duration = await readDuration(opened.data);
    if (!(duration <= MAX_CONVERT_SECONDS)) {
      throw new AudioFileError(
        "only MP3 files can be longer than one hour. Convert it to MP3 first."
      );
    }
    const buffer = await decode(opened.data);
    const left = buffer.getChannelData(0);
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
    await encode(encoder, [left, right], id, onProgress);
  }

  await window.obh.appendConvertedAudio(id, new Uint8Array(encoder.flush()));
  const name = opened.kind === "convert-mp3" ? opened.source.name : opened.name;
  return window.obh.finishConvertedAudio(id, name);
}

/** Opens a file for the timeline, converting it first if it needs it */
export async function openAudioFile(
  filePath: string,
  onProgress: (fraction: number) => void
): Promise<{ source: AudioSource; tags: AudioTags }> {
  const opened = await window.obh.openAudio(filePath);
  if (opened.kind === "ready") return { source: opened.source, tags: opened.tags };
  return {
    source: await convert(opened, onProgress),
    tags: opened.kind === "convert-mp3" ? opened.tags : { ...EMPTY_TAGS },
  };
}

const PHOTO_SIZE = 1000;

/** Shrinks a photo to a sensible cover size, whatever format it came in */
export async function preparePhoto(data: Uint8Array): Promise<string> {
  const image = await createImageBitmap(new Blob([data as BlobPart]));
  const scale = Math.min(1, PHOTO_SIZE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  // JPEG has no transparency; it would turn black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL("image/jpeg", 0.88);
}
