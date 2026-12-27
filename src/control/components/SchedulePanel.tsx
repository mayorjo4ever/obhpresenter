import { useState } from "react";
import {
  FiBook,
  FiChevronDown,
  FiChevronUp,
  FiFile,
  FiFileText,
  FiFilm,
  FiFolder,
  FiImage,
  FiMusic,
  FiSave,
  FiX,
} from "react-icons/fi";
import { sourceTitle } from "../../engine/presentationEngine";
import { ContentSource } from "../../shared/types";
import { usePresentationStore } from "../../store/presentationStore";
import { takeLive, useScheduleStore } from "../../store/scheduleStore";

function SourceIcon({ source }: { source: ContentSource }) {
  if (source.type === "hymn") return <FiMusic aria-label="Song" />;
  if (source.type === "bible") return <FiBook aria-label="Scripture" />;
  if (source.type === "note") return <FiFileText aria-label="Note" />;
  return source.media.kind === "video" ? (
    <FiFilm aria-label="Video" />
  ) : (
    <FiImage aria-label="Image" />
  );
}

function fileName(filePath: string): string {
  return (filePath.split(/[\\/]/).pop() ?? filePath).replace(/\.obh$/i, "");
}

export default function SchedulePanel() {
  const { entries, filePath, dirty, error, remove, move, preview, newSchedule, open, save } =
    useScheduleStore();
  const previewId = usePresentationStore((s) => s.item?.scheduleEntryId);
  const liveId = usePresentationStore((s) => s.liveCursor?.item.scheduleEntryId);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  function endDrag() {
    setDragId(null);
    setDropIndex(null);
  }

  return (
    <section className="schedule-panel" aria-label="Service schedule">
      <div className="schedule-header">
        <div className="schedule-heading">
          <h2>Service schedule</h2>
          <span className="schedule-file" title={filePath ?? undefined}>
            {filePath ? fileName(filePath) : "Not saved yet"}
            {filePath && dirty && " (unsaved changes)"}
          </span>
        </div>
        <div className="schedule-actions">
          <button onClick={newSchedule} title="Start a new, empty service">
            <FiFile aria-hidden="true" /> New
          </button>
          <button onClick={() => void open()} title="Open a saved service">
            <FiFolder aria-hidden="true" /> Open
          </button>
          <button
            onClick={() => void save()}
            disabled={entries.length === 0}
            title="Save this service"
          >
            <FiSave aria-hidden="true" /> Save
          </button>
          {filePath && (
            <button onClick={() => void save(true)} title="Save under another name">
              Save as
            </button>
          )}
        </div>
        {error && <p className="modal-error">{error}</p>}
      </div>

      {entries.length === 0 ? (
        <p className="schedule-empty">
          Build your order of service here. Press + beside a hymn, scripture, video or note to
          add it.
        </p>
      ) : (
        <ol className="schedule-list" data-loads-preview>
          {entries.map((entry, i) => {
            const classes = ["schedule-row"];
            if (entry.id === previewId) classes.push("in-preview");
            if (entry.id === liveId) classes.push("is-live");
            if (entry.missing) classes.push("is-missing");
            if (entry.id === dragId) classes.push("is-dragging");
            else if (i === dropIndex) classes.push("is-drop-target");
            return (
              <li
                key={entry.id}
                className={classes.join(" ")}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  setDragId(entry.id);
                }}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  setDropIndex(i);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragId) move(dragId, i);
                  endDrag();
                }}
                onDragEnd={endDrag}
              >
                <button
                  className="schedule-item"
                  onClick={() => preview(entry.id)}
                  onDoubleClick={() => !entry.missing && takeLive()}
                  title={
                    entry.missing
                      ? "This file was moved or removed. Add it again in the Media tab."
                      : "Click to preview, double-click to go live"
                  }
                >
                  <SourceIcon source={entry.source} />
                  <span className="schedule-item-title">{sourceTitle(entry.source)}</span>
                  {entry.missing && <span className="schedule-missing">File missing</span>}
                  {entry.id === liveId && <span className="schedule-live">Live</span>}
                </button>
                <span className="schedule-row-tools">
                  <button
                    onClick={() => move(entry.id, i - 1)}
                    disabled={i === 0}
                    aria-label="Move up"
                    title="Move up"
                  >
                    <FiChevronUp aria-hidden="true" />
                  </button>
                  <button
                    onClick={() => move(entry.id, i + 1)}
                    disabled={i === entries.length - 1}
                    aria-label="Move down"
                    title="Move down"
                  >
                    <FiChevronDown aria-hidden="true" />
                  </button>
                  <button
                    onClick={() => remove(entry.id)}
                    aria-label="Remove from schedule"
                    title="Remove from schedule"
                  >
                    <FiX aria-hidden="true" />
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
