import { Hymn } from "../shared/types";

/** Songs whose title, number, scripture or lyrics contain the text. */
export function filterHymns(hymns: Hymn[], query: string): Hymn[] {
  const q = query.trim().toLowerCase();
  if (!q) return hymns;
  return hymns.filter((h) => {
    if (h.title.toLowerCase().includes(q)) return true;
    if ((h.scripture ?? "").toLowerCase().includes(q)) return true;
    if (String(h.id).toLowerCase().includes(q)) return true;
    return h.chapters.some((block) =>
      block.verses.some((line) => line.toLowerCase().includes(q))
    );
  });
}
