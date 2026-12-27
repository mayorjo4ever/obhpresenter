import { useEffect, useState } from "react";

interface Props {
  /** Empty string = the system's default microphone */
  value: string;
  disabled?: boolean;
  onChange: (deviceId: string) => void;
}

export default function MicrophoneSelect({ value, disabled, onChange }: Props) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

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

  return (
    <select
      className="modal-input"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Default microphone</option>
      {value && !devices.some((d) => d.deviceId === value) && (
        <option value={value}>Chosen microphone (not connected)</option>
      )}
      {devices.map((d, i) => (
        <option key={d.deviceId} value={d.deviceId}>
          {d.label || `Microphone ${i + 1}`}
        </option>
      ))}
    </select>
  );
}
