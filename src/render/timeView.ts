/**
 * The visible stretch of a saved recording. All values in seconds. Saved recordings
 * open at the live view's time scale, so nothing is squeezed to fit the screen;
 * the user scrolls and zooms from there.
 */
export interface TimeWindow {
  startSec: number;
  spanSec: number;
}

/** Same scroll density as the live view: one screen pixel per column at this rate. */
export const COLUMNS_PER_SECOND = 50;
/** Narrowest stretch allowed when zooming in. */
export const MIN_SPAN_SEC = 0.05;

/** Seconds that fit across `widthPx` at the live view's time scale. */
export function naturalSpan(widthPx: number): number {
  if (!(widthPx > 0)) throw new Error(`Invalid view width ${widthPx}`);
  return widthPx / COLUMNS_PER_SECOND;
}

/** Widest stretch allowed: the whole recording, or one natural screen if the recording is shorter. */
function maxSpan(durationSec: number, widthPx: number): number {
  return Math.max(durationSec, naturalSpan(widthPx));
}

export function clampTime(window: TimeWindow, durationSec: number, widthPx: number): TimeWindow {
  if (!(durationSec > 0)) throw new Error(`Invalid duration ${durationSec}`);
  const spanSec = Math.min(Math.max(window.spanSec, MIN_SPAN_SEC), maxSpan(durationSec, widthPx));
  const startSec = Math.min(Math.max(window.startSec, 0), Math.max(durationSec - spanSec, 0));
  return { startSec, spanSec };
}

export function initialTime(durationSec: number, widthPx: number): TimeWindow {
  return clampTime({ startSec: 0, spanSec: naturalSpan(widthPx) }, durationSec, widthPx);
}

/** Moves by `deltaSec` (positive = later in the recording). */
export function panTime(window: TimeWindow, deltaSec: number, durationSec: number, widthPx: number): TimeWindow {
  return clampTime({ startSec: window.startSec + deltaSec, spanSec: window.spanSec }, durationSec, widthPx);
}

/** Zooms by `factor` (2 = twice as close) keeping `anchorSec` at the same place on screen. */
export function zoomTimeAround(
  window: TimeWindow,
  anchorSec: number,
  factor: number,
  durationSec: number,
  widthPx: number,
): TimeWindow {
  if (!(factor > 0)) throw new Error(`Zoom factor must be positive, got ${factor}`);
  const spanSec = window.spanSec / factor;
  const startSec = anchorSec - (anchorSec - window.startSec) / factor;
  return clampTime({ startSec, spanSec }, durationSec, widthPx);
}

/** Time at a horizontal position in the view: 0 = left edge, 1 = right edge. */
export function timeAt(window: TimeWindow, position: number): number {
  return window.startSec + position * window.spanSec;
}

/** Keeps a playing position on screen: once it nears the right edge, the view jumps ahead. */
export function followPlayhead(window: TimeWindow, playSec: number, durationSec: number, widthPx: number): TimeWindow {
  if (playSec >= window.startSec && playSec <= window.startSec + 0.85 * window.spanSec) return window;
  return clampTime({ startSec: playSec - 0.15 * window.spanSec, spanSec: window.spanSec }, durationSec, widthPx);
}

const TIME_TICK_STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];

/** About `targetCount` round times to label inside the window. */
export function timeTicks(window: TimeWindow, targetCount = 6): number[] {
  const step = TIME_TICK_STEPS.find((s) => window.spanSec / s <= targetCount);
  if (step === undefined) throw new Error(`No tick step fits ${window.spanSec} s`);
  const ticks: number[] = [];
  const end = window.startSec + window.spanSec;
  // Round to avoid 0.30000000000000004-style labels.
  for (let t = Math.ceil(window.startSec / step) * step; t <= end + 1e-9; t += step) ticks.push(Math.round(t * 1000) / 1000);
  return ticks;
}

export function formatSeconds(seconds: number): string {
  if (seconds >= 60) return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  return `${Number(seconds.toFixed(seconds < 1 ? 2 : 1))}s`;
}
