import { formatHz } from "../render/scale";

export function formatDuration(seconds: number): string {
  if (!(seconds >= 0)) throw new Error(`Invalid duration ${seconds}`);
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/** Recording timer for the status chip: 0:07, 1:23. */
export function formatClock(seconds: number): string {
  if (!(seconds >= 0)) throw new Error(`Invalid duration ${seconds}`);
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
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

export function formatMs(milliseconds: number): string {
  return `${milliseconds < 10 ? milliseconds.toFixed(1) : Math.round(milliseconds)} ms`;
}

/** One line on what the view shows: "48 kHz · 0 to 20 kHz · 23 Hz steps · 43 ms window". */
export function describeView(view: { analysisRate: number; maxFrequency: number; hzPerBin: number; windowMs: number }): string {
  return [
    formatHz(view.analysisRate),
    `0 to ${formatHz(view.maxFrequency)}`,
    `${formatHz(view.hzPerBin)} steps`,
    `${formatMs(view.windowMs)} window`,
  ].join(" · ");
}
