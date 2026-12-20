import { frequencyAt, fullView, panBy, zoomAround, type FrequencyView } from "../render/zoom";
import { panTime, timeAt, zoomTimeAround, type TimeWindow } from "../render/timeView";

/** Two taps closer together than this (in time and space) reset the view. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 24;
/** Movement below this many pixels still counts as a tap. */
const TAP_SLOP_PX = 8;
/** Smallest finger distance used for pinch maths, so close fingers do not jump the zoom. */
const MIN_PINCH_PX = 24;
const WHEEL_ZOOM_PER_PIXEL = 0.0015;

export interface FrequencyTarget {
  current(): { view: FrequencyView; limitHz: number };
  change(view: FrequencyView): void;
}

export interface TimeTarget {
  /** The visible stretch of a saved recording, or null while live or empty (no time scrolling). */
  current(): { window: TimeWindow; durationSec: number } | null;
  change(window: TimeWindow): void;
  /** Back to the starting time scale. */
  reset(): void;
}

/** Drawing a selection box with one finger instead of scrolling. */
export interface SelectTarget {
  active(): boolean;
  begin(x: number, y: number): void;
  update(x: number, y: number): void;
  finish(): void;
}

type PinchAxis = "frequency" | "time";

/**
 * Touch and mouse control of the spectrogram view.
 * - One finger / mouse drag: up-down moves through frequencies, sideways scrolls the recording;
 *   in select mode it draws a selection box instead.
 * - Two-finger pinch: held up-down zooms frequency, held sideways zooms time.
 * - Mouse wheel: zooms frequency; sideways wheel or Shift+wheel scrolls time;
 *   Ctrl+wheel (also a trackpad pinch) zooms time.
 * - Tap: `onTap` with the position (0..1 from the left, 0..1 from the bottom), e.g. to measure.
 * - Double-tap: full frequency range and the starting time scale.
 * Elements marked data-gesture-ignore (such as the measuring card) keep their own taps.
 */
export function attachViewGestures(
  element: HTMLElement,
  frequency: FrequencyTarget,
  time: TimeTarget,
  onTap: (x: number, y: number) => void,
  select: SelectTarget,
): void {
  const pointers = new Map<number, { x: number; y: number }>();
  let moved = 0;
  let pinchAxis: PinchAxis | null = null;
  let lastTap: { time: number; x: number; y: number } | null = null;
  let selecting = false;

  const rect = () => element.getBoundingClientRect();
  const verticalPosition = (clientY: number) => 1 - (clientY - rect().top) / rect().height;
  const horizontalPosition = (clientX: number) => (clientX - rect().left) / rect().width;

  element.addEventListener("pointerdown", (event) => {
    if (event.target instanceof Element && event.target.closest("[data-gesture-ignore]") !== null) return;
    element.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      moved = 0;
      selecting = select.active();
      if (selecting) select.begin(horizontalPosition(event.clientX), verticalPosition(event.clientY));
    }
    if (pointers.size === 2) {
      pinchAxis = null;
      if (selecting) select.finish();
      selecting = false;
    }
  });

  const drag = (dx: number, dy: number) => {
    const { view, limitHz } = frequency.current();
    // Dragging down pulls higher frequencies into view, like moving a page.
    if (dy !== 0) frequency.change(panBy(view, (dy / rect().height) * (view.maxHz - view.minHz), limitHz));
    const saved = time.current();
    // Dragging right brings earlier audio into view.
    if (saved !== null && dx !== 0) {
      time.change(panTime(saved.window, (-dx / rect().width) * saved.window.spanSec, saved.durationSec, rect().width));
    }
  };

  const pinch = (previous: { x: number; y: number }, next: { x: number; y: number }, other: { x: number; y: number }) => {
    if (pinchAxis === null) {
      const saved = time.current();
      pinchAxis = saved !== null && Math.abs(next.x - other.x) > Math.abs(next.y - other.y) ? "time" : "frequency";
    }
    if (pinchAxis === "frequency") {
      const { view, limitHz } = frequency.current();
      const before = Math.max(Math.abs(previous.y - other.y), MIN_PINCH_PX);
      const after = Math.max(Math.abs(next.y - other.y), MIN_PINCH_PX);
      const anchor = frequencyAt(view, verticalPosition((next.y + other.y) / 2));
      frequency.change(zoomAround(view, anchor, after / before, limitHz));
      return;
    }
    const saved = time.current();
    if (saved === null) return; // recording started mid-pinch: nothing to zoom in time
    const before = Math.max(Math.abs(previous.x - other.x), MIN_PINCH_PX);
    const after = Math.max(Math.abs(next.x - other.x), MIN_PINCH_PX);
    const anchor = timeAt(saved.window, horizontalPosition((next.x + other.x) / 2));
    time.change(zoomTimeAround(saved.window, anchor, after / before, saved.durationSec, rect().width));
  };

  element.addEventListener("pointermove", (event) => {
    const previous = pointers.get(event.pointerId);
    if (previous === undefined) return; // hover with no button pressed
    const next = { x: event.clientX, y: event.clientY };
    if (pointers.size === 1) {
      moved += Math.abs(next.x - previous.x) + Math.abs(next.y - previous.y);
      if (selecting) select.update(horizontalPosition(next.x), verticalPosition(next.y));
      else drag(next.x - previous.x, next.y - previous.y);
    } else if (pointers.size === 2) {
      moved += TAP_SLOP_PX;
      const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)![1];
      pinch(previous, next, other);
    }
    pointers.set(event.pointerId, next);
  });

  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId) || pointers.size > 0) return;
    if (selecting) {
      selecting = false;
      select.finish();
    }
    if (moved > TAP_SLOP_PX) {
      lastTap = null;
      return;
    }
    const isDoubleTap =
      lastTap !== null &&
      event.timeStamp - lastTap.time < DOUBLE_TAP_MS &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < DOUBLE_TAP_PX;
    if (isDoubleTap) {
      frequency.change(fullView(frequency.current().limitHz));
      time.reset();
      lastTap = null;
    } else {
      lastTap = { time: event.timeStamp, x: event.clientX, y: event.clientY };
      onTap(horizontalPosition(event.clientX), verticalPosition(event.clientY));
    }
  };
  element.addEventListener("pointerup", release);
  element.addEventListener("pointercancel", (event) => {
    pointers.delete(event.pointerId);
    if (selecting && pointers.size === 0) {
      selecting = false;
      select.finish();
    }
  });

  element.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const saved = time.current();
      if ((event.ctrlKey || event.metaKey) && saved !== null) {
        const anchor = timeAt(saved.window, horizontalPosition(event.clientX));
        const factor = Math.exp(-event.deltaY * WHEEL_ZOOM_PER_PIXEL * 2);
        time.change(zoomTimeAround(saved.window, anchor, factor, saved.durationSec, rect().width));
        return;
      }
      const sideways = event.shiftKey ? event.deltaY : event.deltaX;
      if (sideways !== 0) {
        drag(-sideways, 0);
        return;
      }
      const { view, limitHz } = frequency.current();
      const anchor = frequencyAt(view, verticalPosition(event.clientY));
      frequency.change(zoomAround(view, anchor, Math.exp(-event.deltaY * WHEEL_ZOOM_PER_PIXEL), limitHz));
    },
    { passive: false },
  );
}
