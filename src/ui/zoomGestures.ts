import { frequencyAt, fullView, panBy, zoomAround, type FrequencyView } from "../render/zoom";

/** Two taps closer together than this (in time and space) reset the zoom. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 24;
/** Movement below this many pixels still counts as a tap. */
const TAP_SLOP_PX = 8;
/** Smallest finger distance used for pinch maths, so close fingers do not jump the zoom. */
const MIN_PINCH_PX = 24;
const WHEEL_ZOOM_PER_PIXEL = 0.0015;

interface ZoomTarget {
  /** Current visible window and the highest frequency the analysis can show. */
  current(): { view: FrequencyView; limitHz: number };
  change(view: FrequencyView): void;
}

/**
 * Frequency zoom on the spectrogram: pinch with two fingers (or scroll the mouse wheel)
 * to zoom around the fingers, drag with one finger (or the mouse) to move up and down,
 * double-tap to see the full range.
 */
export function attachZoomGestures(element: HTMLElement, target: ZoomTarget): void {
  const pointers = new Map<number, { x: number; y: number }>();
  let moved = 0;
  let lastTap: { time: number; x: number; y: number } | null = null;

  const positionOf = (clientY: number) => {
    const rect = element.getBoundingClientRect();
    return 1 - (clientY - rect.top) / rect.height;
  };

  element.addEventListener("pointerdown", (event) => {
    element.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) moved = 0;
  });

  element.addEventListener("pointermove", (event) => {
    const previous = pointers.get(event.pointerId);
    if (previous === undefined) return; // hover with no button pressed
    const { view, limitHz } = target.current();
    const height = element.getBoundingClientRect().height;

    if (pointers.size === 1) {
      const dy = event.clientY - previous.y;
      moved += Math.abs(dy) + Math.abs(event.clientX - previous.x);
      // Dragging down pulls higher frequencies into view, like moving a page.
      target.change(panBy(view, (dy / height) * (view.maxHz - view.minHz), limitHz));
    } else if (pointers.size === 2) {
      const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)![1];
      const before = Math.max(Math.abs(previous.y - other.y), MIN_PINCH_PX);
      const after = Math.max(Math.abs(event.clientY - other.y), MIN_PINCH_PX);
      const anchor = frequencyAt(view, positionOf((event.clientY + other.y) / 2));
      moved += TAP_SLOP_PX;
      target.change(zoomAround(view, anchor, after / before, limitHz));
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });

  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId) || pointers.size > 0) return;
    if (moved > TAP_SLOP_PX) {
      lastTap = null;
      return;
    }
    const isDoubleTap =
      lastTap !== null &&
      event.timeStamp - lastTap.time < DOUBLE_TAP_MS &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < DOUBLE_TAP_PX;
    if (isDoubleTap) {
      target.change(fullView(target.current().limitHz));
      lastTap = null;
    } else {
      lastTap = { time: event.timeStamp, x: event.clientX, y: event.clientY };
    }
  };
  element.addEventListener("pointerup", release);
  element.addEventListener("pointercancel", (event) => {
    pointers.delete(event.pointerId);
  });

  element.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const { view, limitHz } = target.current();
      const anchor = frequencyAt(view, positionOf(event.clientY));
      target.change(zoomAround(view, anchor, Math.exp(-event.deltaY * WHEEL_ZOOM_PER_PIXEL), limitHz));
    },
    { passive: false },
  );
}
