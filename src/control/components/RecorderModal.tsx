import MicrophoneSelect from "./MicrophoneSelect";
import { formatDuration, useRecorderStore } from "../../store/recorderStore";

interface Props {
  onClose: () => void;
  onEdit: (filePath: string) => void;
}

const STATUS_TEXT = {
  idle: "Ready to record",
  starting: "Starting…",
  recording: "Recording",
  paused: "Paused",
  stopped: "Stopped, not saved yet",
} as const;

export default function RecorderModal({ onClose, onEdit }: Props) {
  const {
    status,
    seconds,
    level,
    deviceId,
    removeNoise,
    error,
    savedPath,
    setDeviceId,
    setRemoveNoise,
    start,
    pause,
    resume,
    stop,
    save,
    discard,
  } = useRecorderStore();
  const active = status === "recording" || status === "paused";

  function handleDiscard() {
    if (window.confirm("Delete this recording? This can't be undone.")) void discard();
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Sound recorder</h3>

        <label className="recorder-device">
          Microphone
          <MicrophoneSelect
            value={deviceId}
            disabled={status !== "idle"}
            onChange={setDeviceId}
          />
        </label>

        <label className="recorder-noise">
          <input
            type="checkbox"
            checked={removeNoise}
            disabled={status !== "idle"}
            onChange={(e) => setRemoveNoise(e.target.checked)}
          />
          Remove background noise (best for speech; turn off for music)
        </label>

        <div className="recorder-display">
          <span className={`recorder-status recorder-status--${status}`}>
            {STATUS_TEXT[status]}
          </span>
          <span className="recorder-time">{formatDuration(seconds)}</span>
          <div className="recorder-meter" aria-hidden="true">
            <div
              className="recorder-meter-fill"
              style={{ transform: `scaleX(${active ? level : 0})` }}
            />
          </div>
        </div>

        <div className="recorder-controls">
          {(status === "idle" || status === "starting") && (
            <button
              className="btn btn-primary"
              disabled={status === "starting"}
              onClick={() => void start()}
            >
              Record
            </button>
          )}
          {active && (
            <>
              <button className="btn" onClick={status === "paused" ? resume : pause}>
                {status === "paused" ? "Resume" : "Pause"}
              </button>
              <button className="btn btn-primary" onClick={() => void stop()}>
                Stop
              </button>
            </>
          )}
          {status === "stopped" && (
            <>
              <button className="btn" onClick={handleDiscard}>
                Delete
              </button>
              <button className="btn btn-primary" onClick={() => void save()}>
                Save as MP3
              </button>
            </>
          )}
        </div>

        {error && <p className="modal-error">{error}</p>}
        {savedPath && (
          <>
            <p className="modal-hint recorder-saved">Saved to {savedPath}</p>
            <button className="btn" onClick={() => onEdit(savedPath)}>
              Cut, join or add a photo
            </button>
          </>
        )}
        {active && (
          <p className="modal-hint">
            You can close this window. Recording continues while you present.
          </p>
        )}

        <div className="modal-actions">
          <span />
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
