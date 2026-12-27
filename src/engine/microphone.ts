/** Explains why the microphone could not be opened, in words the operator can
 * act on. Null if the error has nothing to do with the microphone. */
export function describeMicrophoneError(error: unknown): string | null {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotFoundError") return "No microphone was found. Connect one and try again.";
  if (name === "OverconstrainedError")
    return "The chosen microphone is not connected. Choose another one.";
  if (name === "NotAllowedError")
    return "The microphone is blocked. Allow desktop apps to use it in your computer's privacy settings.";
  if (name === "NotReadableError")
    return "The microphone could not be opened. Another program may be using it.";
  return null;
}
