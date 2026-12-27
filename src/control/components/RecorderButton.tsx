import { formatDuration, useRecorderStore } from "../../store/recorderStore";

interface Props {
  onClick: () => void;
}

/** Header button that doubles as the recording indicator, so the operator
 * can see it is still running with the recorder window closed. */
export default function RecorderButton({ onClick }: Props) {
  const status = useRecorderStore((s) => s.status);
  // Selecting the formatted text re-renders once a second, not per batch.
  const time = useRecorderStore((s) => formatDuration(s.seconds));

  const label =
    status === "recording"
      ? `● ${time}`
      : status === "paused"
        ? `❚❚ ${time}`
        : status === "stopped"
          ? "Unsaved recording"
          : "Record";

  return (
    <button
      className={status === "recording" ? "btn btn-record recording" : "btn btn-record"}
      onClick={onClick}
      title="Sound recorder"
    >
      {label}
    </button>
  );
}
