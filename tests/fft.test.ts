import { describe, expect, it } from "vitest";
import { SpectrumAnalyzer, assertPowerOfTwo, SILENCE_DB } from "../src/audio/fft";
import { WINDOW_KINDS, windowValues } from "../src/audio/windows";
import { sine } from "./signals";


function peakBin(spectrum: Float32Array): number {
  let best = 0;
  for (let i = 1; i < spectrum.length; i++) if (spectrum[i]! > spectrum[best]!) best = i;
  return best;
}

/** Bins around the peak that are within 6 dB of it: the visible width of a pure tone. */
function peakWidth(spectrum: Float32Array): number {
  const peak = spectrum[peakBin(spectrum)]!;
  return spectrum.filter((db) => db > peak - 6).length;
}

describe("SpectrumAnalyzer", () => {
  const sampleRate = 48_000;
  const size = 2048;
  const binWidth = sampleRate / size;

  it("puts a sine wave's peak in its frequency bin, for every window shape", () => {
    for (const kind of WINDOW_KINDS) {
      const analyzer = new SpectrumAnalyzer(size, kind);
      for (const frequency of [440, 1000, 5000, 15_000, 19_500]) {
        const bin = peakBin(analyzer.spectrumDb(sine(frequency, sampleRate, size), 0));
        expect(Math.abs(bin * binWidth - frequency)).toBeLessThanOrEqual(binWidth);
      }
    }
  });

  it("reads a full-scale sine near 0 dB and a half-scale one near -6 dB, for every window shape", () => {
    const frequency = 64 * binWidth; // exactly on a bin
    for (const kind of WINDOW_KINDS) {
      const analyzer = new SpectrumAnalyzer(size, kind);
      expect(analyzer.spectrumDb(sine(frequency, sampleRate, size), 0)[64]!).toBeCloseTo(0, 0);
      expect(analyzer.spectrumDb(sine(frequency, sampleRate, size, 0.5), 0)[64]!).toBeCloseTo(-6.02, 0);
    }
  });

  it("draws a tone thinner with a bigger window", () => {
    const frequency = 3000.5;
    const small = peakWidth(new SpectrumAnalyzer(256, "hann").spectrumDb(sine(frequency, sampleRate, 256), 0)) * (sampleRate / 256);
    const big = peakWidth(new SpectrumAnalyzer(8192, "hann").spectrumDb(sine(frequency, sampleRate, 8192), 0)) * (sampleRate / 8192);
    expect(big).toBeLessThan(small / 10);
  });

  it("leaks less energy far from the tone with Blackman-Harris than with Rectangular", () => {
    const frequency = 64.5 * binWidth; // between bins: worst case for leakage
    const farBin = 400;
    const rectangular = new SpectrumAnalyzer(size, "rectangular").spectrumDb(sine(frequency, sampleRate, size), 0)[farBin]!;
    const blackmanHarris = new SpectrumAnalyzer(size, "blackman-harris").spectrumDb(sine(frequency, sampleRate, size), 0)[farBin]!;
    expect(blackmanHarris).toBeLessThan(rectangular - 40);
  });

  it("returns the silence floor for zeros", () => {
    const spectrum = new SpectrumAnalyzer(256, "hann").spectrumDb(new Float32Array(256), 0);
    expect(spectrum.every((db) => db === SILENCE_DB)).toBe(true);
  });

  it("refuses windows outside the samples", () => {
    expect(() => new SpectrumAnalyzer(256, "hann").spectrumDb(new Float32Array(300), 100)).toThrow(/outside/);
  });

  it("rejects sizes that are not powers of two", () => {
    expect(() => assertPowerOfTwo(1000)).toThrow();
    expect(() => assertPowerOfTwo(1)).toThrow();
    expect(() => assertPowerOfTwo(1024)).not.toThrow();
  });
});

describe("window shapes", () => {
  it("are symmetric, peak in the middle, and Hann starts at zero", () => {
    for (const kind of WINDOW_KINDS) {
      const values = windowValues(kind, 9);
      expect(values[2]).toBeCloseTo(values[6]!);
      expect(values[4]).toBeCloseTo(1, 1);
    }
    expect(windowValues("hann", 9)[0]).toBeCloseTo(0);
    expect(windowValues("rectangular", 9)[0]).toBe(1);
  });
});
