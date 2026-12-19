/** Turns dB spectra into the 0..255 levels the GPU texture stores. */

export const DISPLAY_MIN_DB = -110;
export const DISPLAY_MAX_DB = -10;

export function quantizeDb(db: Float32Array, out: Uint8Array): Uint8Array {
  if (db.length !== out.length) {
    throw new Error(`Spectrum has ${db.length} bins but output has ${out.length}`);
  }
  const range = DISPLAY_MAX_DB - DISPLAY_MIN_DB;
  for (let i = 0; i < db.length; i++) {
    const normalized = (db[i]! - DISPLAY_MIN_DB) / range;
    out[i] = Math.round(Math.min(Math.max(normalized, 0), 1) * 255);
  }
  return out;
}

/** A whole spectrogram: `columns` time slices of `bins` levels, column after column. */
export interface SpectrogramImage {
  columns: number;
  bins: number;
  levels: Uint8Array;
}

/**
 * Packs `frameCount` spectra into at most `maxColumns` columns. When there are
 * more frames than columns, each column keeps the loudest value of the frames
 * it covers, so short sounds never disappear from long recordings.
 */
export function buildSpectrogramImage(
  frames: Iterable<Float32Array>,
  frameCount: number,
  bins: number,
  maxColumns: number,
): SpectrogramImage {
  if (frameCount <= 0) throw new Error("Recording is too short to analyze");
  if (maxColumns <= 0) throw new Error(`maxColumns must be positive, got ${maxColumns}`);
  const columns = Math.min(frameCount, maxColumns);
  const levels = new Uint8Array(columns * bins);
  const frameLevels = new Uint8Array(bins);
  let frameIndex = 0;
  for (const frame of frames) {
    if (frameIndex >= frameCount) throw new Error(`Got more than the ${frameCount} expected frames`);
    quantizeDb(frame, frameLevels);
    const column = Math.floor((frameIndex * columns) / frameCount);
    const base = column * bins;
    for (let bin = 0; bin < bins; bin++) {
      levels[base + bin] = Math.max(levels[base + bin]!, frameLevels[bin]!);
    }
    frameIndex++;
  }
  if (frameIndex !== frameCount) throw new Error(`Expected ${frameCount} frames, got ${frameIndex}`);
  return { columns, bins, levels };
}
