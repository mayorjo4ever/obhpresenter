import { FiPlus } from "react-icons/fi";
import { ContentSource } from "../../shared/types";
import { useScheduleStore } from "../../store/scheduleStore";

interface Props {
  source: ContentSource;
  className?: string;
}

export default function AddToScheduleButton({ source, className = "row-add" }: Props) {
  const add = useScheduleStore((s) => s.add);
  return (
    <button
      className={className}
      onClick={() => add(source)}
      title="Add to the service schedule"
      aria-label="Add to the service schedule"
    >
      <FiPlus aria-hidden="true" />
    </button>
  );
}
