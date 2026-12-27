import { useRef, useState } from "react";
import { FiMic } from "react-icons/fi";
import { getVerseCounter } from "../../data/bibleAdapter";
import { parseVoiceCommand } from "../../data/voiceCommand";
import { describeMicrophoneError } from "../../engine/microphone";
import { captureVoice, VoiceCapture } from "../../engine/voiceCapture";

interface Props {
  onHymnCommand: (number: number) => void;
  onBibleCommand: (book: string, chapter: number, verse: number | null) => void;
  /** Tells the operator what went wrong; null clears the last message */
  onProblem: (message: string | null) => void;
}

type VoiceState = "idle" | "starting" | "listening" | "working";

const LABELS: Record<VoiceState, string> = {
  idle: "Voice",
  starting: "Voice",
  listening: "Listening…",
  working: "Working…",
};

/** Press, say "hymn 42" or "John 3 16", and it opens in the preview. The
 * speech engine is part of the app, so this needs no internet connection. */
export default function VoiceCommandButton({
  onHymnCommand,
  onBibleCommand,
  onProblem,
}: Props) {
  const [state, setState] = useState<VoiceState>("idle");
  const captureRef = useRef<VoiceCapture | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  async function listen() {
    onProblem(null);
    setState("starting");
    try {
      // Loads while the operator is still speaking.
      window.obh.prepareVoice().catch((): void => undefined);
      captureRef.current = await captureVoice();
      setState("listening");
      const audio = await captureRef.current.audio;
      if (!audio) {
        onProblem("Nothing was heard. Check the microphone.");
        return;
      }

      setState("working");
      const heard = (await window.obh.recognizeVoice(audio)).trim().toLowerCase();
      const command = parseVoiceCommand(heard, await getVerseCounter());
      if (command?.type === "hymn") {
        onHymnCommand(command.number);
      } else if (command?.type === "bible") {
        onBibleCommand(command.book, command.chapter, command.verse);
      } else {
        onProblem(
          heard
            ? `Heard “${heard}”. Try “hymn 42” or “John 3 16”.`
            : "No words were heard. Please try again."
        );
      }
    } catch (error) {
      console.error("Voice command failed", error);
      onProblem(describeMicrophoneError(error) ?? "Voice could not start. Please try again.");
    } finally {
      setState("idle");
      // So that Enter sends the preview live instead of pressing Voice again.
      buttonRef.current?.blur();
    }
  }

  return (
    <button
      ref={buttonRef}
      className={state === "listening" ? "btn btn-voice listening" : "btn btn-voice"}
      disabled={state === "starting" || state === "working"}
      onClick={state === "listening" ? () => captureRef.current?.finish() : listen}
      title='Say "hymn 42" or "John 3 16"'
    >
      <FiMic aria-hidden="true" />
      {LABELS[state]}
    </button>
  );
}
