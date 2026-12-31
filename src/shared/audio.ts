/**
 * Audio editor types, shared by the main process and the control window.
 *
 * The editor works in MP3 frames, the 26 ms pieces an MP3 file is made of.
 * Cutting and joining whole frames copies the sound as it is, so a two-hour
 * service saves in seconds and loses no quality.
 */

/** Every file on the timeline has this format; others are converted first. */
export const EDIT_SAMPLE_RATE = 44100;
export const SAMPLES_PER_FRAME = 1152;
export const FRAME_SECONDS = SAMPLES_PER_FRAME / EDIT_SAMPLE_RATE;

export const AUDIO_EXTENSIONS = ["mp3", "wav", "m4a", "aac", "ogg", "flac"];

export interface AudioTags {
  title: string;
  author: string;
  album: string;
  year: string;
  genre: string;
  comment: string;
  /** Cover picture as a data URL */
  photo: string | null;
}

export const EMPTY_TAGS: AudioTags = {
  title: "",
  author: "",
  album: "",
  year: "",
  genre: "",
  comment: "",
  photo: null,
};

export interface AudioSource {
  id: string;
  name: string;
  frames: number;
}

/** A stretch of one source file, in frames; `end` is not included. */
export interface AudioPart {
  id: string;
  sourceId: string;
  start: number;
  end: number;
}

export type OpenedAudio =
  | { kind: "ready"; source: AudioSource; tags: AudioTags }
  /** An MP3 with another sample rate, or in mono */
  | {
      kind: "convert-mp3";
      source: AudioSource;
      tags: AudioTags;
      sampleRate: number;
      samplesPerFrame: number;
    }
  | { kind: "convert-file"; name: string; data: Uint8Array };
