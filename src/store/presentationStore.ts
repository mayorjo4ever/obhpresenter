import { create } from "zustand";
import { DisplayMode, Hymn, MediaItem, NoteItem, PresentationItem, ProjectorState } from "../shared/types";
import { buildHymnItem, buildMediaItem, buildNoteItem, PresentationCursor } from "../engine/presentationEngine";

interface PresentationState {
  displayMode: DisplayMode;
  /** The preview: what the operator is getting ready. Selecting content only
   * ever changes this, never the projector. */
  item: PresentationItem | null;
  cursor: PresentationCursor | null;
  /** What the projector is showing. Null unless isLive. */
  liveCursor: PresentationCursor | null;
  isBlank: boolean;
  isLive: boolean;
  background: string | null;
  /** Projector text font — Georgia by default, but the operator can pick
   * from a curated list of Windows-safe fonts (Tahoma, Arial, etc.). */
  fontFamily: string;
  /** Projector text color — white by default, adjustable for contrast
   * against whatever background image is active. */
  fontColor: string;
  /** When true (default), verses longer than ~16 words split into
   * sequential ~2-line screens. When false, a verse always shows as one
   * slide (auto-shrunk to fit by FitText). Applies to content loaded
   * after the toggle changes — it doesn't retroactively rebuild whatever
   * is currently on screen, so switching mid-service can't yank the
   * live display back to the start of a verse. */
  splitLongVerses: boolean;

  setDisplayMode: (mode: DisplayMode) => void;
  loadHymn: (hymn: Hymn) => void;
  loadMedia: (media: MediaItem, loop?: boolean) => void;
  loadNote: (note: NoteItem) => void;
  loadItem: (item: PresentationItem) => void;
  /** Next/previous move the live slides, or the preview when nothing is live. */
  next: () => void;
  previous: () => void;
  goTo: (index: number) => void;
  goToLive: (index: number) => void;
  toggleBlank: () => void;
  /** Sends the preview, at its current slide, to the projector. */
  goLive: () => void;
  stopLive: () => void;
  setBackground: (dataUrl: string | null) => void;
  setFontFamily: (font: string) => void;
  setFontColor: (color: string) => void;
  setSplitLongVerses: (value: boolean) => void;
}

/** Push the live state to the projector window via the preload bridge.
 * No-op outside Electron (e.g. quick UI iteration in a plain browser). */
function broadcast(s: Pick<PresentationState, "liveCursor" | "isBlank" | "isLive">) {
  const live = s.liveCursor;
  const state: ProjectorState = {
    item: live && { ...live.item, source: undefined, scheduleEntryId: undefined },
    currentSlideIndex: live?.index ?? 0,
    isBlank: s.isBlank,
    isLive: s.isLive,
  };
  window.obh?.sendState(state);
}

let lastLoggedItemId: string | null = null;

function buildLogTitle(item: PresentationItem): string {
  if (item.type === "note") {
    const firstLine = item.slides[0]?.lines[0];
    return firstLine ? `${item.title}: ${firstLine}` : item.title;
  }
  return item.title;
}

/** Logs an item the moment it is shown to the congregation. Sending the
 * same item live again (e.g. at another slide) doesn't log it twice. */
function maybeLogItem(item: PresentationItem) {
  if (item.id !== lastLoggedItemId) {
    lastLoggedItemId = item.id;
    window.obh?.appendLog({ type: item.type, title: buildLogTitle(item) });
  }
}

export const usePresentationStore = create<PresentationState>((set, get) => ({
  displayMode: "verse",
  item: null,
  cursor: null,
  liveCursor: null,
  isBlank: false,
  isLive: false,
  background: null,
  fontFamily: "Georgia",
  fontColor: "#ffffff",
  splitLongVerses: true,

  setDisplayMode: (mode) => set({ displayMode: mode }),

  loadHymn: (hymn) => {
    const item = buildHymnItem(hymn, get().displayMode, get().splitLongVerses);
    get().loadItem(item);
  },

  loadMedia: (media, loop = true) => {
    get().loadItem(buildMediaItem(media, loop));
  },

  loadNote: (note) => {
    get().loadItem(buildNoteItem(note));
  },

  loadItem: (item) => set({ item, cursor: new PresentationCursor(item, 0) }),

  next: () => {
    const { isLive, liveCursor, cursor, goTo, goToLive } = get();
    if (isLive && liveCursor) goToLive(liveCursor.index + 1);
    else if (cursor) goTo(cursor.index + 1);
  },

  previous: () => {
    const { isLive, liveCursor, cursor, goTo, goToLive } = get();
    if (isLive && liveCursor) goToLive(liveCursor.index - 1);
    else if (cursor) goTo(cursor.index - 1);
  },

  goTo: (index) => {
    const { cursor } = get();
    if (cursor) set({ cursor: cursor.goTo(index) });
  },

  goToLive: (index) => {
    const { liveCursor } = get();
    if (!liveCursor) return;
    set({ liveCursor: liveCursor.goTo(index) });
    broadcast(get());
  },

  toggleBlank: () => {
    if (!get().isLive) return;
    set({ isBlank: !get().isBlank });
    broadcast(get());
  },

  goLive: () => {
    const { cursor } = get();
    if (!cursor) return;
    // Going live always guarantees the projector actually shows something —
    // otherwise a stale isBlank:true from before could leave it dark even
    // though the operator just pressed "Go Live".
    set({ liveCursor: cursor, isLive: true, isBlank: false });
    broadcast(get());
    maybeLogItem(cursor.item);
  },

  stopLive: () => {
    set({ liveCursor: null, isLive: false, isBlank: false });
    broadcast(get());
  },

  setBackground: (dataUrl) => {
    set({ background: dataUrl });
    window.obh?.sendBackground(dataUrl);
  },

  setFontFamily: (font) => {
    set({ fontFamily: font });
    window.obh?.sendFont(font);
  },

  setFontColor: (color) => {
    set({ fontColor: color });
    window.obh?.sendFontColor(color);
  },

  setSplitLongVerses: (value) => set({ splitLongVerses: value }),
}));
