/** Spectrum traces (level against frequency) and how two of them differ. */

export interface TracePoint {
  frequencyHz: number;
  db: number;
}

/** A spectrum pinned for later comparison. */
export interface Reference {
  id: string;
  name: string;
  createdAt: number;
  points: TracePoint[];
}

/** Stored references keep at most this many points (enough for a phone-width chart). */
export const MAX_REFERENCE_POINTS = 512;

function powerOf(db: number): number {
  return Math.pow(10, db / 10);
}

/** Merges neighbouring points (averaging power) until at most `maxPoints` remain. */
export function downsampleTrace(points: TracePoint[], maxPoints: number): TracePoint[] {
  if (maxPoints < 1) throw new Error(`maxPoints must be at least 1, got ${maxPoints}`);
  if (points.length <= maxPoints) return points;
  const groupSize = Math.ceil(points.length / maxPoints);
  const result: TracePoint[] = [];
  for (let start = 0; start < points.length; start += groupSize) {
    const group = points.slice(start, start + groupSize);
    const power = group.reduce((sum, p) => sum + powerOf(p.db), 0) / group.length;
    const frequencyHz = group.reduce((sum, p) => sum + p.frequencyHz, 0) / group.length;
    result.push({ frequencyHz, db: 10 * Math.log10(power) });
  }
  return result;
}

/** Level of a trace at `frequencyHz`, interpolated between its points; null outside the trace. */
export function levelAt(trace: TracePoint[], frequencyHz: number): number | null {
  if (trace.length === 0) return null;
  if (frequencyHz < trace[0]!.frequencyHz || frequencyHz > trace[trace.length - 1]!.frequencyHz) return null;
  const high = trace.findIndex((point) => point.frequencyHz >= frequencyHz);
  if (high === 0) return trace[0]!.db;
  const a = trace[high - 1]!;
  const b = trace[high]!;
  const mix = (frequencyHz - a.frequencyHz) / (b.frequencyHz - a.frequencyHz);
  return a.db + mix * (b.db - a.db);
}

export interface TraceDifference {
  /** Average of (current − reference) over the compared range, in dB. */
  meanDb: number;
  /** Where the two differ most, and by how much (positive = current is louder). */
  largest: { frequencyHz: number; db: number };
}

/** Compares `current` with `reference` where both have data inside the range; null if they never overlap. */
export function compareTraces(current: TracePoint[], reference: TracePoint[], range: { minHz: number; maxHz: number }): TraceDifference | null {
  const differences: { frequencyHz: number; db: number }[] = [];
  for (const point of current) {
    if (point.frequencyHz < range.minHz || point.frequencyHz > range.maxHz) continue;
    const other = levelAt(reference, point.frequencyHz);
    if (other !== null) differences.push({ frequencyHz: point.frequencyHz, db: point.db - other });
  }
  if (differences.length === 0) return null;
  const largest = differences.reduce((best, d) => (Math.abs(d.db) > Math.abs(best.db) ? d : best));
  return { meanDb: differences.reduce((sum, d) => sum + d.db, 0) / differences.length, largest };
}

/** Running average of live spectra in power, so the live trace is steady enough to compare. */
export class SpectrumAverager {
  private power: Float64Array | null = null;

  constructor(private readonly smoothing: number) {
    if (!(smoothing > 0 && smoothing <= 1)) throw new Error(`Smoothing must be in (0, 1], got ${smoothing}`);
  }

  push(spectrumDb: Float32Array): void {
    if (this.power === null || this.power.length !== spectrumDb.length) this.power = new Float64Array(spectrumDb.length).map((_, i) => powerOf(spectrumDb[i]!));
    for (let i = 0; i < spectrumDb.length; i++) this.power[i] = this.power[i]! + this.smoothing * (powerOf(spectrumDb[i]!) - this.power[i]!);
  }

  /** Current average as a trace, or null before the first spectrum. */
  trace(hzPerBin: number): TracePoint[] | null {
    if (this.power === null) return null;
    return [...this.power].map((power, bin) => ({ frequencyHz: bin * hzPerBin, db: 10 * Math.log10(Math.max(power, 1e-20)) }));
  }
}
