import { useEffect, useRef, useState } from "react";
import { FiMic } from "react-icons/fi";
import { getVerseCounts } from "../../data/bibleAdapter";
import { describeMicrophoneError } from "../../engine/microphone";
import { captureVoice, VoiceCapture } from "../../engine/voiceCapture";
import { Hymn } from "../../shared/types";
import type { VoiceCommand } from "../../speech/commandGraph";
import type { VoiceResult } from "../../speech/recognizer";
import MicrophoneSelect from "./MicrophoneSelect";

interface Props {
  hymns: Hymn[];
  onCommand: (command: VoiceCommand) => void;
}

type View =
  | { step: "closed" }
  | { step: "starting" }
  | { step: "listening" }
  | { step: "working" }
  | { step: "loaded"; command: VoiceCommand; others: VoiceCommand[] }
  | { step: "unsure"; heard: string; guesses: VoiceCommand[] }
  | { step: "problem"; message: string };

const DEVICE_KEY = "voice-device-id";
const AUTO_CLOSE_MS = 8000;

/** How much likelier free English may be than the best command, before the
 * command is only offered instead of loaded */
const UNSURE_GAP = 10;
/** Beyond this it was no command at all, so there is nothing to offer */
const HOPELESS_GAP = 25;
/** Guesses this much less likely than the best one aren't worth showing */
const GUESS_RANGE = 6;
const MAX_SHOWN = 4;

function describe(command: VoiceCommand): string {
  if (command.type === "hymn") return `Hymn ${command.number}`;
  const { book, chapter, verse, endVerse } = command;
  if (verse === null) return `${book} ${chapter}`;
  return `${book} ${chapter}:${verse}${endVerse === null ? "" : `-${endVerse}`}`;
}

function toView({ guesses, freeText, freeScore }: VoiceResult): View {
  const best = guesses[0]?.score ?? -Infinity;
  if (freeScore - best > HOPELESS_GAP) return { step: "unsure", heard: freeText, guesses: [] };
  const close = guesses
    .filter((g) => best - g.score < GUESS_RANGE)
    .slice(0, MAX_SHOWN)
    .map((g) => g.command);
  if (freeScore - best > UNSURE_GAP) return { step: "unsure", heard: freeText, guesses: close };
  return { step: "loaded", command: close[0], others: close.slice(1) };
}

/** Press, say "hymn 42" or "John 3 16", and it opens in the preview. The
 * speech engine is part of the app, so this needs no internet connection. */
export default function VoiceCommandButton({ hymns, onCommand }: Props) {
  const [view, setView] = useState<View>({ step: "closed" });
  const [level, setLevel] = useState(0);
  const [deviceId, setDeviceId] = useState(() => localStorage.getItem(DEVICE_KEY) ?? "");
  const rootRef = useRef<HTMLDivElement>(null);
  const captureRef = useRef<VoiceCapture | null>(null);
  const busy =
    view.step === "starting" || view.step === "listening" || view.step === "working";
  const open = view.step !== "closed";

  useEffect(() => {
    if (!open || busy) return;
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setView({ step: "closed" });
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, busy]);

  useEffect(() => {
    if (view.step !== "loaded") return;
    const timer = setTimeout(() => {
      // Not while the operator is choosing something in the panel.
      if (!rootRef.current?.matches(":hover, :focus-within")) setView({ step: "closed" });
    }, AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [view]);

  function load(command: VoiceCommand, others: VoiceCommand[]) {
    onCommand(command);
    setView({ step: "loaded", command, others });
    // So that Enter sends the preview live instead of pressing a button here.
    (document.activeElement as HTMLElement | null)?.blur();
  }

  async function listen() {
    setView({ step: "starting" });
    setLevel(0);
    try {
      // Loads while the operator is still speaking.
      window.obh.prepareVoice().catch((): void => undefined);
      const capture = await captureVoice({ deviceId, onLevel: setLevel });
      captureRef.current = capture;
      setView({ step: "listening" });
      const audio = await capture.audio;
      if (!audio) {
        setView({
          step: "problem",
          message: "This microphone picked up no sound. Check that it is on, or choose another.",
        });
        return;
      }

      setView({ step: "working" });
      const result = await window.obh.recognizeVoice(audio, {
        // Songs added by the operator have no number to call out.
        hymnNumbers: hymns.map((h) => Number(h.id)).filter((n) => Number.isInteger(n) && n > 0 && n < 10000),
        books: await getVerseCounts(),
      });
      const next = toView(result);
      if (next.step === "loaded") load(next.command, next.others);
      else setView(next);
    } catch (error) {
      console.error("Voice command failed", error);
      setView({
        step: "problem",
        message: describeMicrophoneError(error) ?? "Voice could not start. Please try again.",
      });
    }
  }

  function chooseDevice(id: string) {
    localStorage.setItem(DEVICE_KEY, id);
    setDeviceId(id);
  }

  const guessButtons = (guesses: VoiceCommand[], all: VoiceCommand[]) => (
    <div className="voice-guesses">
      {guesses.map((guess) => (
        <button
          key={describe(guess)}
          className="btn"
          onClick={() =>
            load(
              guess,
              all.filter((g) => g !== guess)
            )
          }
        >
          {describe(guess)}
        </button>
      ))}
    </div>
  );

  return (
    <div
      className="voice"
      ref={rootRef}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) setView({ step: "closed" });
      }}
    >
      <button
        className={view.step === "listening" ? "btn btn-voice listening" : "btn btn-voice"}
        disabled={view.step === "starting" || view.step === "working"}
        onClick={view.step === "listening" ? () => captureRef.current?.finish() : listen}
        title='Say "hymn 42" or "John 3 16"'
      >
        <FiMic aria-hidden="true" />
        {view.step === "listening" ? "Done" : "Voice"}
      </button>

      {open && (
        <div className="voice-panel" role="status">
          {view.step === "starting" && <p className="voice-panel-title">Wait…</p>}
          {view.step === "listening" && (
            <>
              <p className="voice-panel-title">Speak now</p>
              <div className="recorder-meter" aria-hidden="true">
                <div
                  className="recorder-meter-fill"
                  style={{ transform: `scaleX(${level})` }}
                />
              </div>
              <p className="voice-panel-dim">
                Say “hymn 42”, or “John chapter 3 verse 16”. If the bar doesn’t move when you
                speak, choose another microphone.
              </p>
            </>
          )}
          {view.step === "working" && <p className="voice-panel-title">Working it out…</p>}
          {view.step === "loaded" && (
            <>
              <p className="voice-panel-title">{describe(view.command)} is in the preview</p>
              {view.others.length > 0 && (
                <>
                  <p className="voice-panel-dim">Not right? Did you say:</p>
                  {guessButtons(view.others, [view.command, ...view.others])}
                </>
              )}
            </>
          )}
          {view.step === "unsure" && (
            <>
              <p className="voice-panel-title">I’m not sure what you said</p>
              {view.heard && <p className="voice-panel-dim">It sounded like “{view.heard}”.</p>}
              {view.guesses.length > 0 && guessButtons(view.guesses, view.guesses)}
              <p className="voice-panel-dim">Press Voice to try again.</p>
            </>
          )}
          {view.step === "problem" && <p>{view.message}</p>}

          {!busy && (
            <label className="voice-panel-mic">
              Microphone
              <MicrophoneSelect value={deviceId} onChange={chooseDevice} />
            </label>
          )}
        </div>
      )}
    </div>
  );
}
