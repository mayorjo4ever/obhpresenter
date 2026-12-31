import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Downloads the offline speech model behind the Voice button. It is too big
 * for git (75 MB), so every build machine fetches it once into speech-model/,
 * and packaging copies it into the app. The app itself never downloads it.
 *
 * src/speech/wordPieces.json belongs to this model: it splits every word that
 * can be in a command into the model's own word pieces (its bpe.model, read
 * with SentencePiece). It has to be made again if the model changes.
 */
const MODEL = "sherpa-onnx-zipformer-gigaspeech-2023-12-12";
// Our own copy of these four files, because the sherpa-onnx project replaced
// its download in December 2026 and the new file no longer matched.
const URL = `https://github.com/mayorjo4ever/obhpresenter/releases/download/speech-model-1/${MODEL}.tar.gz`;

const SHA256: Record<string, string> = {
  "encoder-epoch-30-avg-1.int8.onnx":
    "d3eff4b1bd747bd781a47966795988539227d05638524b0313f26d3a166962d7",
  "decoder-epoch-30-avg-1.onnx":
    "852b65653e65ec5436b61ab8cea819847666c1dd4c5821a94989788f85adbe76",
  "joiner-epoch-30-avg-1.int8.onnx":
    "80160e45cca71dd52f6b0a6d3d12be18126f5308b2d4ba03f001300fea377c64",
  "tokens.txt": "0ef7d736bf4de3ef947292e4b119ef13f6808cd5f3aec225a843a7135ac1c2ce",
};

function isIntact(dir: string): boolean {
  return Object.entries(SHA256).every(([name, expected]) => {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) return false;
    return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") === expected;
  });
}

export async function fetchSpeechModel(targetDir: string): Promise<void> {
  if (isIntact(targetDir)) return;

  console.log("Downloading the speech model for the Voice button...");
  const response = await fetch(URL);
  if (!response.ok) throw new Error(`Speech model download failed: ${response.status}`);

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "speech-model-"));
  try {
    fs.writeFileSync(path.join(temp, "model.tar.gz"), Buffer.from(await response.arrayBuffer()));
    // Windows' own tar: another one earlier in the PATH may be a different kind.
    const tar =
      process.platform === "win32"
        ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
        : "tar";
    const members = Object.keys(SHA256).map((name) => `${MODEL}/${name}`);
    execFileSync(tar, ["-xzf", "model.tar.gz", ...members], { cwd: temp });

    const extracted = path.join(temp, MODEL);
    if (!isIntact(extracted)) throw new Error("The downloaded speech model is damaged.");
    fs.mkdirSync(targetDir, { recursive: true });
    for (const name of Object.keys(SHA256)) {
      fs.copyFileSync(path.join(extracted, name), path.join(targetDir, name));
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
