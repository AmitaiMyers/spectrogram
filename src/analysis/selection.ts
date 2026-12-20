import { levelToDb, type SpectrogramImage } from "../render/levels";

/** A box on the spectrogram: a stretch of time and a band of frequencies. */
export interface Selection {
  startSec: number;
  endSec: number;
  minHz: number;
  maxHz: number;
}

/** Smallest box kept after a drag, so a tap does not leave a sliver behind. */
export const MIN_SELECTION_SEC = 0.02;
export const MIN_SELECTION_HZ = 20;

/** Orders the corners of a dragged box and keeps it inside the recording. */
export function normalizeSelection(a: { sec: number; hz: number }, b: { sec: number; hz: number }, durationSec: number, limitHz: number): Selection {
  return {
    startSec: Math.max(0, Math.min(a.sec, b.sec)),
    endSec: Math.min(durationSec, Math.max(a.sec, b.sec)),
    minHz: Math.max(0, Math.min(a.hz, b.hz)),
    maxHz: Math.min(limitHz, Math.max(a.hz, b.hz)),
  };
}

export function isUsableSelection(selection: Selection): boolean {
  return selection.endSec - selection.startSec >= MIN_SELECTION_SEC && selection.maxHz - selection.minHz >= MIN_SELECTION_HZ;
}

export interface SelectionStats {
  /** Average level per frequency bin across the selected time, in dBFS, for bins inside the band. */
  spectrum: { frequencyHz: number; db: number }[];
  peakHz: number;
  peakDb: number;
  /** Width of the peak where it stays within 6 dB of its top. */
  peakWidthHz: number;
  /** Average level over the whole box. */
  meanDb: number;
}

function powerOf(db: number): number {
  return Math.pow(10, db / 10);
}

function dbOf(power: number): number {
  return 10 * Math.log10(power);
}

/** Statistics of the selected box, read from the analysed spectrogram. Averages are taken in power. */
export function selectionStats(image: SpectrogramImage, nyquist: number, selection: Selection): SelectionStats {
  const hzPerBin = nyquist / image.bins;
  const firstColumn = Math.max(0, Math.floor(selection.startSec / image.secondsPerColumn));
  const lastColumn = Math.min(image.columns - 1, Math.floor(selection.endSec / image.secondsPerColumn));
  const firstBin = Math.max(0, Math.ceil(selection.minHz / hzPerBin));
  const lastBin = Math.min(image.bins - 1, Math.floor(selection.maxHz / hzPerBin));
  if (lastColumn < firstColumn || lastBin < firstBin) throw new Error("Selection covers no analysed data");

  const columnCount = lastColumn - firstColumn + 1;
  const spectrum: SelectionStats["spectrum"] = [];
  let totalPower = 0;
  for (let bin = firstBin; bin <= lastBin; bin++) {
    let power = 0;
    for (let column = firstColumn; column <= lastColumn; column++) power += powerOf(levelToDb(image.levels[column * image.bins + bin]!));
    power /= columnCount;
    totalPower += power;
    spectrum.push({ frequencyHz: bin * hzPerBin, db: dbOf(power) });
  }

  let peakIndex = 0;
  spectrum.forEach((point, index) => {
    if (point.db > spectrum[peakIndex]!.db) peakIndex = index;
  });
  const peak = spectrum[peakIndex]!;
  let low = peakIndex;
  while (low > 0 && spectrum[low - 1]!.db >= peak.db - 6) low--;
  let high = peakIndex;
  while (high < spectrum.length - 1 && spectrum[high + 1]!.db >= peak.db - 6) high++;

  return {
    spectrum,
    peakHz: peak.frequencyHz,
    peakDb: peak.db,
    peakWidthHz: (high - low + 1) * hzPerBin,
    meanDb: dbOf(totalPower / spectrum.length),
  };
}
