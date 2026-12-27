import wordPieces from "./wordPieces.json";

/**
 * Every command the Voice button understands, as a graph of word pieces. The
 * recogniser only follows paths in this graph, so whatever it hears comes out
 * as a hymn or a scripture that exists. That matters most for accents the
 * speech model has heard little of.
 */

export interface VoiceVocabulary {
  hymnNumbers: number[];
  /** Book name as in bible.json -> number of verses in each chapter */
  books: Record<string, number[]>;
}

export interface HymnCommand {
  type: "hymn";
  number: number;
}

export interface BibleCommand {
  type: "bible";
  book: string;
  chapter: number;
  /** null means the whole chapter */
  verse: number | null;
  /** Last verse of a range such as "verse 4 to 7" */
  endVerse: number | null;
}

export type VoiceCommand = HymnCommand | BibleCommand;

/** What has been understood so far along a path */
export interface Slots {
  hymn?: number;
  book?: string;
  chapter?: number;
  verse?: number;
  endVerse?: number;
}

export interface GraphNode {
  arcs: Map<string, GraphNode>;
  /** Where each whole word leads; only used while building */
  words: Map<string, GraphNode>;
  /** Nodes to carry on from without hearing anything */
  links: Array<{ to: GraphNode; slots?: Slots }>;
  isEnd?: boolean;
}

function newNode(): GraphNode {
  return { arcs: new Map(), words: new Map(), links: [] };
}

/** What the speech model tends to write when it hears these words, above all
 * from speakers whose accent it does not know well. */
const HEARD_AS: Record<string, string[]> = {
  hymn: ["him", "hem"],
  verse: ["vers", "first", "fast"],
  chapter: ["chapters"],
  three: ["tree"],
  thirteen: ["tirteen"],
  thirty: ["dirty"],
  four: ["fourth"],
  five: ["fifth"],
  six: ["sixth"],
  seven: ["seventh"],
  eight: ["eighth"],
  nine: ["ninth"],
  ten: ["tenth"],
  psalm: ["some", "sam", "palm"],
  john: ["jon"],
  acts: ["act", "ax"],
  luke: ["look"],
  mark: ["marks"],
  matthew: ["mathew", "matthews"],
  romans: ["roman"],
  hebrews: ["hebrew"],
  judges: ["judge"],
  kings: ["king"],
  chronicles: ["chronicle"],
  samuel: ["samuels"],
  corinthians: ["corinthian"],
  galatians: ["galatian"],
  ephesians: ["ephesian", "efesians", "hesians"],
  philippians: ["philippian", "philippines"],
  colossians: ["colossian"],
  thessalonians: ["tessalonians", "salonians"],
  timothy: ["timoty"],
  titus: ["titles"],
  philemon: ["philimon"],
  habakkuk: ["habakuk", "abakuk", "habacook", "abacook"],
  haggai: ["hagai", "haggi"],
  malachi: ["malaki", "malachy"],
  micah: ["micha"],
  isaiah: ["isaya"],
  nehemiah: ["nehemia"],
  obadiah: ["obadia"],
  zechariah: ["zekariah"],
};

function addPieces(from: GraphNode, word: string): GraphNode {
  let node = from;
  for (const piece of (wordPieces as Record<string, string[]>)[word]) {
    let next = node.arcs.get(piece);
    if (!next) node.arcs.set(piece, (next = newNode()));
    node = next;
  }
  return node;
}

/** Adds a phrase below a node, sharing the beginning of phrases that start
 * alike, and returns the node where it ends. */
function addPhrase(from: GraphNode, phrase: string): GraphNode {
  let node = from;
  for (const word of phrase.split(" ")) {
    let next = node.words.get(word);
    if (!next) {
      next = addPieces(node, word);
      for (const other of HEARD_AS[word] ?? []) addPieces(node, other).links.push({ to: next });
      node.words.set(word, next);
    }
    node = next;
  }
  return node;
}

const SMALL = (
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen " +
  "fifteen sixteen seventeen eighteen nineteen"
).split(" ");
const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

function sayBelow100(n: number): string {
  if (n < 20) return SMALL[n];
  return n % 10 ? `${TENS[Math.floor(n / 10)]} ${SMALL[n % 10]}` : TENS[n / 10];
}

/** The ways people say a number: 105 is "one hundred and five", "a hundred
 * and five", "one hundred five", "one oh five" or "one zero five". */
export function waysToSay(n: number): string[] {
  if (n < 100) {
    // Digit by digit, as in "hymn four two"
    const digits = n > 20 ? [`${SMALL[Math.floor(n / 10)]} ${SMALL[n % 10]}`] : [];
    return [sayBelow100(n), ...digits];
  }
  if (n >= 1000) {
    const rest = n % 1000;
    const thousand = `${sayBelow100(Math.floor(n / 1000))} thousand`;
    if (!rest) return [thousand];
    return waysToSay(rest).flatMap((r) => [`${thousand} ${r}`, `${thousand} and ${r}`]);
  }
  const hundreds = SMALL[Math.floor(n / 100)];
  const rest = n % 100;
  const starts = n < 200 ? [`${hundreds} hundred`, "a hundred"] : [`${hundreds} hundred`];
  if (!rest) return starts;
  const small = sayBelow100(rest);
  const ways = starts.flatMap((s) => [`${s} and ${small}`, `${s} ${small}`]);
  if (rest < 10) return [...ways, `${hundreds} oh ${small}`, `${hundreds} zero ${small}`];
  ways.push(`${hundreds} ${small}`);
  if (rest > 10) ways.push(`${hundreds} ${SMALL[Math.floor(rest / 10)]} ${SMALL[rest % 10]}`);
  return ways;
}

const ORDINALS: Record<string, string[]> = {
  "1": ["first", "one"],
  "2": ["second", "two"],
  "3": ["third", "three"],
};

const OTHER_NAMES: Record<string, string[]> = {
  Psalms: ["psalm", "psalms", "the book of psalms"],
  Proverbs: ["proverbs", "proverb"],
  Revelation: ["revelation", "revelations"],
  "Song of Solomon": ["song of solomon", "songs of solomon", "song of songs"],
};

function waysToSayBook(book: string): string[] {
  const numbered = book.match(/^([123]) (.+)$/);
  if (numbered) return ORDINALS[numbered[1]].map((o) => `${o} ${numbered[2].toLowerCase()}`);
  return OTHER_NAMES[book] ?? [book.toLowerCase()];
}

const OPENERS = ["open", "go to", "show", "read", "turn to", "let us read", "let us open", "please open"];

export function buildCommandGraph({ hymnNumbers, books }: VoiceVocabulary): GraphNode {
  const end: GraphNode = { ...newNode(), isEnd: true };
  const root = newNode();
  const start = newNode();
  root.links.push({ to: start });
  for (const opener of OPENERS) addPhrase(root, opener).links.push({ to: start });

  const hymn = newNode();
  for (const name of ["hymn", "hymn number", "song", "song number", "number"]) {
    addPhrase(start, name).links.push({ to: hymn });
  }
  for (const number of hymnNumbers) {
    for (const way of waysToSay(number)) {
      addPhrase(hymn, way).links.push({ to: end, slots: { hymn: number } });
    }
  }

  // Chapters with equally many verses share one set of verse numbers.
  const verseNodes = new Map<string, GraphNode>();
  function verses(count: number, slot: "verse" | "endVerse"): GraphNode {
    const key = `${slot} ${count}`;
    let node = verseNodes.get(key);
    if (node) return node;
    node = newNode();
    verseNodes.set(key, node);
    for (let verse = 1; verse <= count; verse++) {
      for (const way of waysToSay(verse)) {
        const said = addPhrase(node, way);
        said.links.push({ to: end, slots: { [slot]: verse } });
        if (slot === "verse" && verse < count) {
          for (const until of ["to", "through"]) {
            addPhrase(said, until).links.push({
              to: verses(count, "endVerse"),
              slots: { verse },
            });
          }
        }
      }
    }
    return node;
  }

  for (const [book, verseCounts] of Object.entries(books)) {
    const chapters = newNode();
    addPhrase(chapters, "chapter").links.push({ to: chapters });
    verseCounts.forEach((verseCount, i) => {
      const chapter = i + 1;
      const afterChapter = newNode();
      const verse = verses(verseCount, "verse");
      afterChapter.links.push({ to: end }, { to: verse });
      addPhrase(afterChapter, "verse").links.push({ to: verse });
      addPhrase(afterChapter, "verses").links.push({ to: verse });
      for (const way of waysToSay(chapter)) {
        addPhrase(chapters, way).links.push({ to: afterChapter, slots: { chapter } });
      }
    });
    if (verseCounts.length === 1) {
      // Nobody says "chapter one" for these: "Jude five" is a verse.
      const verse = verses(verseCounts[0], "verse");
      chapters.links.push({ to: verse, slots: { chapter: 1 } });
      addPhrase(chapters, "verse").links.push({ to: verse, slots: { chapter: 1 } });
    }
    for (const way of waysToSayBook(book)) {
      addPhrase(start, way).links.push({ to: chapters, slots: { book } });
    }
  }
  return root;
}

export function toCommand(slots: Slots): VoiceCommand {
  if (slots.hymn !== undefined) return { type: "hymn", number: slots.hymn };
  const { book, chapter, verse = null, endVerse = null } = slots;
  const isRange = verse !== null && endVerse !== null && endVerse > verse;
  return { type: "bible", book: book!, chapter: chapter!, verse, endVerse: isRange ? endVerse : null };
}
