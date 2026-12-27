import { create } from "zustand";
import {
  AppMessage,
  EMPTY_REMOTE_STATE,
  PhoneMessage,
  REMOTE_CLOCK_MS,
  RemoteCommand,
  RemoteSearchReply,
  RemoteState,
} from "../shared/remote";

const CODE_KEY = "obh-remote-code";
const RETRY_MS = 1500;
const SILENCE_MS = REMOTE_CLOCK_MS * 2.5;

type Status =
  /** Asking the person for the code */
  | "code"
  | "connecting"
  | "connected"
  /** Was connected, or can't reach the computer. Keeps trying. */
  | "lost";

interface RemoteStore {
  status: Status;
  codeProblem: string | null;
  state: RemoteState;
  reply: RemoteSearchReply | null;
}

export const useRemoteStore = create<RemoteStore>(() => ({
  status: "connecting",
  codeProblem: null,
  state: EMPTY_REMOTE_STATE,
  reply: null,
}));

let socket: WebSocket | null = null;
let code: string | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let silence: ReturnType<typeof setTimeout> | undefined;
/** The app's clock, and this phone's when it arrived. */
let clock = { app: 0, phone: 0 };

function post(message: PhoneMessage): void {
  socket?.send(JSON.stringify(message));
}

export function send(command: RemoteCommand): void {
  if (useRemoteStore.getState().status !== "connected") return;
  post({ type: "command", at: clock.app + (performance.now() - clock.phone), command });
}

function askForCode(codeProblem: string | null): void {
  code = null;
  localStorage.removeItem(CODE_KEY);
  drop();
  useRemoteStore.setState({ status: "code", codeProblem });
}

/** Lets go of the current connection, without hearing from it again. */
function drop(): void {
  clearTimeout(retry);
  clearTimeout(silence);
  if (!socket) return;
  socket.onopen = socket.onmessage = socket.onclose = null;
  socket.close();
  socket = null;
}

function lost(): void {
  drop();
  useRemoteStore.setState({ status: "lost" });
  retry = setTimeout(connect, RETRY_MS);
}

function watchForSilence(): void {
  clearTimeout(silence);
  silence = setTimeout(lost, SILENCE_MS);
}

function connect(): void {
  drop();
  if (!code) return askForCode(null);
  const { host } = window.location;
  const joining = new WebSocket(`ws://${host}/remote-ws`);
  socket = joining;
  watchForSilence();
  joining.onopen = () => post({ type: "hello", code: code ?? "" });
  joining.onclose = lost;
  joining.onmessage = (event) => {
    watchForSilence();
    const message = JSON.parse(event.data as string) as AppMessage;
    switch (message.type) {
      case "welcome":
        localStorage.setItem(CODE_KEY, code ?? "");
        break;
      case "denied":
        askForCode(
          message.reason === "wait"
            ? "Too many wrong codes. Wait a minute, then try again."
            : "That code isn't right. Check the code on the computer."
        );
        break;
      case "clock":
        clock = { app: message.now, phone: performance.now() };
        break;
      case "state":
        useRemoteStore.setState({ status: "connected", state: message.state });
        break;
      case "results":
        useRemoteStore.setState({ reply: message.reply });
    }
  };
}

export function connectWithCode(entered: string): void {
  code = entered;
  useRemoteStore.setState({ status: "connecting", codeProblem: null });
  connect();
}

/** The QR code opens /remote#123456. */
function takeCodeFromAddress(): string | null {
  const match = /^#(\d+)$/.exec(window.location.hash);
  if (!match) return null;
  history.replaceState(null, "", window.location.pathname);
  return match[1];
}

export function startConnection(): void {
  code = takeCodeFromAddress() ?? localStorage.getItem(CODE_KEY);
  connect();

  // Scanning again while the page is still open only changes the address.
  window.addEventListener("hashchange", () => {
    const scanned = takeCodeFromAddress();
    if (scanned) connectWithCode(scanned);
  });

  // The connection dies while the phone is locked. Waking it should not
  // leave the person waiting for that to be noticed.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && code) connect();
  });
}
