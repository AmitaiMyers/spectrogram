/**
 * Real-input FFT that turns one window of audio samples into a magnitude
 * spectrum in dBFS. A full-scale sine wave reads 0 dB at its bin.
 * Used for both the live view and saved recordings, so every consumer
 * (renderer today, sound detection later) sees the same kind of frame.
 */

export const SILENCE_DB = -200;

export function assertPowerOfTwo(size: number): void {
  if (!Number.isInteger(size) || size < 2 || (size & (size - 1)) !== 0) {
    throw new Error(`FFT size must be a power of two >= 2, got ${size}`);
  }
}

export function hannWindow(size: number): Float32Array {
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
  }
  return window;
}

function bitReversalTable(size: number): Uint32Array {
  const bits = Math.log2(size);
  const table = new Uint32Array(size);
  for (let i = 0; i < size; i++) {
    let reversed = 0;
    for (let b = 0; b < bits; b++) {
      reversed = (reversed << 1) | ((i >> b) & 1);
    }
    table[i] = reversed;
  }
  return table;
}

export class SpectrumAnalyzer {
  readonly size: number;
  readonly binCount: number;
  private readonly window: Float32Array;
  private readonly windowSum: number;
  private readonly reversal: Uint32Array;
  private readonly cosTable: Float64Array;
  private readonly sinTable: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly spectrum: Float32Array;

  constructor(size: number) {
    assertPowerOfTwo(size);
    this.size = size;
    this.binCount = size / 2;
    this.window = hannWindow(size);
    this.windowSum = this.window.reduce((sum, w) => sum + w, 0);
    this.reversal = bitReversalTable(size);
    this.cosTable = new Float64Array(size / 2);
    this.sinTable = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cosTable[i] = Math.cos((2 * Math.PI * i) / size);
      this.sinTable[i] = -Math.sin((2 * Math.PI * i) / size);
    }
    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
    this.spectrum = new Float32Array(this.binCount);
  }

  /**
   * Spectrum (dBFS per bin) of `samples[offset .. offset + size)`.
   * Returns an internal buffer that the next call overwrites: copy it to keep it.
   */
  spectrumDb(samples: Float32Array, offset: number): Float32Array {
    if (offset < 0 || offset + this.size > samples.length) {
      throw new Error(`Window [${offset}, ${offset + this.size}) is outside ${samples.length} samples`);
    }
    const { size, re, im, reversal, window } = this;
    for (let i = 0; i < size; i++) {
      re[reversal[i]!] = samples[offset + i]! * window[i]!;
      im[i] = 0;
    }
    this.transform();
    const amplitudeScale = 2 / this.windowSum;
    for (let bin = 0; bin < this.binCount; bin++) {
      const amplitude = Math.hypot(re[bin]!, im[bin]!) * amplitudeScale;
      this.spectrum[bin] = amplitude > 0 ? Math.max(20 * Math.log10(amplitude), SILENCE_DB) : SILENCE_DB;
    }
    return this.spectrum;
  }

  private transform(): void {
    const { size, re, im, cosTable, sinTable } = this;
    for (let half = 1; half < size; half *= 2) {
      const tableStep = size / (half * 2);
      for (let start = 0; start < size; start += half * 2) {
        for (let k = 0; k < half; k++) {
          const cos = cosTable[k * tableStep]!;
          const sin = sinTable[k * tableStep]!;
          const a = start + k;
          const b = a + half;
          const tre = re[b]! * cos - im[b]! * sin;
          const tim = re[b]! * sin + im[b]! * cos;
          re[b] = re[a]! - tre;
          im[b] = im[a]! - tim;
          re[a] = re[a]! + tre;
          im[a] = im[a]! + tim;
        }
      }
    }
  }
}
