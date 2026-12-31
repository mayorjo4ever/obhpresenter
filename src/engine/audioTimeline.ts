import { AudioPart, FRAME_SECONDS } from "../shared/audio";

/** Editing steps. The timeline is a list of parts played one after another;
 * positions are counted in frames from its start. */

export interface FrameRange {
  from: number;
  to: number;
}

export interface PlacedPart {
  part: AudioPart;
  /** Where the part begins on the timeline */
  offset: number;
}

export const toSeconds = (frames: number) => frames * FRAME_SECONDS;
export const toFrames = (seconds: number) => Math.round(seconds / FRAME_SECONDS);

export function partLength(part: AudioPart): number {
  return part.end - part.start;
}

export function totalLength(parts: AudioPart[]): number {
  return parts.reduce((sum, p) => sum + partLength(p), 0);
}

export function placeParts(parts: AudioPart[]): PlacedPart[] {
  let offset = 0;
  return parts.map((part) => {
    const placed = { part, offset };
    offset += partLength(part);
    return placed;
  });
}

export function makePart(sourceId: string, start: number, end: number): AudioPart {
  return { id: crypto.randomUUID(), sourceId, start, end };
}

export function keepRange(parts: AudioPart[], { from, to }: FrameRange): AudioPart[] {
  return placeParts(parts).flatMap(({ part, offset }) => {
    const start = part.start + Math.max(0, from - offset);
    const end = Math.min(part.end, part.start + to - offset);
    if (end <= start) return [];
    const whole = start === part.start && end === part.end;
    return [whole ? part : makePart(part.sourceId, start, end)];
  });
}

export function removeRange(parts: AudioPart[], { from, to }: FrameRange): AudioPart[] {
  return [
    ...keepRange(parts, { from: 0, to: from }),
    ...keepRange(parts, { from: to, to: totalLength(parts) }),
  ];
}

/** Returns the same list if the position is already a boundary. */
export function splitAt(parts: AudioPart[], frame: number): AudioPart[] {
  const target = placeParts(parts).find(
    ({ part, offset }) => frame > offset && frame < offset + partLength(part)
  );
  if (!target) return parts;
  const { part, offset } = target;
  const cut = part.start + frame - offset;
  return parts.flatMap((p) =>
    p === part
      ? [makePart(p.sourceId, p.start, cut), makePart(p.sourceId, cut, p.end)]
      : [p]
  );
}

export function movePart(parts: AudioPart[], index: number, step: 1 | -1): AudioPart[] {
  const target = index + step;
  if (target < 0 || target >= parts.length) return parts;
  const moved = [...parts];
  [moved[index], moved[target]] = [moved[target], moved[index]];
  return moved;
}

/** 1:02:03.4, or 02:03.4 under an hour */
export function formatPosition(frames: number): string {
  const tenths = Math.round(toSeconds(frames) * 10);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(tenths / 36000);
  const rest = `${pad(Math.floor(tenths / 600) % 60)}:${pad(Math.floor(tenths / 10) % 60)}.${tenths % 10}`;
  return h > 0 ? `${h}:${rest}` : rest;
}

/** Reads "1:02:03.4", "2:03" or "45"; null if it isn't a time */
export function parsePosition(text: string): number | null {
  if (!/^\d+(:\d{1,2}){0,2}([.,]\d+)?$/.test(text.trim())) return null;
  const seconds = text
    .trim()
    .replace(",", ".")
    .split(":")
    .reduce((sum, piece) => sum * 60 + Number(piece), 0);
  return toFrames(seconds);
}
