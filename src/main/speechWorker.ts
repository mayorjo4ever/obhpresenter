import { createRequire } from "node:module";
import path from "node:path";

/**
 * Speech recognition for the Voice button, entirely on this computer. Runs in
 * its own process, so neither the work nor a fault in the native engine can
 * disturb the slides. Started by speech.ts with two folders as arguments: the
 * one that holds the engine's packages, and the one that holds the model;
 * then the path of voice-words.txt.
 */
const [enginesDir, modelDir, wordsFile] = process.argv.slice(2);

/** The model takes about 200 MB of memory, so it is let go when not in use. */
const IDLE_EXIT_MS = 10 * 60 * 1000;

export interface SpeechRequest {
  id: number;
  /** 16 kHz mono */
  samples: Float32Array;
}

export interface SpeechReply {
  id: number;
  text: string;
}

const engineRequire = createRequire(path.join(enginesDir, "/"));
const { OfflineRecognizer } = engineRequire("./sherpa-onnx-node/sherpa-onnx.js");

const recognizer = new OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: {
    transducer: {
      encoder: path.join(modelDir, "encoder-epoch-30-avg-1.int8.onnx"),
      decoder: path.join(modelDir, "decoder-epoch-30-avg-1.onnx"),
      joiner: path.join(modelDir, "joiner-epoch-30-avg-1.int8.onnx"),
    },
    tokens: path.join(modelDir, "tokens.txt"),
    numThreads: 2,
    debug: false,
  },
  // Leans towards the words in the file: book names, "hymn", "chapter"...
  decodingMethod: "modified_beam_search",
  maxActivePaths: 8,
  hotwordsFile: wordsFile,
  hotwordsScore: 3,
});

let idleTimer: NodeJS.Timeout;
function restartIdleTimer(): void {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => process.exit(0), IDLE_EXIT_MS);
}

process.parentPort.on("message", ({ data }: { data: SpeechRequest }) => {
  restartIdleTimer();
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples: data.samples });
  recognizer.decode(stream);
  const reply: SpeechReply = { id: data.id, text: recognizer.getResult(stream).text };
  process.parentPort.postMessage(reply);
});
restartIdleTimer();
