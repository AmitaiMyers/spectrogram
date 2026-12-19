import { describe, expect, it } from "vitest";
import { SpectrumAnalyzer, assertPowerOfTwo, hannWindow, SILENCE_DB } from "../src/audio/fft";

function sine(frequency: number, sampleRate: number, length: number, amplitude = 1): Float32Array {
  return Float32Array.from({ length }, (_, i) => amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate));
}

function peakBin(spectrum: Float32Array): number {
  let best = 0;
  for (let i = 1; i < spectrum.length; i++) if (spectrum[i]! > spectrum[best]!) best = i;
  return best;
}

describe("SpectrumAnalyzer", () => {
  const sampleRate = 48_000;
  const size = 2048;
  const binWidth = sampleRate / size;

  it("puts a sine wave's peak in its frequency bin", () => {
    const analyzer = new SpectrumAnalyzer(size);
    for (const frequency of [440, 1000, 5000, 15_000, 19_500]) {
      const bin = peakBin(analyzer.spectrumDb(sine(frequency, sampleRate, size), 0));
      expect(Math.abs(bin * binWidth - frequency)).toBeLessThanOrEqual(binWidth);
    }
  });

  it("reads a full-scale sine near 0 dB and a half-scale one near -6 dB", () => {
    const analyzer = new SpectrumAnalyzer(size);
    const frequency = 64 * binWidth; // exactly on a bin
    const full = analyzer.spectrumDb(sine(frequency, sampleRate, size), 0);
    expect(full[64]!).toBeCloseTo(0, 0);
    const half = analyzer.spectrumDb(sine(frequency, sampleRate, size, 0.5), 0);
    expect(half[64]!).toBeCloseTo(-6.02, 0);
  });

  it("returns the silence floor for zeros", () => {
    const spectrum = new SpectrumAnalyzer(256).spectrumDb(new Float32Array(256), 0);
    expect(spectrum.every((db) => db === SILENCE_DB)).toBe(true);
  });

  it("refuses windows outside the samples", () => {
    expect(() => new SpectrumAnalyzer(256).spectrumDb(new Float32Array(300), 100)).toThrow(/outside/);
  });

  it("rejects sizes that are not powers of two", () => {
    expect(() => assertPowerOfTwo(1000)).toThrow();
    expect(() => assertPowerOfTwo(1)).toThrow();
    expect(() => assertPowerOfTwo(1024)).not.toThrow();
  });

  it("builds a symmetric Hann window that starts and ends at zero", () => {
    const window = hannWindow(9);
    expect(window[0]).toBeCloseTo(0);
    expect(window[8]).toBeCloseTo(0);
    expect(window[4]).toBeCloseTo(1);
    expect(window[2]).toBeCloseTo(window[6]!);
  });
});
