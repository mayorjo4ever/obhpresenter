import { BibleReference, BibleVerse } from "../shared/types";

/**
 * This app doesn't own Bible data — it borrows it. Point this at a JSON
 * export from your pgtranscript / Laravel KJV app (or any KJV source) in
 * this flat shape:
 *
 *   [{ "book": "John", "chapter": 3, "verse": 16, "text": "For God so loved..." }, ...]
 *
 * Drop the file at src/data/bible.json and this module will use it.
 * Until then, lookups just return an empty array so the rest of the app
 * still runs — the Bible tab will show "no data loaded" instead of crashing.
 */

let cache: BibleVerse[] | null = null;

async function loadAll(): Promise<BibleVerse[]> {
  if (cache) return cache;
  try {
    // Dynamic import so a missing file doesn't break the build.
    const mod = await import("./bible.json");
    cache = (mod.default ?? mod) as unknown as BibleVerse[];
  } catch {
    cache = [];
  }
  return cache;
}

export async function getVerses(ref: BibleReference): Promise<BibleVerse[]> {
  const all = await loadAll();
  return all.filter(
    (v) =>
      v.book.toLowerCase() === ref.book.toLowerCase() &&
      v.chapter === ref.chapter &&
      v.verse >= ref.startVerse &&
      v.verse <= ref.endVerse
  );
}

/** Every verse in a chapter, in order — used when a reference is typed or
 * spoken without a specific verse (e.g. "Ps 23", "Matthew 7"). */
export async function getChapterVerses(
  book: string,
  chapter: number
): Promise<BibleVerse[]> {
  const all = await loadAll();
  return all
    .filter((v) => v.book.toLowerCase() === book.toLowerCase() && v.chapter === chapter)
    .sort((a, b) => a.verse - b.verse);
}

export async function searchBooks(query: string): Promise<string[]> {
  const all = await loadAll();
  const books = Array.from(new Set(all.map((v) => v.book)));
  return books.filter((b) => b.toLowerCase().includes(query.toLowerCase()));
}

export async function getBooks(): Promise<string[]> {
  const all = await loadAll();
  const seen = new Set<string>();
  const books: string[] = [];
  for (const v of all) {
    if (!seen.has(v.book)) {
      seen.add(v.book);
      books.push(v.book);
    }
  }
  return books;
}

export async function getChapterCount(book: string): Promise<number> {
  const all = await loadAll();
  let max = 0;
  for (const v of all) {
    if (v.book === book && v.chapter > max) max = v.chapter;
  }
  return max;
}

/** Looks up how many verses a chapter has (0 if there is no such chapter). */
export async function getVerseCounter(): Promise<(book: string, chapter: number) => number> {
  const last = new Map<string, number>();
  for (const { book, chapter, verse } of await loadAll()) {
    const key = `${book} ${chapter}`;
    last.set(key, Math.max(last.get(key) ?? 0, verse));
  }
  return (book, chapter) => last.get(`${book} ${chapter}`) ?? 0;
}

export interface VerseMatch {
  verse: BibleVerse;
  /** [start, end) offsets into verse.text of the words that matched */
  highlights: Array<[number, number]>;
}

export interface VerseSearchResult {
  matches: VerseMatch[];
  /** How many verses matched in all, including those past the limit */
  total: number;
}

const WORD = /[\p{L}\p{N}]+(?:['’‘][\p{L}\p{N}]+)*/gu;

/** Lowercased word with apostrophes dropped, so "Lord's" typed on a
 * keyboard matches the curly "Lord’s" in the KJV text. */
function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/['’‘]/g, "");
}

function toWords(text: string): string[] {
  return (text.match(WORD) ?? []).map(normalizeWord);
}

/** Each verse as " word word word " — punctuation gone, and every word
 * preceded by a space so " lov" finds words that start with "lov". */
let searchIndex: string[] | null = null;

function findHighlights(
  text: string,
  words: string[],
  isPhrase: boolean
): Array<[number, number]> {
  const tokens = Array.from(text.matchAll(WORD), (m) => ({
    word: normalizeWord(m[0]),
    start: m.index,
    end: m.index + m[0].length,
  }));
  if (!isPhrase) {
    return tokens
      .filter((t) => words.some((w) => t.word.startsWith(w)))
      .map((t) => [t.start, t.end]);
  }
  const last = words.length - 1;
  const ranges: Array<[number, number]> = [];
  for (let i = 0; i + last < tokens.length; i++) {
    const hit = words.every((w, j) =>
      j === last ? tokens[i + j].word.startsWith(w) : tokens[i + j].word === w
    );
    if (hit) {
      ranges.push([tokens[i].start, tokens[i + last].end]);
      i += last;
    }
  }
  return ranges;
}

/** Finds verses containing a word or phrase, ignoring case and punctuation.
 * Best matches come first, each group in Bible order: the exact phrase, then
 * the phrase with its last word unfinished ("lov" -> "loved"), then verses
 * that contain all the words but not side by side. */
export async function searchVerses(query: string, limit = 50): Promise<VerseSearchResult> {
  const words = toWords(query);
  if (words.length === 0) return { matches: [], total: 0 };

  const all = await loadAll();
  searchIndex ??= all.map((v) => ` ${toWords(v.text).join(" ")} `);

  const phrase = ` ${words.join(" ")}`;
  const exact: BibleVerse[] = [];
  const partial: BibleVerse[] = [];
  const scattered: BibleVerse[] = [];
  searchIndex.forEach((text, i) => {
    if (text.includes(`${phrase} `)) exact.push(all[i]);
    else if (text.includes(phrase)) partial.push(all[i]);
    else if (words.every((w) => text.includes(` ${w}`))) scattered.push(all[i]);
  });

  const phraseCount = exact.length + partial.length;
  const ranked = [...exact, ...partial, ...scattered];
  return {
    matches: ranked.slice(0, limit).map((verse, i) => ({
      verse,
      highlights: findHighlights(verse.text, words, i < phraseCount),
    })),
    total: ranked.length,
  };
}

export async function hasBibleData(): Promise<boolean> {
  const all = await loadAll();
  return all.length > 0;
}
