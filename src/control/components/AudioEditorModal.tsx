import { useEffect, useState } from "react";
import {
  FiArrowDown,
  FiArrowUp,
  FiCornerUpLeft,
  FiCornerUpRight,
  FiImage,
  FiPause,
  FiPlay,
  FiPlus,
  FiTrash2,
} from "react-icons/fi";
import type { AudioTags } from "../../shared/audio";
import { currentPosition, useAudioEditorStore } from "../../store/audioEditorStore";
import {
  formatPosition,
  parsePosition,
  partLength,
  placeParts,
  totalLength,
} from "../../engine/audioTimeline";
import Waveform from "./Waveform";

interface Props {
  onClose: () => void;
}

const TAG_FIELDS: { field: Exclude<keyof AudioTags, "photo">; label: string; hint: string }[] = [
  { field: "title", label: "Title", hint: "Sunday sermon" },
  { field: "author", label: "Author", hint: "Preacher or singer" },
  { field: "album", label: "Album or series", hint: "" },
  { field: "year", label: "Year", hint: "" },
  { field: "genre", label: "Genre", hint: "Sermon, Gospel…" },
  { field: "comment", label: "Comment", hint: "" },
];

/** A time the operator can also type, such as 12:30 */
function TimeField({
  label,
  frame,
  onChange,
}: {
  label: string;
  frame: number;
  onChange: (frame: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    const typed = draft === null ? null : parsePosition(draft);
    setDraft(null);
    if (typed !== null) onChange(typed);
  }

  return (
    <label className="audio-time">
      {label}
      <input
        className="modal-input"
        value={draft ?? formatPosition(frame)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
    </label>
  );
}

/** Its own component, so that only this redraws while playing */
function PlayTime({ total }: { total: number }) {
  const playing = useAudioEditorStore((s) => s.playing);
  const playhead = useAudioEditorStore((s) => s.playhead);
  const [position, setPosition] = useState(playhead);

  useEffect(() => {
    setPosition(currentPosition());
    if (!playing) return;
    const timer = setInterval(() => setPosition(currentPosition()), 100);
    return () => clearInterval(timer);
  }, [playing, playhead]);

  return (
    <span className="audio-clock">
      {formatPosition(position)} / {formatPosition(total)}
    </span>
  );
}

export default function AudioEditorModal({ onClose }: Props) {
  const {
    sources,
    parts,
    past,
    future,
    tags,
    selection,
    playhead,
    playing,
    busy,
    error,
    savedPath,
    pickFiles,
    setSelection,
    removeSelection,
    keepSelection,
    split,
    move,
    removePart,
    undo,
    redo,
    setTag,
    pickPhoto,
    removePhoto,
    togglePlay,
    stopPlaying,
    save,
    startOver,
  } = useAudioEditorStore();
  const total = totalLength(parts);
  const empty = parts.length === 0;
  const started = !empty || past.length > 0;

  useEffect(() => stopPlaying, [stopPlaying]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA"].includes(target.tagName)) return;
      if (e.key === " " && target.tagName !== "BUTTON") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "Delete") {
        removeSelection();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, removeSelection, undo, redo]);

  function select(from: number, to: number) {
    const [start, end] = [from, to].map((f) => Math.max(0, Math.min(total, f)));
    setSelection(end > start ? { from: start, to: end } : null);
  }

  function handleStartOver() {
    if (window.confirm("Clear the editor? Your saved recordings are not deleted.")) {
      void startOver();
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal audio-editor" role="dialog" aria-label="Audio editor">
        <div className="audio-editor-top">
          <h3>Audio editor</h3>
          <div className="audio-row">
            <button className="btn btn-icon" disabled={past.length === 0} onClick={undo}>
              <FiCornerUpLeft aria-hidden="true" />
              Undo
            </button>
            <button className="btn btn-icon" disabled={future.length === 0} onClick={redo}>
              <FiCornerUpRight aria-hidden="true" />
              Redo
            </button>
            <button
              className={empty ? "btn btn-primary btn-icon" : "btn btn-icon"}
              disabled={busy !== null}
              onClick={() => void pickFiles()}
            >
              <FiPlus aria-hidden="true" />
              Add audio files
            </button>
          </div>
        </div>

        {empty ? (
          <p className="audio-empty">
            Add audio files from this computer. You can choose several at once, then cut them or join them into one.
          </p>
        ) : (
          <>
            <Waveform>
              <button className="btn btn-primary btn-icon audio-play" onClick={togglePlay}>
                {playing ? <FiPause aria-hidden="true" /> : <FiPlay aria-hidden="true" />}
                {playing ? "Pause" : selection ? "Play selection" : "Play"}
              </button>
              <PlayTime total={total} />
              <button className="btn" onClick={split}>
                Split here
              </button>
            </Waveform>

            <div className="audio-row">
              <TimeField
                label="From"
                frame={selection?.from ?? playhead}
                onChange={(from) => select(from, selection?.to ?? total)}
              />
              <TimeField
                label="To"
                frame={selection?.to ?? total}
                onChange={(to) => select(selection?.from ?? playhead, to)}
              />
              <button className="btn" disabled={!selection} onClick={removeSelection}>
                Cut out selection
              </button>
              <button className="btn" disabled={!selection} onClick={keepSelection}>
                Keep only selection
              </button>
              {!selection && (
                <span className="modal-hint">Drag across the sound to select a part.</span>
              )}
            </div>
          </>
        )}

        <div className="audio-columns">
          <section>
            <h4 className="modal-subheading">Parts, in playing order</h4>
            {empty && <p className="modal-hint">Nothing added yet.</p>}
            <ol className="audio-parts">
              {placeParts(parts).map(({ part, offset }, index) => {
                const name = sources[part.sourceId]?.name ?? "";
                return (
                  <li key={part.id}>
                    <button
                      className="audio-part-name"
                      title="Select this part"
                      onClick={() => select(offset, offset + partLength(part))}
                    >
                      <span>{name}</span>
                      <small>{formatPosition(partLength(part))}</small>
                    </button>
                    <button
                      className="btn btn-icon"
                      aria-label={`Move ${name} up`}
                      title="Move up"
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <FiArrowUp aria-hidden="true" />
                    </button>
                    <button
                      className="btn btn-icon"
                      aria-label={`Move ${name} down`}
                      title="Move down"
                      disabled={index === parts.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <FiArrowDown aria-hidden="true" />
                    </button>
                    <button
                      className="btn btn-icon"
                      aria-label={`Remove ${name}`}
                      title="Remove"
                      onClick={() => removePart(index)}
                    >
                      <FiTrash2 aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>

          <section>
            <h4 className="modal-subheading">Properties</h4>
            <div className="audio-properties">
              <div className="audio-photo">
                <button className="audio-photo-frame" onClick={() => void pickPhoto()}>
                  {tags.photo ? (
                    <img src={tags.photo} alt="Cover" />
                  ) : (
                    <>
                      <FiImage aria-hidden="true" />
                      Add photo
                    </>
                  )}
                </button>
                {tags.photo && (
                  <button className="btn" onClick={removePhoto}>
                    Remove photo
                  </button>
                )}
              </div>
              <div className="audio-tags">
                {TAG_FIELDS.map(({ field, label, hint }) => (
                  <label key={field}>
                    {label}
                    <input
                      className="modal-input"
                      value={tags[field]}
                      placeholder={hint}
                      maxLength={field === "year" ? 4 : undefined}
                      onChange={(e) =>
                        setTag(
                          field,
                          field === "year" ? e.target.value.replace(/\D/g, "") : e.target.value
                        )
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          </section>
        </div>

        {busy && (
          <p className="modal-hint" role="status">
            {busy}
          </p>
        )}
        {error && <p className="modal-error">{error}</p>}
        {savedPath && <p className="modal-hint recorder-saved">Saved to {savedPath}</p>}

        <div className="modal-actions">
          <button className="btn" disabled={!started && !busy} onClick={handleStartOver}>
            Start over
          </button>
          <div className="modal-actions-right">
            <button className="btn" onClick={onClose}>
              Close
            </button>
            <button
              className="btn btn-primary"
              disabled={empty || busy !== null}
              onClick={() => void save()}
            >
              Save as MP3
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
