/**
 * The visible frequency window ("zoom"). All values in Hz. Pure functions, so the
 * gestures, quick-range buttons and tests share one set of rules.
 */
export interface FrequencyView {
  minHz: number;
  maxHz: number;
}

/** Narrowest window allowed, so zooming in never collapses the view. */
export const MIN_SPAN_HZ = 100;

export interface QuickRange {
  id: string;
  label: string;
  ariaLabel: string;
  /** Top of the range in Hz, or null for everything the analysis can show. */
  maxHz: number | null;
}

export const QUICK_RANGES: readonly QuickRange[] = [
  { id: "full", label: "Full", ariaLabel: "Show the full frequency range", maxHz: null },
  { id: "8k", label: "0–8k", ariaLabel: "Show 0 to 8 kHz", maxHz: 8000 },
  { id: "4k", label: "0–4k", ariaLabel: "Show 0 to 4 kHz", maxHz: 4000 },
  { id: "1k", label: "0–1k", ariaLabel: "Show 0 to 1 kHz", maxHz: 1000 },
];

export function fullView(limitHz: number): FrequencyView {
  return { minHz: 0, maxHz: limitHz };
}

/** Fits a stored or gesture-made view inside 0..limitHz, keeping at least MIN_SPAN_HZ. */
export function clampView(view: FrequencyView, limitHz: number): FrequencyView {
  if (!(limitHz > MIN_SPAN_HZ)) throw new Error(`Frequency limit ${limitHz} Hz is too small`);
  const span = Math.min(Math.max(view.maxHz - view.minHz, MIN_SPAN_HZ), limitHz);
  const minHz = Math.min(Math.max(view.minHz, 0), limitHz - span);
  return { minHz, maxHz: minHz + span };
}

export function quickRangeView(range: QuickRange, limitHz: number): FrequencyView {
  return clampView({ minHz: 0, maxHz: range.maxHz === null ? limitHz : range.maxHz }, limitHz);
}

/** The quick range the view matches, if any. */
export function matchingQuickRange(view: FrequencyView, limitHz: number): QuickRange["id"] | null {
  const match = QUICK_RANGES.find((range) => {
    const target = quickRangeView(range, limitHz);
    return Math.abs(target.minHz - view.minHz) < 1 && Math.abs(target.maxHz - view.maxHz) < 1;
  });
  return match === undefined ? null : match.id;
}

/** Frequency at a height in the view: 0 = bottom, 1 = top. */
export function frequencyAt(view: FrequencyView, position: number): number {
  return view.minHz + position * (view.maxHz - view.minHz);
}

/** Zooms by `factor` (2 = twice as close) keeping `anchorHz` at the same height on screen. */
export function zoomAround(view: FrequencyView, anchorHz: number, factor: number, limitHz: number): FrequencyView {
  if (!(factor > 0)) throw new Error(`Zoom factor must be positive, got ${factor}`);
  return clampView(
    { minHz: anchorHz - (anchorHz - view.minHz) / factor, maxHz: anchorHz + (view.maxHz - anchorHz) / factor },
    limitHz,
  );
}

/** Moves the window by `deltaHz` (positive = towards higher frequencies) without changing its span. */
export function panBy(view: FrequencyView, deltaHz: number, limitHz: number): FrequencyView {
  return clampView({ minHz: view.minHz + deltaHz, maxHz: view.maxHz + deltaHz }, limitHz);
}
