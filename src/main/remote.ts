import crypto from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import {
  AppMessage,
  EMPTY_REMOTE_STATE,
  PhoneMessage,
  REMOTE_CLOCK_MS,
  REMOTE_CODE_LENGTH,
  RemoteCommand,
  RemoteSearchReply,
  RemoteState,
} from "../shared/remote";

/** Everyone in church may be on the same WiFi, so a phone must give the code
 * shown on the computer before it can control anything, and guessing is
 * slowed down. */
const MAX_WRONG_CODES = 5;
const WRONG_CODE_WAIT_MS = 60_000;
/** A tap that took longer than this to arrive is dropped: moving the slides
 * long after someone pressed the button would only confuse the service. */
const MAX_COMMAND_AGE_MS = 4000;

interface Phone {
  id: string;
  socket: WebSocket;
  allowed: boolean;
  /** Has answered since the last clock message. */
  responding: boolean;
}

export function newRemoteCode(): string {
  return String(crypto.randomInt(10 ** REMOTE_CODE_LENGTH)).padStart(REMOTE_CODE_LENGTH, "0");
}

/** The connections from phones acting as a remote control. It passes commands
 * on to the control window, which is what actually runs the slides. */
export class RemoteHub {
  readonly sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  private phones = new Set<Phone>();
  private wrongCodes = new Map<string, { count: number; until: number }>();
  private state: RemoteState = EMPTY_REMOTE_STATE;
  private clock: NodeJS.Timeout | null = null;
  private code: string | null = null;

  constructor(
    private onCommand: (phoneId: string, command: RemoteCommand) => void,
    private onPhonesChanged: () => void
  ) {
    this.sockets.on("connection", (socket, request) =>
      this.accept(socket, request.socket.remoteAddress ?? "")
    );
  }

  get running(): boolean {
    return this.code !== null;
  }

  get phoneCount(): number {
    return [...this.phones].filter((p) => p.allowed).length;
  }

  /** Starts taking phones, or switches to another code. Phones that joined
   * with the old code are disconnected. */
  start(code: string): void {
    this.disconnectAll();
    this.code = code;
    this.clock ??= setInterval(() => this.tick(), REMOTE_CLOCK_MS);
  }

  stop(): void {
    this.code = null;
    if (this.clock) clearInterval(this.clock);
    this.clock = null;
    this.disconnectAll();
  }

  setState(state: RemoteState): void {
    this.state = state;
    for (const phone of this.phones) {
      if (phone.allowed) this.send(phone, { type: "state", state });
    }
  }

  reply(phoneId: string, reply: RemoteSearchReply): void {
    const phone = [...this.phones].find((p) => p.id === phoneId);
    if (phone) this.send(phone, { type: "results", reply });
  }

  private disconnectAll(): void {
    for (const phone of this.phones) phone.socket.close();
    this.phones.clear();
    this.onPhonesChanged();
  }

  private accept(socket: WebSocket, address: string): void {
    const phone: Phone = { id: crypto.randomUUID(), socket, allowed: false, responding: true };
    this.phones.add(phone);
    socket.on("pong", () => {
      phone.responding = true;
    });
    socket.on("message", (data) => {
      phone.responding = true;
      let message: PhoneMessage;
      try {
        message = JSON.parse(String(data)) as PhoneMessage;
      } catch {
        return;
      }
      if (!this.phones.has(phone)) return;
      if (message?.type === "hello") this.checkCode(phone, address, message.code);
      else if (message?.type === "command" && phone.allowed && message.command) {
        const age = Date.now() - message.at;
        if (age <= MAX_COMMAND_AGE_MS) this.onCommand(phone.id, message.command);
      }
    });
    // Without a listener, a dropped connection would be an uncaught error.
    socket.on("error", () => socket.terminate());
    socket.on("close", () => {
      if (this.phones.delete(phone) && phone.allowed) this.onPhonesChanged();
    });
  }

  private checkCode(phone: Phone, address: string, code: unknown): void {
    if (phone.allowed) return;
    const now = Date.now();
    const earlier = this.wrongCodes.get(address);
    const wrong = earlier && earlier.until > now ? earlier : { count: 0, until: 0 };
    if (wrong.count >= MAX_WRONG_CODES) {
      this.send(phone, { type: "denied", reason: "wait" });
      phone.socket.close();
      return;
    }
    if (code !== this.code) {
      this.wrongCodes.set(address, { count: wrong.count + 1, until: now + WRONG_CODE_WAIT_MS });
      this.send(phone, { type: "denied", reason: "code" });
      phone.socket.close();
      return;
    }
    this.wrongCodes.delete(address);
    phone.allowed = true;
    this.send(phone, { type: "welcome" });
    this.send(phone, { type: "clock", now });
    this.send(phone, { type: "state", state: this.state });
    this.onPhonesChanged();
  }

  private tick(): void {
    for (const phone of this.phones) {
      if (!phone.responding) {
        phone.socket.terminate();
        continue;
      }
      phone.responding = false;
      // Not asked to answer, so a connection that never gives a code ends.
      if (!phone.allowed) continue;
      phone.socket.ping();
      this.send(phone, { type: "clock", now: Date.now() });
    }
  }

  private send(phone: Phone, message: AppMessage): void {
    if (phone.socket.readyState === WebSocket.OPEN) phone.socket.send(JSON.stringify(message));
  }
}
