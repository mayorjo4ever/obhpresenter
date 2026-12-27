import { app, utilityProcess, UtilityProcess } from "electron";
import path from "node:path";
import type { VoiceVocabulary } from "../speech/commandGraph";
import type { VoiceResult } from "../speech/recognizer";
import type { SpeechReply, SpeechRequest } from "./speechWorker";

interface Waiting {
  resolve: (result: VoiceResult) => void;
  reject: (error: Error) => void;
}

let worker: UtilityProcess | null = null;
let nextId = 1;
const waiting = new Map<number, Waiting>();

/** Starts loading the speech model, if it isn't loaded already. */
export function prepareSpeech(): UtilityProcess {
  if (worker) return worker;

  const root = path.join(__dirname, "../..");
  const started = utilityProcess.fork(
    path.join(__dirname, "speechWorker.js"),
    app.isPackaged
      ? [process.resourcesPath, path.join(process.resourcesPath, "speech-model")]
      : [path.join(root, "node_modules/onnxruntime-web/dist"), path.join(root, "speech-model")]
  );
  started.on("message", (reply: SpeechReply) => {
    const request = waiting.get(reply.id);
    waiting.delete(reply.id);
    if ("error" in reply) request?.reject(new Error(reply.error));
    else request?.resolve(reply.result);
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

/** Works out which hymn or scripture was asked for in 16 kHz mono sound. */
export function recognizeSpeech(
  samples: Float32Array,
  vocabulary: VoiceVocabulary
): Promise<VoiceResult> {
  const process = prepareSpeech();
  const request: SpeechRequest = { id: nextId++, samples, vocabulary };
  return new Promise((resolve, reject) => {
    waiting.set(request.id, { resolve, reject });
    process.postMessage(request);
  });
}
