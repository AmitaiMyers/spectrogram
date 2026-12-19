import type { ScaleMode } from "../render/scale";

export function formatDuration(seconds: number): string {
  if (!(seconds >= 0)) throw new Error(`Invalid duration ${seconds}`);
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function formatRecordedAt(timestamp: number): string {
  return new Date(timestamp).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function parseScaleMode(stored: string | null): ScaleMode {
  if (stored === null) return "linear";
  if (stored === "linear" || stored === "log") return stored;
  throw new Error(`Unknown scale mode "${stored}"`);
}

/** One line telling the user what range they are looking at, and why when it is less than 20 kHz. */
export function describeAxis(sampleRate: number, maxFrequency: number, scaleMode: ScaleMode): string {
  const rate = `${(sampleRate / 1000).toFixed(1).replace(/\.0$/, "")} kHz sample rate`;
  const low = scaleMode === "log" ? "20 Hz" : "0 Hz";
  const high = `${(maxFrequency / 1000).toFixed(1).replace(/\.0$/, "")} kHz`;
  const capped = maxFrequency < 20_000 ? " (this device can't capture higher)" : "";
  return `${rate} · showing ${low} to ${high}${capped}`;
}
