import { SpectrumAnalyzer } from "./fft";

/** Number of full analysis windows that fit in `sampleCount` samples. */
export function frameCount(sampleCount: number, windowSize: number, hop: number): number {
  if (hop <= 0) throw new Error(`hop must be positive, got ${hop}`);
  if (sampleCount < windowSize) return 0;
  return Math.floor((sampleCount - windowSize) / hop) + 1;
}

/**
 * Short-time Fourier transform of a whole recording, one dB spectrum per
 * frame. Yields the analyzer's reused buffer: copy a frame to keep it.
 */
export function* stftFrames(
  samples: Float32Array,
  analyzer: SpectrumAnalyzer,
  hop: number,
): Generator<Float32Array> {
  const count = frameCount(samples.length, analyzer.size, hop);
  for (let frame = 0; frame < count; frame++) {
    yield analyzer.spectrumDb(samples, frame * hop);
  }
}
