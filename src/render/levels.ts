/**
 * Spectra are stored on the GPU as bytes. The byte covers a fixed, wide loudness
 * range (about 0.6 dB per step); brightness and contrast are applied when drawing,
 * so changing them never needs re-analysis.
 */
export const STORED_MIN_DB = -160;
export const STORED_MAX_DB = 0;

export function quantizeDb(db: Float32Array, out: Uint8Array): Uint8Array {
  if (db.length !== out.length) {
    throw new Error(`Spectrum has ${db.length} bins but output has ${out.length}`);
  }
  const range = STORED_MAX_DB - STORED_MIN_DB;
  for (let i = 0; i < db.length; i++) {
    const normalized = (db[i]! - STORED_MIN_DB) / range;
    out[i] = Math.round(Math.min(Math.max(normalized, 0), 1) * 255);
  }
  return out;
}

/** Loudness a stored level stands for. */
export function levelToDb(level: number): number {
  return STORED_MIN_DB + (level / 255) * (STORED_MAX_DB - STORED_MIN_DB);
}

/** A whole spectrogram: `columns` time slices of `bins` levels, column after column. */
export interface SpectrogramImage {
  columns: number;
  bins: number;
  levels: Uint8Array;
  /** Recording time each column covers. */
  secondsPerColumn: number;
}

/**
 * Merges frames that land in the same screen column, keeping the loudest value per
 * frequency so short sounds never vanish. When frames are sparser than columns,
 * the last column is repeated to fill the gap. `emit` gets a reused buffer.
 */
export class MaxPooler {
  private readonly current: Uint8Array;
  private column: number | null = null;

  constructor(
    bins: number,
    private readonly emit: (levels: Uint8Array, column: number) => void,
  ) {
    this.current = new Uint8Array(bins);
  }

  add(frameLevels: Uint8Array, column: number): void {
    if (frameLevels.length !== this.current.length) throw new Error("Frame size does not match the pooler");
    if (this.column === null) {
      this.column = column;
      this.current.set(frameLevels);
      return;
    }
    if (column < this.column) throw new Error(`Column ${column} is before column ${this.column}`);
    if (column === this.column) {
      for (let i = 0; i < frameLevels.length; i++) this.current[i] = Math.max(this.current[i]!, frameLevels[i]!);
      return;
    }
    for (let gap = this.column; gap < column; gap++) this.emit(this.current, gap);
    this.column = column;
    this.current.set(frameLevels);
  }

  flush(): void {
    if (this.column === null) return;
    this.emit(this.current, this.column);
    this.column = null;
  }
}
