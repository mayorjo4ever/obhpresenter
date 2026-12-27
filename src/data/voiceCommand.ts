/**
 * Turns what the speech engine heard into a command:
 *   "hymn forty two" / "open hymn number forty two"
 *   "John three sixteen" / "go to John chapter three verse sixteen"
 *   "First Corinthians thirteen"
 *
 * The engine writes numbers as words, and sometimes writes an everyday word
 * for a church one: "him" for "hymn", "the salonians" for "Thessalonians".
 * The parser expects that. A wrong guess is cheap, because voice only loads
 * the preview and never the live screen.
 */

import { BOOK_ALIASES, normalizeOrdinalWords, resolveBookName } from "./bibleReference";

export interface VoiceHymnResult {
  type: "hymn";
  number: number;
}

export interface VoiceBibleResult {
  type: "bible";
  book: string;
  chapter: number;
  verse: number | null;
}

export type VoiceParseResult = VoiceHymnResult | VoiceBibleResult | null;

/** Number of verses in a chapter, or 0 if the book has no such chapter. */
export type VerseCounter = (book: string, chapter: number) => number;

const UNITS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  // Heard for "four" and so on. First to third are left out: they start the
  // names of numbered books.
  fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80,
  ninety: 90,
};

/** Replaces number words with digits, keeping separately spoken numbers
 * apart: "eight twenty eight" -> "8 28", "one hundred and five" -> "105". */
function numberWordsToDigits(words: string[]): string[] {
  const out: string[] = [];
  let i = 0;

  /** Reads a number from 0 to 99 at the current position. */
  function readSmall(): number | null {
    const word = words[i];
    if (word in UNITS) {
      i++;
      return UNITS[word];
    }
    if (word in TENS) {
      i++;
      const unit = UNITS[words[i]];
      if (unit >= 1 && unit <= 9) {
        i++;
        return TENS[word] + unit;
      }
      return TENS[word];
    }
    return null;
  }

  while (i < words.length) {
    if (words[i] === "a" && words[i + 1] === "hundred") words[i] = "one";
    let value = readSmall();
    if (value === null) {
      out.push(words[i++]);
      continue;
    }
    if (words[i] === "hundred") {
      i++;
      value *= 100;
      if (words[i] === "and" && (words[i + 1] in UNITS || words[i + 1] in TENS)) i++;
      if (i < words.length) value += readSmall() ?? 0;
    }
    out.push(String(value));
  }
  return out;
}

function toWords(raw: string): string[] {
  // "Habakkuk two verse four" is often heard as "... two first four".
  const lower = raw.toLowerCase().replace(/(\w,? )first(?= \w+\W*$)/, "$1verse");
  const text = normalizeOrdinalWords(lower)
    // "2 Timothy" at the start of a command is heard as "to Timothy".
    .replace(/^too? (?=(?:samuel|kings|chronicles|corinthians|thessalonians|timothy|peter)\b)/, "2 ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return text ? numberWordsToDigits(text.split(" ")) : [];
}

const OPENERS = /^(?:(?:please|can you|lets|open|opened|go to|goto|show|read|turn to|play|sing|the|to) )+/;

/** "hymn", and what the engine tends to write in its place */
const HYMN = /^(?:hymns?|hims?|hym|hem|hymnal|m|in|and|pin|song)(?: (?:number|no))? (\d+)$/;

/** Everyday words the engine writes for a book name */
const MISHEARD_BOOKS: Record<string, string> = {
  some: "Psalms",
  sum: "Psalms",
  song: "Psalms",
  songs: "Psalms",
  palm: "Psalms",
  palms: "Psalms",
  sams: "Psalms",
  look: "Luke",
  axe: "Acts",
  axis: "Acts",
  ax: "Acts",
  jobe: "Job",
  dude: "Jude",
  "have a cup": "Habakkuk",
  "have a cook": "Habakkuk",
  "i have a cooked": "Habakkuk",
};

/** Reduces a word to roughly how it sounds, so that spelling differences
 * the ear can't notice don't count against a match. */
function soundKey(text: string): string {
  return text
    .replace(/[^a-z]/g, "")
    .replace(/ph/g, "f")
    .replace(/ch|ck|c|q/g, "k")
    .replace(/z/g, "s")
    .replace(/y/g, "i")
    .replace(/h/g, "")
    .replace(/(.)\1+/g, "$1");
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    row = next;
  }
  return row[b.length];
}

const BOOK_SOUNDS = Array.from(new Set(Object.values(BOOK_ALIASES)), (book) => ({
  book,
  key: soundKey(book.toLowerCase()),
}));

/** The book whose name sounds most like the text, if it is close enough. */
function closestBook(text: string): string | null {
  const key = soundKey(text);
  if (key.length < 4) return null;
  let best: string | null = null;
  let bestScore = 0.22; // edits allowed per letter, counting both words
  for (const candidate of BOOK_SOUNDS) {
    const score = editDistance(key, candidate.key) / (key.length + candidate.key.length);
    if (score < bestScore) {
      best = candidate.book;
      bestScore = score;
    }
  }
  return best;
}

function findBook(text: string): string | null {
  const exact = resolveBookName(text);
  if (exact) return exact;
  if (Object.hasOwn(MISHEARD_BOOKS, text)) return MISHEARD_BOOKS[text];

  const [, prefix, name] = text.match(/^(?:([123]) )?(.*)$/)!;
  const book = closestBook(name);
  return book && resolveBookName(`${prefix ? `${prefix} ` : ""}${book.toLowerCase()}`);
}

/** Works out chapter and verse from the numbers heard after the book. */
function findPlace(
  book: string,
  numbers: string[],
  countVerses: VerseCounter
): { chapter: number; verse: number | null } {
  const exists = (chapter: number, verse: number) =>
    verse >= 1 && verse <= countVerses(book, chapter);

  const chapter = Number(numbers[0]);
  const verse = numbers.length > 1 ? Number(numbers[1]) : null;
  if (exists(chapter, verse ?? 1)) return { chapter, verse };

  if (verse === null) {
    // "six ten" sounds just like "sixteen".
    const split = { chapter: chapter - 10, verse: 10 };
    return chapter > 12 && chapter < 20 && exists(split.chapter, split.verse)
      ? split
      : { chapter, verse };
  }

  // Psalm 119 is often called "one nineteen", and verse 105 "one oh five":
  // join the numbers and look for a place to split them that really exists.
  const digits = numbers.join("");
  if (exists(Number(digits), 1)) return { chapter: Number(digits), verse: null };
  for (let i = 1; i < digits.length; i++) {
    if (digits[i] === "0") continue;
    const split = { chapter: Number(digits.slice(0, i)), verse: Number(digits.slice(i)) };
    if (exists(split.chapter, split.verse)) return split;
  }
  return { chapter, verse };
}

export function parseVoiceCommand(raw: string, countVerses: VerseCounter): VoiceParseResult {
  const text = toWords(raw).join(" ").replace(OPENERS, "");

  const hymnMatch = text.match(HYMN);
  if (hymnMatch) return { type: "hymn", number: Number(hymnMatch[1]) };

  const bibleMatch = text.match(
    /^((?:[123] )?[a-z]+(?: [a-z]+)*?)(?: (?:chapters?|chatter))? (\d+(?: (?:(?:and|verses?|to) )*\d+)*)$/
  );
  if (!bibleMatch) return null;
  const book = findBook(bibleMatch[1]);
  if (!book) return null;
  const numbers = bibleMatch[2].match(/\d+/g)!;
  return { type: "bible", book, ...findPlace(book, numbers, countVerses) };
}
