/** Keeps the newest stretch of live audio (a fixed number of samples) for naming what is heard now. */
export class RecentSamples {
  private readonly buffer: Float32Array;
  private written = 0;

  constructor(length: number) {
    if (!Number.isInteger(length) || length < 1) throw new Error(`Length must be a positive whole number, got ${length}`);
    this.buffer = new Float32Array(length);
  }

  push(samples: Float32Array): void {
    for (const sample of samples) {
      this.buffer[this.written % this.buffer.length] = sample;
      this.written++;
    }
  }

  /** True once a full stretch has arrived. */
  get full(): boolean {
    return this.written >= this.buffer.length;
  }

  /** The stretch, oldest sample first. */
  latest(): Float32Array {
    if (!this.full) throw new Error("Not enough audio yet");
    const split = this.written % this.buffer.length;
    const ordered = new Float32Array(this.buffer.length);
    ordered.set(this.buffer.subarray(split), 0);
    ordered.set(this.buffer.subarray(0, split), this.buffer.length - split);
    return ordered;
  }
}
