import { getChapterVerses, getVerses, searchVerses } from "../data/bibleAdapter";
import { parseReference } from "../data/bibleReference";
import { filterHymns } from "../data/hymnSearch";
import { bibleTitle, buildItem, PresentationCursor, sourceTitle } from "../engine/presentationEngine";
import { ContentSource, Hymn } from "../shared/types";
import {
  RemoteCommand,
  RemoteItem,
  RemoteSearchResult,
  RemoteState,
  RemoteTarget,
} from "../shared/remote";
import { usePresentationStore } from "../store/presentationStore";
import { takeLive, useScheduleStore } from "../store/scheduleStore";

const MAX_HYMNS = 20;
const MAX_VERSES = 20;

function toRemoteItem(cursor: PresentationCursor | null): RemoteItem | null {
  if (!cursor) return null;
  const { id, type, title, slides } = cursor.item;
  return {
    id,
    type,
    title,
    index: cursor.index,
    slides: slides.map(({ label, lines }) => ({ label, lines })),
  };
}

function currentState(): RemoteState {
  const { cursor, liveCursor, isBlank } = usePresentationStore.getState();
  return {
    live: toRemoteItem(liveCursor),
    preview: toRemoteItem(cursor),
    isBlank,
    schedule: useScheduleStore.getState().entries.map(({ id, source, missing }) => ({
      id,
      type: source.type,
      title: sourceTitle(source),
      missing: missing ?? false,
    })),
    liveEntryId: liveCursor?.item.scheduleEntryId ?? null,
    previewEntryId: cursor?.item.scheduleEntryId ?? null,
  };
}

/** Best matches first: that hymn number, then titles, then lyrics. */
function searchHymns(songs: Hymn[], query: string): RemoteSearchResult[] {
  const q = query.toLowerCase();
  const rank = (h: Hymn) =>
    String(h.id) === q ? 0 : h.title.toLowerCase().includes(q) ? 1 : 2;
  return [...filterHymns(songs, query)]
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MAX_HYMNS)
    .map((hymn) => ({
      target: { type: "hymn", id: String(hymn.id) },
      title: sourceTitle({ type: "hymn", hymn }),
      detail: hymn.chapters[0]?.verses[0]?.trim() ?? "",
    }));
}

async function search(songs: Hymn[], query: string): Promise<RemoteSearchResult[]> {
  const parsed = parseReference(query);
  if (parsed) {
    const { book, chapter, verse } = parsed;
    const verses =
      verse !== null
        ? await getVerses({ book, chapter, startVerse: verse, endVerse: verse })
        : await getChapterVerses(book, chapter);
    if (verses.length > 0) {
      const reference = {
        book,
        chapter,
        startVerse: verses[0].verse,
        endVerse: verses[verses.length - 1].verse,
      };
      return [
        { target: { type: "bible", reference }, title: bibleTitle(reference), detail: verses[0].text },
      ];
    }
  }

  const hymns = searchHymns(songs, query);
  // A number is a hymn number, and one letter would match most of the Bible.
  if (query.length < 2 || /^\d+$/.test(query)) return hymns;
  const { matches } = await searchVerses(query, MAX_VERSES);
  return [
    ...hymns,
    ...matches.map(({ verse: v }): RemoteSearchResult => {
      const reference = {
        book: v.book,
        chapter: v.chapter,
        startVerse: v.verse,
        endVerse: v.verse,
      };
      return { target: { type: "bible", reference }, title: bibleTitle(reference), detail: v.text };
    }),
  ];
}

async function findSource(songs: Hymn[], target: RemoteTarget): Promise<ContentSource | null> {
  if (target.type === "hymn") {
    const hymn = songs.find((h) => String(h.id) === target.id);
    return hymn ? { type: "hymn", hymn } : null;
  }
  const { reference } = target;
  const verses = await getVerses(reference);
  return verses.length > 0 ? { type: "bible", reference, verses } : null;
}

async function run(songs: Hymn[], phoneId: string, command: RemoteCommand): Promise<void> {
  const { cursor, liveCursor, isBlank, next, previous, goTo, goToLive, toggleBlank, stopLive } =
    usePresentationStore.getState();

  switch (command.type) {
    case "next":
      return next();
    case "previous":
      return previous();
    case "goTo":
      if (!Number.isInteger(command.index)) return;
      if (liveCursor?.item.id === command.itemId) goToLive(command.index);
      else if (cursor?.item.id === command.itemId) goTo(command.index);
      return;
    case "goLive":
      if (cursor?.item.id === command.itemId) takeLive();
      return;
    case "blank":
      if (isBlank !== command.on) toggleBlank();
      return;
    case "endLive":
      return stopLive();
    case "previewEntry":
      return useScheduleStore.getState().preview(command.entryId);
    case "load": {
      const source = await findSource(songs, command.target);
      if (!source) return;
      const { displayMode, splitLongVerses, loadItem } = usePresentationStore.getState();
      return loadItem(buildItem(source, displayMode, splitLongVerses));
    }
    case "addToSchedule": {
      const source = await findSource(songs, command.target);
      if (source) useScheduleStore.getState().add(source);
      return;
    }
    case "moveEntry": {
      const { entries, move } = useScheduleStore.getState();
      const index = entries.findIndex((e) => e.id === command.entryId);
      return move(command.entryId, index + (command.by === 1 ? 1 : -1));
    }
    case "removeEntry":
      return useScheduleStore.getState().remove(command.entryId);
    case "search": {
      const results = await search(songs, command.query.trim());
      window.obh?.replyToRemote(phoneId, { query: command.query, results });
    }
  }
}

/** Keeps connected phones up to date and carries out what they ask for.
 * Returns a function that stops it. */
export function startRemoteControl(getSongs: () => Hymn[]): () => void {
  const publish = () => window.obh?.sendRemoteState(currentState());
  publish();
  const stops = [
    usePresentationStore.subscribe((s, prev) => {
      if (
        s.cursor !== prev.cursor ||
        s.liveCursor !== prev.liveCursor ||
        s.isBlank !== prev.isBlank
      ) {
        publish();
      }
    }),
    useScheduleStore.subscribe((s, prev) => {
      if (s.entries !== prev.entries) publish();
    }),
    window.obh?.onRemoteCommand((phoneId, command) => {
      run(getSongs(), phoneId, command).catch((err) =>
        console.error("Phone remote command failed", err)
      );
    }),
  ];
  return () => stops.forEach((stop) => stop?.());
}
