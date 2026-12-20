import { formatHz } from "../render/scale";
import type { FrequencyView } from "../render/zoom";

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

export function formatRange(view: FrequencyView): string {
  const low = view.minHz < 0.5 ? "0" : formatHz(view.minHz);
  return `${low} to ${formatHz(view.maxHz)}`;
}

/** One line on what the view shows: "48 kHz · 0 to 20 kHz · 23 Hz steps · 43 ms window". */
export function describeView(info: { analysisRate: number; view: FrequencyView; hzPerBin: number; windowMs: number }): string {
  return [
    formatHz(info.analysisRate),
    formatRange(info.view),
    `${formatHz(info.hzPerBin)} steps`,
    `${formatMs(info.windowMs)} window`,
  ].join(" · ");
}

/** Below this many frequency steps on screen, zooming further only shows bigger blocks. */
const MIN_STEPS_ON_SCREEN = 48;

/** A tip when the zoom is finer than the analysis can resolve, otherwise null. */
export function zoomDetailHint(view: FrequencyView, hzPerBin: number): string | null {
  if ((view.maxHz - view.minHz) / hzPerBin >= MIN_STEPS_ON_SCREEN) return null;
  return `Zoomed past this window's detail (${formatHz(hzPerBin)} steps). For finer lines, pick Sharp pitch or a lower sample rate in Settings.`;
}
