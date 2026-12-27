import { create } from "zustand";
import { Mp3Recorder, startMp3Recorder } from "../engine/mp3Recorder";

/** "stopped" = finished, but not yet saved or discarded */
export type RecorderStatus = "idle" | "starting" | "recording" | "paused" | "stopped";

const DEVICE_KEY = "recorder-device-id";
const REMOVE_NOISE_KEY = "recorder-remove-noise";

interface RecorderStore {
  status: RecorderStatus;
  seconds: number;
  /** Microphone loudness, 0-1 */
  level: number;
  deviceId: string;
  removeNoise: boolean;
  error: string | null;
  savedPath: string | null;

  setDeviceId: (id: string) => void;
  setRemoveNoise: (on: boolean) => void;
  /** Picks up a recording left unsaved when the app last closed */
  restoreUnsaved: () => Promise<void>;
  start: () => Promise<void>;
  pause: () => void;
  resume: () => void;
  stop: (error?: string) => Promise<void>;
  save: () => Promise<void>;
  discard: () => Promise<void>;
}

// Lives outside the component tree so that recording carries on while the
// recorder window is closed and the operator works on the slides.
let recorder: Mp3Recorder | null = null;

const DISK_ERROR =
  "The recording could not be written. Check that the disk is not full. Everything up to this point was kept.";

function describeStartError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotFoundError") return "No microphone was found. Connect one and try again.";
  if (name === "OverconstrainedError")
    return "The chosen microphone is not connected. Choose another one.";
  if (name === "NotAllowedError")
    return "The microphone is blocked. Allow desktop apps to use it in your computer's privacy settings.";
  if (name === "NotReadableError")
    return "The microphone could not be opened. Another program may be using it.";
  return "Recording could not start. Check the microphone and free disk space, then try again.";
}

export const useRecorderStore = create<RecorderStore>((set, get) => ({
  status: "idle",
  seconds: 0,
  level: 0,
  deviceId: localStorage.getItem(DEVICE_KEY) ?? "",
  removeNoise: localStorage.getItem(REMOVE_NOISE_KEY) !== "false",
  error: null,
  savedPath: null,

  setDeviceId: (deviceId) => {
    localStorage.setItem(DEVICE_KEY, deviceId);
    set({ deviceId });
  },

  setRemoveNoise: (removeNoise) => {
    localStorage.setItem(REMOVE_NOISE_KEY, String(removeNoise));
    set({ removeNoise });
  },

  restoreUnsaved: async () => {
    if (get().status !== "idle") return;
    const unsaved = await window.obh?.getUnsavedRecording();
    if (unsaved && get().status === "idle") {
      set({ status: "stopped", seconds: unsaved.seconds });
    }
  },

  start: async () => {
    if (get().status !== "idle") return;
    set({ status: "starting", seconds: 0, level: 0, error: null, savedPath: null });
    try {
      await window.obh.startRecording();
      recorder = await startMp3Recorder({
        deviceId: get().deviceId,
        removeNoise: get().removeNoise,
        onData: (mp3) => {
          window.obh.appendRecording(mp3).catch(() => get().stop(DISK_ERROR));
        },
        onProgress: (level, seconds) => set({ level, seconds }),
        onDeviceLost: () =>
          get().stop("The microphone was disconnected. Everything up to this point was kept."),
      });
      set({ status: "recording" });
    } catch (error) {
      await window.obh.discardRecording().catch((): void => undefined);
      set({ status: "idle", error: describeStartError(error) });
    }
  },

  pause: () => {
    if (get().status !== "recording") return;
    recorder?.setPaused(true);
    set({ status: "paused" });
  },

  resume: () => {
    if (get().status !== "paused") return;
    recorder?.setPaused(false);
    set({ status: "recording" });
  },

  stop: async (error) => {
    if (!recorder) return;
    const tail = recorder.stop();
    recorder = null;
    let problem = error ?? null;
    try {
      await window.obh.appendRecording(tail);
    } catch {
      problem = problem ?? DISK_ERROR;
    }
    await window.obh.finishRecording();
    set({ status: "stopped", level: 0, error: problem });
  },

  save: async () => {
    if (get().status !== "stopped") return;
    set({ error: null });
    try {
      const result = await window.obh.saveRecording();
      if (result.saved) set({ status: "idle", seconds: 0, savedPath: result.filePath });
    } catch {
      set({
        error: "The recording could not be saved there. Try another folder. Nothing was lost.",
      });
    }
  },

  discard: async () => {
    if (get().status !== "stopped") return;
    await window.obh.discardRecording();
    set({ status: "idle", seconds: 0, error: null });
  },
}));

export function formatDuration(seconds: number): string {
  const total = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(total / 3600);
  const mmss = `${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
  return h > 0 ? `${h}:${mmss}` : mmss;
}
