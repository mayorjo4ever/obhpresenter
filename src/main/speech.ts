import { app, utilityProcess, UtilityProcess } from "electron";
import path from "node:path";
import type { SpeechReply, SpeechRequest } from "./speechWorker";

interface Waiting {
  resolve: (text: string) => void;
  reject: (error: Error) => void;
}

let worker: UtilityProcess | null = null;
let nextId = 1;
const waiting = new Map<number, Waiting>();

/** Starts loading the speech engine, if it isn't running already. */
export function prepareSpeech(): UtilityProcess {
  if (worker) return worker;

  // Packaged, all of these sit side by side in the resources folder.
  const root = app.isPackaged ? process.resourcesPath : path.join(__dirname, "../..");
  const started = utilityProcess.fork(path.join(__dirname, "speechWorker.js"), [
    app.isPackaged ? root : path.join(root, "node_modules"),
    path.join(root, "speech-model"),
    path.join(root, "assets", "voice-words.txt"),
  ]);
  started.on("message", ({ id, text }: SpeechReply) => {
    waiting.get(id)?.resolve(text);
    waiting.delete(id);
  });
  started.on("exit", (code) => {
    worker = null;
    for (const { reject } of waiting.values()) {
      reject(new Error(`The speech engine stopped (${code})`));
    }
    waiting.clear();
  });
  worker = started;
  return started;
}

/** Returns the words heard in 16 kHz mono audio, or "" if there were none. */
export function recognizeSpeech(samples: Float32Array): Promise<string> {
  const process = prepareSpeech();
  const request: SpeechRequest = { id: nextId++, samples };
  return new Promise((resolve, reject) => {
    waiting.set(request.id, { resolve, reject });
    process.postMessage(request);
  });
}
