/** Recording levels in dBFS (0 dBFS = the loudest the microphone path can capture). */

export const METER_FLOOR_DB = -60;
/** A sample at or above this magnitude is treated as clipped. */
export const CLIP_THRESHOLD = 0.999;
const PEAK_HOLD_MS = 1500;
const CLIP_SHOW_MS = 2000;
/** How quickly the RMS reading follows changes (0..1 per block). */
const RMS_SMOOTHING = 0.3;

export function toDb(amplitude: number): number {
  return amplitude > 0 ? Math.max(20 * Math.log10(amplitude), METER_FLOOR_DB) : METER_FLOOR_DB;
}

export interface MeterReading {
  peakDb: number;
  rmsDb: number;
  /** Highest recent peak, held briefly so short spikes are readable. */
  holdDb: number;
  clipping: boolean;
  clipCount: number;
}

export class LevelMeter {
  private peak = 0;
  private meanSquare = 0;
  private hold = 0;
  private holdUntil = 0;
  private lastClip = -Infinity;
  private clips = 0;

  push(samples: Float32Array, nowMs: number): void {
    let peak = 0;
    let sumSquares = 0;
    let clipped = false;
    for (const sample of samples) {
      const magnitude = Math.abs(sample);
      if (magnitude > peak) peak = magnitude;
      if (magnitude >= CLIP_THRESHOLD) clipped = true;
      sumSquares += sample * sample;
    }
    this.peak = peak;
    this.meanSquare += RMS_SMOOTHING * (sumSquares / Math.max(samples.length, 1) - this.meanSquare);
    if (peak >= this.hold || nowMs > this.holdUntil) {
      this.hold = peak;
      this.holdUntil = nowMs + PEAK_HOLD_MS;
    }
    if (clipped) {
      this.clips++;
      this.lastClip = nowMs;
    }
  }

  reading(nowMs: number): MeterReading {
    return {
      peakDb: toDb(this.peak),
      rmsDb: toDb(Math.sqrt(this.meanSquare)),
      holdDb: toDb(this.hold),
      clipping: nowMs - this.lastClip < CLIP_SHOW_MS,
      clipCount: this.clips,
    };
  }
}

/** The loudest frequency in a spectrum, ignoring rumble below `minHz`. */
export function dominantFrequency(spectrumDb: Float32Array, hzPerBin: number, minHz: number): { frequencyHz: number; db: number } {
  const firstBin = Math.max(1, Math.ceil(minHz / hzPerBin));
  if (firstBin >= spectrumDb.length) throw new Error("Spectrum has no bins above the minimum frequency");
  let best = firstBin;
  for (let bin = firstBin + 1; bin < spectrumDb.length; bin++) if (spectrumDb[bin]! > spectrumDb[best]!) best = bin;
  return { frequencyHz: best * hzPerBin, db: spectrumDb[best]! };
}
