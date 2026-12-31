import { AudioTags, EMPTY_TAGS } from "../shared/audio";

/**
 * Reading and writing the parts of an MP3 file the audio editor needs: where
 * each frame is, the frames that make a cut play cleanly, and the ID3 tags
 * that hold the title, author, photo and so on.
 */

// ---------- Frames ----------

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES_V1 = [44100, 48000, 32000];

interface FrameHeader {
  size: number;
  /** 1, 2 or 2.5 */
  version: number;
  sampleRate: number;
  mono: boolean;
  /** Header, checksum and side information; the sound data follows */
  dataOffset: number;
}

export interface Mp3Index {
  sampleRate: number;
  samplesPerFrame: number;
  mono: boolean;
  offsets: Uint32Array;
  sizes: Uint16Array;
}

function readHeader(data: Uint8Array, at: number): FrameHeader | null {
  if (at + 4 > data.length || data[at] !== 0xff || (data[at + 1] & 0xe0) !== 0xe0) return null;
  const versionBits = (data[at + 1] >> 3) & 3;
  const layerBits = (data[at + 1] >> 1) & 3;
  const bitrateIndex = data[at + 2] >> 4;
  const rateIndex = (data[at + 2] >> 2) & 3;
  if (versionBits === 1 || layerBits !== 1 || rateIndex === 3) return null;
  if (bitrateIndex === 0 || bitrateIndex === 15) return null;

  const version = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 2.5;
  const kbps = (version === 1 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex];
  const sampleRate = SAMPLE_RATES_V1[rateIndex] / (version === 1 ? 1 : version === 2 ? 2 : 4);
  const padding = (data[at + 2] >> 1) & 1;
  const mono = data[at + 3] >> 6 === 3;
  const checksum = data[at + 1] & 1 ? 0 : 2;
  const sideInfo = version === 1 ? (mono ? 17 : 32) : mono ? 9 : 17;
  return {
    size: Math.floor(((version === 1 ? 144000 : 72000) * kbps) / sampleRate) + padding,
    version,
    sampleRate,
    mono,
    dataOffset: 4 + checksum + sideInfo,
  };
}

function ascii(data: Uint8Array, at: number, length: number): string {
  return String.fromCharCode(...data.subarray(at, at + length));
}

/** The first frame is often not sound but a table of contents. */
function isInfoFrame(data: Uint8Array, at: number, header: FrameHeader): boolean {
  const name = ascii(data, at + header.dataOffset, 4);
  return name === "Xing" || name === "Info" || ascii(data, at + 36, 4) === "VBRI";
}

function id3Size(data: Uint8Array): number {
  if (data.length < 10 || ascii(data, 0, 3) !== "ID3") return 0;
  return 10 + readSyncSafe(data, 6) + (data[5] & 0x10 ? 10 : 0);
}

/** Finds every frame of an MP3. Returns null if the data isn't an MP3. */
export function indexMp3(data: Uint8Array): Mp3Index | null {
  const magic = ascii(data, 0, 4);
  if (["RIFF", "OggS", "fLaC"].includes(magic) || ascii(data, 4, 4) === "ftyp") return null;

  const offsets: number[] = [];
  const sizes: number[] = [];
  let format: FrameHeader | null = null;
  let inSync = false;
  let at = id3Size(data);

  const matches = (h: FrameHeader | null): h is FrameHeader =>
    h !== null &&
    (format === null ||
      (h.version === format.version &&
        h.sampleRate === format.sampleRate &&
        h.mono === format.mono));

  while (at + 4 <= data.length) {
    const header = readHeader(data, at);
    // Ordinary bytes can look like a header, so after a gap the next two
    // frames must be where this one says they are.
    let valid = matches(header) && at + header.size <= data.length;
    if (valid && header && !inSync) {
      const second = readHeader(data, at + header.size);
      const third = second && readHeader(data, at + header.size + second.size);
      valid =
        second?.sampleRate === header.sampleRate && third?.sampleRate === header.sampleRate;
    }
    if (!valid || !header) {
      inSync = false;
      at++;
      continue;
    }
    if (format === null) format = header;
    if (offsets.length > 0 || !isInfoFrame(data, at, header)) {
      offsets.push(at);
      sizes.push(header.size);
    }
    inSync = true;
    at += header.size;
  }

  if (!format || offsets.length === 0) return null;
  return {
    sampleRate: format.sampleRate,
    samplesPerFrame: format.version === 1 ? 1152 : 576,
    mono: format.mono,
    offsets: Uint32Array.from(offsets),
    sizes: Uint16Array.from(sizes),
  };
}

/** MPEG-1 Layer III, 44.1 kHz, stereo, no checksum */
function blankFrame(bitrateIndex: number): Uint8Array {
  const frame = new Uint8Array(Math.floor((144000 * BITRATES_V1[bitrateIndex]) / 44100));
  frame.set([0xff, 0xfb, bitrateIndex << 4, 0]);
  return frame;
}

const BLANK_DATA_OFFSET = 36;
/** How many frames before a cut can hold sound data of the frame after it */
export const RESERVOIR_FRAMES = 10;

/**
 * MP3 frames may keep part of their sound in the frames before them, which a
 * cut would throw away and leave a glitch. This returns a silent frame that
 * carries those bytes, to put in front of the first frame after the cut.
 * `frames` holds the frames before the cut and, last, the one after it.
 */
export function makeReservoirFrame(frames: Uint8Array[]): Uint8Array | null {
  const first = frames[frames.length - 1];
  const header = readHeader(first, 0);
  if (!header) return null;
  const sideInfo = header.dataOffset - 32;
  let needed = (first[sideInfo] << 1) | (first[sideInfo + 1] >> 7);
  if (needed === 0) return null;

  const carrier = blankFrame(11); // 192 kbps: room for the 511 bytes possible
  let end = carrier.length;
  for (let i = frames.length - 2; i >= 0 && needed > 0; i--) {
    const previous = readHeader(frames[i], 0);
    if (!previous) break;
    const sound = frames[i].subarray(previous.dataOffset);
    const piece = sound.subarray(Math.max(0, sound.length - needed));
    end -= piece.length;
    needed -= piece.length;
    carrier.set(piece, end);
  }
  return carrier;
}

/**
 * The table of contents at the front of the file. Without it players show a
 * wrong length, and jump to the wrong place, when the bitrate varies.
 * `positionAt` gives the byte where a frame starts, counted from the first.
 */
export function makeInfoFrame(
  totalFrames: number,
  totalBytes: number,
  constantBitrate: boolean,
  positionAt: (frame: number) => number,
  firstFrame: Uint8Array
): Uint8Array {
  const frame = blankFrame(constantBitrate ? Math.max(5, firstFrame[2] >> 4) : 9);
  const view = new DataView(frame.buffer);
  const fileBytes = totalBytes + frame.length;
  frame.set(Buffer.from(constantBitrate ? "Info" : "Xing"), BLANK_DATA_OFFSET);
  view.setUint32(BLANK_DATA_OFFSET + 4, 7);
  view.setUint32(BLANK_DATA_OFFSET + 8, totalFrames);
  view.setUint32(BLANK_DATA_OFFSET + 12, fileBytes);
  for (let percent = 0; percent < 100; percent++) {
    const position = frame.length + positionAt(Math.floor((percent * totalFrames) / 100));
    frame[BLANK_DATA_OFFSET + 16 + percent] = Math.min(
      255,
      Math.floor((position * 256) / fileBytes)
    );
  }
  return frame;
}

// ---------- ID3 tags ----------

type TextField = Exclude<keyof AudioTags, "photo" | "comment">;

/** Frame names in ID3 2.3/2.4 and in the older 2.2 */
const TEXT_FRAMES: Record<string, TextField> = {
  TIT2: "title",
  TPE1: "author",
  TALB: "album",
  TYER: "year",
  TDRC: "year",
  TCON: "genre",
  TT2: "title",
  TP1: "author",
  TAL: "album",
  TYE: "year",
  TCO: "genre",
};

function readSyncSafe(data: Uint8Array, at: number): number {
  return (data[at] << 21) | (data[at + 1] << 14) | (data[at + 2] << 7) | data[at + 3];
}

/** Undoes the padding that keeps tag data from looking like sound */
function removeUnsync(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  let length = 0;
  for (let i = 0; i < data.length; i++) {
    out[length++] = data[i];
    if (data[i] === 0xff && data[i + 1] === 0) i++;
  }
  return out.subarray(0, length);
}

function decodeText(encoding: number, bytes: Uint8Array): string {
  if (encoding === 0) return new TextDecoder("windows-1252").decode(bytes);
  if (encoding === 3) return new TextDecoder("utf-8").decode(bytes);
  const bigEndian = encoding === 2 || (bytes[0] === 0xfe && bytes[1] === 0xff);
  return new TextDecoder(bigEndian ? "utf-16be" : "utf-16le").decode(bytes);
}

/** Position just past the text that starts at `at` and ends in zero(s) */
function skipText(encoding: number, body: Uint8Array, at: number): number {
  const wide = encoding === 1 || encoding === 2;
  const step = wide ? 2 : 1;
  while (at + step <= body.length && (body[at] !== 0 || (wide && body[at + 1] !== 0))) at += step;
  return at + step;
}

function cleanText(text: string): string {
  // Several values in one field are separated by a zero.
  return text.replace(/\0+$/, "").replace(/\0/g, "; ").trim();
}

function readPicture(body: Uint8Array, old: boolean): string | null {
  const mimeEnd = old ? 4 : skipText(0, body, 1);
  const format = old
    ? ascii(body, 1, 3).toLowerCase()
    : ascii(body, 1, mimeEnd - 2).toLowerCase().replace("image/", "");
  const imageStart = skipText(body[0], body, mimeEnd + 1);
  if (imageStart >= body.length || !/^(jpe?g|png|webp|gif|bmp)$/.test(format)) return null;
  const mime = format === "jpg" ? "jpeg" : format;
  return `data:image/${mime};base64,${Buffer.from(body.subarray(imageStart)).toString("base64")}`;
}

export function readTags(file: Uint8Array): AudioTags {
  const tags: AudioTags = { ...EMPTY_TAGS };
  const size = id3Size(file);
  if (size === 0) return tags;
  const version = file[3];
  const flags = file[5];
  let data = file.subarray(10, size);
  if (flags & 0x80 && version < 4) data = removeUnsync(data);

  const old = version === 2;
  const nameLength = old ? 3 : 4;
  const headerLength = old ? 6 : 10;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 0;
  if (!old && flags & 0x40 && data.length >= 4) {
    at = version === 4 ? readSyncSafe(data, 0) : 4 + view.getUint32(0);
  }

  while (at + headerLength <= data.length && data[at] !== 0) {
    const name = ascii(data, at, nameLength);
    const length = old
      ? (data[at + 3] << 16) | (data[at + 4] << 8) | data[at + 5]
      : version === 4
        ? readSyncSafe(data, at + 4)
        : view.getUint32(at + 4);
    const frameFlags = old ? 0 : data[at + 9];
    let body = data.subarray(at + headerLength, at + headerLength + length);
    at += headerLength + length;
    if (version === 4) {
      if (frameFlags & 0x01) body = body.subarray(4);
      if (frameFlags & 0x02) body = removeUnsync(body);
    }
    // Compressed or encrypted: practically never used
    const unreadable = version === 4 ? frameFlags & 0x0c : version === 3 ? frameFlags & 0xc0 : 0;
    if (body.length < 2 || unreadable) continue;

    const field = TEXT_FRAMES[name];
    if (field) {
      const text = cleanText(decodeText(body[0], body.subarray(1)));
      tags[field] = field === "year" ? text.slice(0, 4) : text;
    } else if (name === "COMM" || name === "COM") {
      const textStart = skipText(body[0], body, 4);
      // Comments with a name are notes by other programs, not by a person.
      const named = textStart > (body[0] === 1 ? 8 : body[0] === 2 ? 6 : 5);
      if (!named) tags.comment = cleanText(decodeText(body[0], body.subarray(textStart)));
    } else if ((name === "APIC" || name === "PIC") && !tags.photo) {
      tags.photo = readPicture(body, old);
    }
  }
  return tags;
}

const UTF16_BOM = Buffer.from([0xff, 0xfe]);

function utf16(text: string): Buffer {
  return Buffer.concat([UTF16_BOM, Buffer.from(text, "utf16le")]);
}

function id3Frame(name: string, ...body: Uint8Array[]): Buffer {
  const content = Buffer.concat(body);
  const header = Buffer.alloc(10);
  header.write(name, "latin1");
  header.writeUInt32BE(content.length, 4);
  return Buffer.concat([header, content]);
}

/** ID3 2.3, the newest version Windows Explorer shows in full */
export function writeTags(tags: AudioTags): Buffer {
  const frames: Buffer[] = [];
  const text = (name: string, value: string) => {
    if (value.trim()) frames.push(id3Frame(name, Buffer.from([1]), utf16(value.trim())));
  };
  text("TIT2", tags.title);
  text("TPE1", tags.author);
  text("TALB", tags.album);
  text("TYER", tags.year);
  text("TCON", tags.genre);
  if (tags.comment.trim()) {
    frames.push(
      id3Frame("COMM", Buffer.from("\x01eng"), utf16("\0"), utf16(tags.comment.trim()))
    );
  }
  const photo = tags.photo?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (photo) {
    // 0 = plain text encoding, 3 = front cover, then an empty description
    frames.push(
      id3Frame("APIC", Buffer.from(`\0${photo[1]}\0\x03\0`), Buffer.from(photo[2], "base64"))
    );
  }
  if (frames.length === 0) return Buffer.alloc(0);

  const content = Buffer.concat(frames);
  const n = content.length;
  const header = Buffer.from([
    0x49, 0x44, 0x33, 3, 0, 0,
    (n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f,
  ]);
  return Buffer.concat([header, content]);
}
