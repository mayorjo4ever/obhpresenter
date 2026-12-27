/** What the speech engine expects */
const SAMPLE_RATE = 16000;
/** Samples per batch from recorder-worklet.js */
const BATCH_SECONDS = 2048 / SAMPLE_RATE;

const END_SILENCE_SECONDS = 1.2;
const GIVE_UP_SECONDS = 6;
const MAX_SECONDS = 12;
/** Quieter than this all the way through, the microphone picked up nothing */
const SILENCE = 0.003;

interface CaptureOptions {
  /** Empty string = the system's default microphone */
  deviceId: string;
  /** Called about 8 times a second with the loudness, 0-1 */
  onLevel: (level: number) => void;
}

export interface VoiceCapture {
  /** The spoken command, or null if there was only silence */
  audio: Promise<Float32Array | null>;
  /** Stops listening now and uses what was said so far */
  finish: () => void;
}

function loudness(samples: Float32Array): number {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length);
}

/** Listens to the microphone for one spoken command, and stops by itself
 * shortly after the speaker does. */
export async function captureVoice(options: CaptureOptions): Promise<VoiceCapture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: options.deviceId ? { exact: options.deviceId } : undefined,
      channelCount: { ideal: 1 },
      echoCancellation: false,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });

  function release() {
    stream.getTracks().forEach((t) => t.stop());
    void context.close();
  }

  try {
    await context.audioWorklet.addModule(
      new URL("recorder-worklet.js", document.baseURI).href
    );
    const worklet = new AudioWorkletNode(context, "recorder-worklet", {
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: "explicit",
    });

    const batches: Float32Array[] = [];
    let heardSpeech = false;
    let loudest = 0;
    let quietSeconds = 0;
    // The room's own noise level. It drops at once but creeps up slowly, so
    // that steady noise counts as silence and a sentence does not.
    let roomNoise = 0.01;

    let finish: () => void = () => undefined;
    const audio = new Promise<Float32Array | null>((resolve) => {
      let finished = false;
      finish = () => {
        if (finished) return;
        finished = true;
        release();
        if (loudest < SILENCE) return resolve(null);
        const samples = new Float32Array(batches.reduce((n, b) => n + b.length, 0));
        let offset = 0;
        for (const batch of batches) {
          samples.set(batch, offset);
          offset += batch.length;
        }
        resolve(samples);
      };
    });

    worklet.port.onmessage = (event: MessageEvent<{ left: Float32Array }>) => {
      const batch = event.data.left;
      batches.push(batch);

      const level = loudness(batch);
      loudest = Math.max(loudest, level);
      options.onLevel(Math.min(1, level * 5));
      roomNoise = Math.min(level, roomNoise * 1.06);
      if (level > Math.max(0.008, roomNoise * 3)) {
        heardSpeech = true;
        quietSeconds = 0;
      } else {
        quietSeconds += BATCH_SECONDS;
      }

      const seconds = batches.length * BATCH_SECONDS;
      const isOver = heardSpeech
        ? quietSeconds >= END_SILENCE_SECONDS
        : seconds >= GIVE_UP_SECONDS;
      if (isOver || seconds >= MAX_SECONDS) finish();
    };
    stream.getAudioTracks()[0].addEventListener("ended", () => finish());
    context.createMediaStreamSource(stream).connect(worklet);
    await context.resume();

    return { audio, finish };
  } catch (error) {
    release();
    throw error;
  }
}
