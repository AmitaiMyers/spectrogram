import { Decimator } from "./decimate";
import { SpectrumAnalyzer } from "./fft";
import { hopSize, type AnalysisSettings } from "./settings";

/** Number of full analysis windows that fit in `sampleCount` samples. */
export function frameCount(sampleCount: number, windowSize: number, hop: number): number {
  if (hop <= 0) throw new Error(`hop must be positive, got ${hop}`);
  if (sampleCount < windowSize) return 0;
  return Math.floor((sampleCount - windowSize) / hop) + 1;
}

/** Samples a recording has after decimation by `factor`. */
export function decimatedLength(sampleCount: number, factor: number): number {
  return Math.ceil(sampleCount / factor);
}

/**
 * Short-time Fourier transform over a stream of audio chunks: decimate, cut into
 * overlapping windows, and emit one dB spectrum per window. Used for the live view
 * and for saved recordings, so both always look the same. `onFrame` gets a reused buffer.
 */
export class StreamingStft {
  readonly analysisRate: number;
  readonly hop: number;
  readonly binCount: number;
  private readonly decimator: Decimator;
  private readonly analyzer: SpectrumAnalyzer;
  private pending = new Float32Array(0);
  private framesEmitted = 0;

  constructor(
    analysis: AnalysisSettings,
    deviceRate: number,
    private readonly onFrame: (spectrumDb: Float32Array, frameIndex: number) => void,
  ) {
    this.decimator = new Decimator(analysis.decimation);
    this.analyzer = new SpectrumAnalyzer(analysis.fftSize, analysis.window);
    this.analysisRate = deviceRate / analysis.decimation;
    this.hop = hopSize(analysis);
    this.binCount = this.analyzer.binCount;
  }

  get frames(): number {
    return this.framesEmitted;
  }

  /** Seconds from the start of the stream to the start of frame `frameIndex`. */
  frameTime(frameIndex: number): number {
    return (frameIndex * this.hop) / this.analysisRate;
  }

  push(input: Float32Array): void {
    const decimated = this.decimator.process(input);
    const samples = new Float32Array(this.pending.length + decimated.length);
    samples.set(this.pending);
    samples.set(decimated, this.pending.length);
    let start = 0;
    for (; start + this.analyzer.size <= samples.length; start += this.hop) {
      this.onFrame(this.analyzer.spectrumDb(samples, start), this.framesEmitted++);
    }
    this.pending = samples.slice(start);
  }
}
