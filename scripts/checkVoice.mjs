// Starts the packaged app and has its speech engine recognise a recording of
// "John chapter three verse sixteen" (a computer voice). Run it after `npm run package`:
//
//   node scripts/checkVoice.mjs
//
// The engine and its model are copied into the app separately, so only the
// packaged app can show that nothing is missing.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";

const PORT = 9333;
const root = path.resolve(import.meta.dirname, "..");
const appDir = path.join(root, "out", `Only Believe-${process.platform}-${process.arch}`);
const executable = path.join(
  appDir,
  process.platform === "win32" ? "Only Believe.exe" : "Only Believe"
);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "voice-check-"));
const args = [`--remote-debugging-port=${PORT}`, `--user-data-dir=${userData}`];
if (process.platform === "linux") args.push("--no-sandbox");

const wav = fs.readFileSync(path.join(root, "scripts", "voice-check.wav")).toString("base64");
const expression = `(async () => {
  const bytes = Uint8Array.from(atob("${wav}"), (c) => c.charCodeAt(0));
  const pcm = new Int16Array(bytes.buffer, 44);
  const samples = Float32Array.from(pcm, (s) => s / 32768);
  const vocabulary = { hymnNumbers: [42], books: { John: [51, 25, 36], Acts: [26, 47, 26] } };
  return JSON.stringify(await window.obh.recognizeVoice(samples, vocabulary));
})()`;

async function findPage() {
  for (let attempt = 0; attempt < 60; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    try {
      const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = targets.find((t) => t.type === "page" && t.url.includes("index.html"));
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // Not up yet
    }
  }
  throw new Error("The app did not start.");
}

function evaluate(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => reject(new Error("No answer from the engine.")), 60000);
    socket.on("error", reject);
    socket.on("open", () =>
      socket.send(
        JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: { expression, awaitPromise: true, returnByValue: true },
        })
      )
    );
    socket.on("message", (data) => {
      clearTimeout(timer);
      socket.close();
      resolve(JSON.parse(data).result);
    });
  });
}

const app = spawn(executable, args, { stdio: "inherit" });
try {
  const { result, exceptionDetails } = await evaluate(await findPage());
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
  console.log(`Heard: ${result.value}`);
  const { book, chapter, verse } = JSON.parse(result.value).guesses[0].command;
  if (`${book} ${chapter}:${verse}` !== "John 3:16") throw new Error("Expected John 3:16");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  app.kill();
}
