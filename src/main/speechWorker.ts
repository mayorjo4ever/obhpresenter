import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as ort from "onnxruntime-web";
import type { VoiceVocabulary } from "../speech/commandGraph";
import { VoiceRecognizer, VoiceResult } from "../speech/recognizer";

/**
 * Speech recognition for the Voice button, entirely on this computer. Runs in
 * its own process, so that the work can't hold up the slides. Started by
 * speech.ts with two folders as arguments: the one that holds the engine's
 * WebAssembly files, and the one that holds the model.
 */
const [engineDir, modelDir] = process.argv.slice(2);

/** The model takes a few hundred MB of memory, so it is let go when not in use. */
const IDLE_EXIT_MS = 10 * 60 * 1000;

export interface SpeechRequest {
  id: number;
  /** 16 kHz mono */
  samples: Float32Array;
  vocabulary: VoiceVocabulary;
}

export type SpeechReply = { id: number; result: VoiceResult } | { id: number; error: string };

ort.env.wasm.wasmPaths = pathToFileURL(path.join(engineDir, "/")).href;
ort.env.wasm.numThreads = 1;

const loading = VoiceRecognizer.load({
  encoder: path.join(modelDir, "encoder-epoch-30-avg-1.int8.onnx"),
  decoder: path.join(modelDir, "decoder-epoch-30-avg-1.onnx"),
  joiner: path.join(modelDir, "joiner-epoch-30-avg-1.int8.onnx"),
  tokens: fs.readFileSync(path.join(modelDir, "tokens.txt"), "utf-8"),
});
loading.catch((error) => {
  console.error("The speech model could not be loaded", error);
  process.exit(1);
});

let idleTimer: NodeJS.Timeout;
function restartIdleTimer(): void {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => process.exit(0), IDLE_EXIT_MS);
}

process.parentPort.on("message", async ({ data }: { data: SpeechRequest }) => {
  restartIdleTimer();
  let reply: SpeechReply;
  try {
    const recognizer = await loading;
    recognizer.setVocabulary(data.vocabulary);
    reply = { id: data.id, result: await recognizer.recognize(data.samples) };
  } catch (error) {
    reply = { id: data.id, error: String(error) };
  }
  process.parentPort.postMessage(reply);
});
restartIdleTimer();
