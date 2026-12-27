import { create } from "zustand";
import { buildItem } from "../engine/presentationEngine";
import { ContentSource, ScheduleEntry, ScheduleFile } from "../shared/types";
import { usePresentationStore } from "./presentationStore";

interface ScheduleState {
  entries: ScheduleEntry[];
  filePath: string | null;
  /** There are changes that the saved file doesn't have. */
  dirty: boolean;
  error: string | null;

  /** Brings back the schedule from the last time the app was open. */
  restore: () => Promise<void>;
  /** Picks up edited notes, and media that was removed or added back. */
  refresh: () => Promise<void>;
  add: (source: ContentSource) => void;
  remove: (id: string) => void;
  move: (id: string, toIndex: number) => void;
  preview: (id: string) => void;
  newSchedule: () => void;
  open: () => Promise<void>;
  save: (saveAs?: boolean) => Promise<void>;
}

function isSource(value: unknown): value is ContentSource {
  const s = value as ContentSource | null;
  switch (s?.type) {
    case "hymn":
      return Array.isArray(s.hymn?.chapters);
    case "bible":
      return !!s.reference && Array.isArray(s.verses);
    case "media":
      return typeof s.media?.filePath === "string";
    case "note":
      return typeof s.note?.body === "string" && typeof s.note.title === "string";
    default:
      return false;
  }
}

function parseSchedule(content: string): ScheduleFile | null {
  try {
    const parsed = JSON.parse(content) as ScheduleFile;
    if (!Array.isArray(parsed.entries)) return null;
    if (!parsed.entries.every((e) => isSource(e?.source))) return null;
    return {
      ...parsed,
      entries: parsed.entries.map((e) => ({ id: crypto.randomUUID(), source: e.source })),
    };
  } catch {
    return null;
  }
}

function confirmDiscard(): boolean {
  const { dirty, entries } = useScheduleStore.getState();
  if (!dirty || entries.length === 0) return true;
  return window.confirm("This service has changes you haven't saved. Continue without saving?");
}

export const useScheduleStore = create<ScheduleState>((set, get) => {
  function change(entries: ScheduleEntry[]) {
    set({ entries, dirty: true, error: null });
  }

  return {
    entries: [],
    filePath: null,
    dirty: false,
    error: null,

    restore: async () => {
      const content = await window.obh?.loadScheduleDraft();
      const draft = content ? parseSchedule(content) : null;
      if (!draft) return;
      set({
        entries: draft.entries,
        filePath: draft.filePath ?? null,
        dirty: draft.dirty ?? false,
      });
      await get().refresh();
    },

    refresh: async () => {
      const [notes, media] = await Promise.all([
        window.obh?.listNotes(),
        window.obh?.listMedia(),
      ]);
      if (!notes || !media) return;
      set({
        entries: get().entries.map((entry): ScheduleEntry => {
          const { source } = entry;
          if (source.type === "note") {
            const note = notes.items.find((n) => n.id === source.note.id);
            return note ? { ...entry, source: { ...source, note } } : entry;
          }
          if (source.type === "media") {
            // Media that was removed and added again has a new id.
            const found =
              media.items.find((m) => m.id === source.media.id) ??
              media.items.find((m) => m.filePath === source.media.filePath);
            return found
              ? { id: entry.id, source: { ...source, media: found } }
              : { ...entry, missing: true };
          }
          return entry;
        }),
      });
    },

    add: (source) => change([...get().entries, { id: crypto.randomUUID(), source }]),

    remove: (id) => change(get().entries.filter((e) => e.id !== id)),

    move: (id, toIndex) => {
      const entries = [...get().entries];
      const from = entries.findIndex((e) => e.id === id);
      if (from < 0 || toIndex < 0 || toIndex >= entries.length || toIndex === from) return;
      const [entry] = entries.splice(from, 1);
      entries.splice(toIndex, 0, entry);
      change(entries);
    },

    preview: (id) => {
      const entry = get().entries.find((e) => e.id === id);
      if (!entry || entry.missing) return;
      const { displayMode, splitLongVerses, loadItem } = usePresentationStore.getState();
      loadItem({
        ...buildItem(entry.source, displayMode, splitLongVerses),
        scheduleEntryId: id,
      });
    },

    newSchedule: () => {
      if (!confirmDiscard()) return;
      set({ entries: [], filePath: null, dirty: false, error: null });
    },

    open: async () => {
      if (!confirmDiscard()) return;
      try {
        const file = await window.obh?.openSchedule();
        if (!file) return;
        const schedule = parseSchedule(file.content);
        if (!schedule) {
          set({ error: "That file isn't a saved service, or it is damaged." });
          return;
        }
        set({
          entries: schedule.entries,
          filePath: file.filePath,
          dirty: false,
          error: null,
        });
        await get().refresh();
      } catch {
        set({ error: "That file couldn't be opened." });
      }
    },

    save: async (saveAs = false) => {
      const { entries, filePath } = get();
      const file: ScheduleFile = { entries };
      try {
        const saved = await window.obh?.saveSchedule(
          JSON.stringify(file),
          saveAs ? null : filePath
        );
        if (!saved) return;
        // Something may have been added while the save window was open.
        set({ filePath: saved, dirty: get().entries !== entries, error: null });
      } catch {
        set({ error: "The service couldn't be saved there. Try Save as." });
      }
    },
  };
});

useScheduleStore.subscribe((s, prev) => {
  if (s.entries === prev.entries && s.filePath === prev.filePath && s.dirty === prev.dirty) return;
  const draft: ScheduleFile = { entries: s.entries, filePath: s.filePath, dirty: s.dirty };
  window.obh?.storeScheduleDraft(JSON.stringify(draft));
});

/** Sends the preview live. If it came from the schedule, the next item is
 * then put in the preview, so a service can be run with Enter alone. */
export function takeLive(): void {
  const { item, goLive } = usePresentationStore.getState();
  if (!item) return;
  goLive();

  const { entries, preview } = useScheduleStore.getState();
  const index = entries.findIndex((e) => e.id === item.scheduleEntryId);
  if (index < 0) return;
  const next = entries.slice(index + 1).find((e) => !e.missing);
  if (next) preview(next.id);
}
