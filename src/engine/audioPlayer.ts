import { AudioPart, EDIT_SAMPLE_RATE, FRAME_SECONDS } from "../shared/audio";
import { decodeFrames } from "./audioFiles";
import { partLength, placeParts } from "./audioTimeline";

const PIECE_FRAMES = 200;
/** How far ahead of the listener to prepare, in seconds */
const AHEAD_SECONDS = 4;
/** Joins fade for an instant, as they do in the saved file, to avoid a click */
const FADE_SAMPLES = 220;

export interface AudioPlayer {
  /** The frame being heard now */
  position: () => number;
  stop: () => void;
}

/** Plays the timeline from one frame up to another, joins included. */
export function playTimeline(
  parts: AudioPart[],
  from: number,
  to: number,
  onEnd: (error?: unknown) => void
): AudioPlayer {
  const context = new AudioContext({ sampleRate: EDIT_SAMPLE_RATE });
  const placed = placeParts(parts);
  const scheduled: { at: number; frame: number }[] = [];
  let stopped = false;

  function stop() {
    if (stopped) return;
    stopped = true;
    void context.close();
  }

  async function waitUntil(time: number) {
    while (!stopped && context.currentTime < time) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  async function run() {
    let frame = from;
    let at = 0;
    while (frame < to && !stopped) {
      const current = placed.find(
        ({ part, offset }) => frame >= offset && frame < offset + partLength(part)
      );
      if (!current) break;
      const { part, offset } = current;
      const start = part.start + frame - offset;
      const end = Math.min(start + PIECE_FRAMES, part.end, part.start + to - offset);
      const [left, right] = await decodeFrames(part.sourceId, start, end);
      if (stopped) return;

      const buffer = context.createBuffer(2, left.length, EDIT_SAMPLE_RATE);
      [left, right].forEach((samples, channel) => {
        const data = buffer.getChannelData(channel);
        data.set(samples);
        for (let i = 0; i < Math.min(FADE_SAMPLES, data.length); i++) {
          if (start === part.start) data[i] *= i / FADE_SAMPLES;
          if (end === part.end) data[data.length - 1 - i] *= i / FADE_SAMPLES;
        }
      });
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(context.destination);
      at = Math.max(at, context.currentTime + 0.05);
      node.start(at);
      scheduled.push({ at, frame });
      at += buffer.duration;
      frame += end - start;
      await waitUntil(at - AHEAD_SECONDS);
    }
    await waitUntil(at);
  }

  run().then(
    () => {
      if (stopped) return;
      stop();
      onEnd();
    },
    (error) => {
      if (stopped) return;
      stop();
      onEnd(error);
    }
  );

  return {
    position: () => {
      const now = context.currentTime;
      const heard = scheduled.filter((s) => s.at <= now).pop();
      return heard ? Math.min(to, heard.frame + (now - heard.at) / FRAME_SECONDS) : from;
    },
    stop,
  };
}
