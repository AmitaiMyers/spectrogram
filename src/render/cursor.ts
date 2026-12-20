import type { FrequencyView } from "./zoom";

/** Frequency bin whose centre is nearest to `frequency`. */
export function binForFrequency(frequency: number, nyquist: number, bins: number): number {
  if (!(nyquist > 0) || bins <= 0) throw new Error("Invalid analysis for bin lookup");
  return Math.min(Math.max(Math.round((frequency / nyquist) * bins), 0), bins - 1);
}

/** Whole-number multiples (2×, 3×, …) of `frequency` that are inside the view. */
export function harmonicsInView(frequency: number, view: FrequencyView, maxCount = 6): { multiple: number; frequency: number }[] {
  const harmonics: { multiple: number; frequency: number }[] = [];
  for (let multiple = 2; multiple <= maxCount + 1; multiple++) {
    const harmonic = frequency * multiple;
    if (harmonic > view.maxHz) break;
    if (harmonic >= view.minHz) harmonics.push({ multiple, frequency: harmonic });
  }
  return harmonics;
}

/** Height (0 = bottom, 1 = top) of a frequency in the view. */
export function positionOfFrequency(frequency: number, view: FrequencyView): number {
  return (frequency - view.minHz) / (view.maxHz - view.minHz);
}
