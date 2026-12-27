import { useEffect, useState } from "react";
import { formatDuration, useRecorderStore } from "../../store/recorderStore";

interface Props {
  onClose: () => void;
}

const STATUS_TEXT = {
  idle: "Ready to record",
  starting: "Starting…",
  recording: "Recording",
  paused: "Paused",
  stopped: "Stopped, not saved yet",
} as const;

export default function RecorderModal({ onClose }: Props) {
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
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const active = status === "recording" || status === "paused";

  useEffect(() => {
    async function refresh() {
      const all = await navigator.mediaDevices.enumerateDevices();
      // "default" and "communications" are Windows aliases of real devices.
      const inputs = all.filter(
        (d) =>
          d.kind === "audioinput" && !["", "default", "communications"].includes(d.deviceId)
      );
      setDevices(inputs);
    }
    void refresh();
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () => navigator.mediaDevices.removeEventListener("devicechange", refresh);
  }, []);

  function handleDiscard() {
    if (window.confirm("Delete this recording? This can't be undone.")) void discard();
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Sound recorder</h3>

        <label className="recorder-device">
          Microphone
          <select
            className="modal-input"
            value={deviceId}
            disabled={status !== "idle"}
            onChange={(e) => setDeviceId(e.target.value)}
          >
            <option value="">Default microphone</option>
            {deviceId && !devices.some((d) => d.deviceId === deviceId) && (
              <option value={deviceId}>Chosen microphone (not connected)</option>
            )}
            {devices.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || `Microphone ${i + 1}`}
              </option>
            ))}
          </select>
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
        {savedPath && <p className="modal-hint recorder-saved">Saved to {savedPath}</p>}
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
