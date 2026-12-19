/**
 * Lowers the sample rate by a whole-number factor: a low-pass filter removes
 * everything above the new Nyquist frequency, then every `factor`-th sample is kept.
 * A lower rate means a lower top frequency but finer Hz-per-bin for the same window size.
 * Streaming: feed consecutive chunks and the output equals processing it all at once.
 */

const TAPS_PER_FACTOR = 24;
/** Fraction of the new Nyquist frequency that passes; the rest is the filter's transition band. */
const PASSBAND = 0.9;

export function lowPassTaps(factor: number): Float32Array {
  const length = TAPS_PER_FACTOR * factor + 1;
  const cutoff = (0.5 / factor) * PASSBAND; // cycles per input sample
  const middle = (length - 1) / 2;
  const taps = new Float32Array(length);
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const n = i - middle;
    const sinc = n === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * n) / (Math.PI * n);
    const x = (2 * Math.PI * i) / (length - 1);
    const blackman = 0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x);
    taps[i] = sinc * blackman;
    sum += taps[i]!;
  }
  for (let i = 0; i < length; i++) taps[i] = taps[i]! / sum;
  return taps;
}

export class Decimator {
  private readonly taps: Float32Array;
  private history: Float32Array;
  /** Index, in (history + next input), of the newest sample the next output uses. */
  private nextIndex: number;

  constructor(readonly factor: number) {
    if (!Number.isInteger(factor) || factor < 1) throw new Error(`Decimation factor must be a whole number >= 1, got ${factor}`);
    this.taps = factor === 1 ? Float32Array.of(1) : lowPassTaps(factor);
    this.history = new Float32Array(this.taps.length - 1);
    this.nextIndex = this.history.length;
  }

  process(input: Float32Array): Float32Array {
    if (this.factor === 1) return input.slice();
    const taps = this.taps;
    const samples = new Float32Array(this.history.length + input.length);
    samples.set(this.history);
    samples.set(input, this.history.length);

    const outputCount = Math.max(0, Math.ceil((samples.length - this.nextIndex) / this.factor));
    const output = new Float32Array(outputCount);
    let index = this.nextIndex;
    for (let k = 0; k < outputCount; k++, index += this.factor) {
      let sum = 0;
      for (let j = 0; j < taps.length; j++) sum += taps[j]! * samples[index - j]!;
      output[k] = sum;
    }
    const keepFrom = samples.length - this.history.length;
    this.history = samples.slice(keepFrom);
    this.nextIndex = index - keepFrom;
    return output;
  }
}
