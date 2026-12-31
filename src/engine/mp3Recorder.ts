import { Mp3Encoder } from "@breezystack/lamejs";
import { RECORDING_KBPS } from "../shared/types";

const SAMPLE_RATE = 44100;
const CHANNELS = 2;

interface RecorderOptions {
  /** Empty string = the system's default microphone */
  deviceId: string;
  /** Filters out steady background noise such as fans, hum and hiss */
  removeNoise: boolean;
  /** Called with each piece of encoded MP3, in order */
  onData: (mp3: Uint8Array) => void;
  /** Called for every audio batch (also while paused): loudness 0-1, and
   * the seconds recorded so far */
  onProgress: (level: number, seconds: number) => void;
  /** The microphone was unplugged or taken away by the system */
  onDeviceLost: () => void;
}

export interface Mp3Recorder {
  setPaused: (paused: boolean) => void;
  /** Releases the microphone and returns the last piece of the MP3 */
  stop: () => Uint8Array;
}

export function toPcm16(samples: Float32Array): Int16Array {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return pcm;
}

function peak(samples: Float32Array): number {
  let max = 0;
  for (const s of samples) max = Math.max(max, Math.abs(s));
  return Math.min(1, max);
}

/**
 * Records the microphone straight to MP3. Audio is encoded as it arrives
 * instead of being held until the end, so a recording of a whole service
 * uses no more memory than a short one.
 */
export async function startMp3Recorder(options: RecorderOptions): Promise<Mp3Recorder> {
  // Noise removal is Chromium's built-in, offline filter. It is tuned for
  // speech and can dull music, so the operator can switch it off. The other
  // voice-call processing stays off: it makes the volume pump up and down.
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: options.deviceId ? { exact: options.deviceId } : undefined,
      channelCount: { ideal: CHANNELS },
      echoCancellation: false,
      noiseSuppression: options.removeNoise,
      autoGainControl: false,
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

    // An explicit 2 channels makes a mono microphone play in both ears.
    const worklet = new AudioWorkletNode(context, "recorder-worklet", {
      numberOfOutputs: 0,
      channelCount: CHANNELS,
      channelCountMode: "explicit",
    });
    const encoder = new Mp3Encoder(CHANNELS, SAMPLE_RATE, RECORDING_KBPS);
    let paused = false;
    let stopped = false;
    let recordedSamples = 0;

    worklet.port.onmessage = (
      event: MessageEvent<{ left: Float32Array; right: Float32Array }>
    ) => {
      if (stopped) return;
      const { left, right } = event.data;
      if (!paused) {
        const mp3 = encoder.encodeBuffer(toPcm16(left), toPcm16(right));
        recordedSamples += left.length;
        if (mp3.length > 0) options.onData(new Uint8Array(mp3));
      }
      options.onProgress(
        Math.max(peak(left), peak(right)),
        recordedSamples / SAMPLE_RATE
      );
    };

    stream.getAudioTracks()[0].addEventListener("ended", options.onDeviceLost);
    context.createMediaStreamSource(stream).connect(worklet);
    await context.resume();

    return {
      setPaused: (value) => {
        paused = value;
      },
      stop: () => {
        stopped = true;
        release();
        return new Uint8Array(encoder.flush());
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}
