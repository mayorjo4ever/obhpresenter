/**
 * What the phone remote and the app say to each other. Imported by the main
 * process, the control window and the phone page, so no Electron, Node or
 * React imports here.
 */
import type { BibleReference, PresentationItem } from "./types";

export interface RemoteItem {
  id: string;
  type: PresentationItem["type"];
  title: string;
  index: number;
  slides: Array<{ label: string; lines: string[] }>;
}

export interface RemoteScheduleEntry {
  id: string;
  type: PresentationItem["type"];
  title: string;
  missing: boolean;
}

/** Everything the phone shows, sent whole on every change. */
export interface RemoteState {
  live: RemoteItem | null;
  preview: RemoteItem | null;
  isBlank: boolean;
  schedule: RemoteScheduleEntry[];
  liveEntryId: string | null;
  previewEntryId: string | null;
}

export const EMPTY_REMOTE_STATE: RemoteState = {
  live: null,
  preview: null,
  isBlank: false,
  schedule: [],
  liveEntryId: null,
  previewEntryId: null,
};

/** What a search result opens. */
export type RemoteTarget =
  | { type: "hymn"; id: string }
  | { type: "bible"; reference: BibleReference };

export interface RemoteSearchResult {
  target: RemoteTarget;
  title: string;
  detail: string;
}

/** Commands name the item they were meant for. If the operator changed it on
 * the computer in the meantime, the command is ignored rather than applied
 * to something the person with the phone wasn't looking at. */
export type RemoteCommand =
  | { type: "next" }
  | { type: "previous" }
  | { type: "goTo"; itemId: string; index: number }
  | { type: "goLive"; itemId: string }
  | { type: "blank"; on: boolean }
  | { type: "endLive" }
  | { type: "previewEntry"; entryId: string }
  | { type: "load"; target: RemoteTarget }
  | { type: "addToSchedule"; target: RemoteTarget }
  | { type: "moveEntry"; entryId: string; by: 1 | -1 }
  | { type: "removeEntry"; entryId: string }
  | { type: "search"; query: string };

export interface RemoteSearchReply {
  query: string;
  results: RemoteSearchResult[];
}

/** Phone to app. `at` is the app's own clock as the phone last heard it, so
 * that taps held up by bad WiFi can be recognised and dropped. */
export type PhoneMessage =
  | { type: "hello"; code: string }
  | { type: "command"; at: number; command: RemoteCommand };

/** App to phone. */
export type AppMessage =
  | { type: "welcome" }
  | { type: "denied"; reason: "code" | "wait" }
  | { type: "clock"; now: number }
  | { type: "state"; state: RemoteState }
  | { type: "results"; reply: RemoteSearchReply };

export const REMOTE_CODE_LENGTH = 6;
/** How often the app sends its clock. The phone treats a longer silence as a
 * lost connection. */
export const REMOTE_CLOCK_MS = 3000;

export interface RemoteStatus {
  running: boolean;
  /** Address to type by hand. */
  url: string | null;
  /** Other addresses of this computer, in case the first isn't the WiFi. */
  otherUrls: string[];
  code: string | null;
  qrDataUrl: string | null;
  /** How many phones are connected now. */
  phones: number;
  error?: string;
}

export const REMOTE_OFF: RemoteStatus = {
  running: false,
  url: null,
  otherUrls: [],
  code: null,
  qrDataUrl: null,
  phones: 0,
};
