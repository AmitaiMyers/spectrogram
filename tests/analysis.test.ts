import { describe, expect, it } from "vitest";
import { decimatedLength, frameCount, StreamingStft } from "../src/audio/stft";
import { Decimator } from "../src/audio/decimate";
import { analyzeSamples, canAnalyze, mixToMono } from "../src/audio/analyzeRecording";
import { DEFAULT_SETTINGS, hopSize, type AnalysisSettings } from "../src/audio/settings";
import { MaxPooler, quantizeDb, STORED_MAX_DB, STORED_MIN_DB } from "../src/render/levels";
import { sine } from "./signals";

const RATE = 48_000;

function rms(samples: Float32Array): number {
  return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
}

describe("frameCount", () => {
  it("counts the full windows that fit", () => {
    expect(frameCount(2048, 2048, 512)).toBe(1);
    expect(frameCount(2047, 2048, 512)).toBe(0);
    expect(frameCount(4096, 2048, 512)).toBe(5);
    expect(() => frameCount(4096, 2048, 0)).toThrow();
  });
});

describe("Decimator", () => {
  it("passes audio through unchanged at factor 1", () => {
    const input = Float32Array.of(0.1, -0.2, 0.3);
    expect([...new Decimator(1).process(input)]).toEqual([...input]);
  });

  it("keeps a tone below the new Nyquist frequency", () => {
    const output = new Decimator(4).process(sine(1000, RATE, RATE));
    expect(output.length).toBe(decimatedLength(RATE, 4));
    expect(rms(output.subarray(200))).toBeCloseTo(Math.SQRT1_2, 1);
  });

  it("removes a tone above the new Nyquist frequency instead of folding it down", () => {
    const output = new Decimator(4).process(sine(18_000, RATE, RATE));
    expect(rms(output.subarray(200))).toBeLessThan(0.001);
  });

  it("gives the same result in chunks as all at once", () => {
    const input = sine(700, RATE, 10_000);
    const whole = new Decimator(3).process(input);
    const streaming = new Decimator(3);
    const parts = [0, 1000, 1001, 4500, 10_000];
    const chunks: number[] = [];
    for (let i = 0; i < parts.length - 1; i++) chunks.push(...streaming.process(input.subarray(parts[i], parts[i + 1])));
    expect(chunks.length).toBe(whole.length);
    chunks.forEach((value, i) => expect(value).toBeCloseTo(whole[i]!, 6));
  });

  it("rejects fractional factors", () => {
    expect(() => new Decimator(1.5)).toThrow();
  });
});

describe("StreamingStft", () => {
  const analysis: AnalysisSettings = { fftSize: 1024, window: "hann", overlap: 0.75, decimation: 2 };

  it("emits the same frames whether audio arrives in chunks or all at once", () => {
    const input = sine(2000, RATE, 20_000);
    const collect = (chunkSize: number) => {
      const frames: number[][] = [];
      const stft = new StreamingStft(analysis, RATE, (db) => frames.push([...db]));
      for (let i = 0; i < input.length; i += chunkSize) stft.push(input.subarray(i, i + chunkSize));
      return frames;
    };
    const whole = collect(input.length);
    const chunked = collect(2048);
    expect(whole.length).toBe(frameCount(decimatedLength(input.length, 2), 1024, hopSize(analysis)));
    expect(chunked.length).toBe(whole.length);
    expect(chunked[5]![100]).toBeCloseTo(whole[5]![100]!, 3);
  });

  it("reports the analysis rate and frame times", () => {
    const stft = new StreamingStft(analysis, RATE, () => undefined);
    expect(stft.analysisRate).toBe(24_000);
    expect(stft.frameTime(4)).toBeCloseTo((4 * 256) / 24_000);
  });

  it("finds a tone in the right bin after decimation", () => {
    let peak = -1;
    const stft = new StreamingStft(analysis, RATE, (db) => {
      peak = db.indexOf(Math.max(...db));
    });
    stft.push(sine(3000, RATE, 8192));
    expect(Math.abs(peak * (24_000 / 1024) - 3000)).toBeLessThanOrEqual(24_000 / 1024);
  });
});

describe("quantizeDb", () => {
  it("maps the stored range to 0..255 and clamps outside it", () => {
    const out = quantizeDb(Float32Array.of(STORED_MIN_DB - 50, STORED_MIN_DB, STORED_MAX_DB, 20), new Uint8Array(4));
    expect([...out]).toEqual([0, 0, 255, 255]);
    expect(() => quantizeDb(new Float32Array(3), new Uint8Array(4))).toThrow();
  });
});

describe("MaxPooler", () => {
  it("keeps the loudest value per column and fills skipped columns", () => {
    const emitted: [number, number[]][] = [];
    const pooler = new MaxPooler(2, (levels, column) => emitted.push([column, [...levels]]));
    pooler.add(Uint8Array.of(10, 50), 0);
    pooler.add(Uint8Array.of(30, 5), 0);
    pooler.add(Uint8Array.of(1, 2), 2);
    pooler.flush();
    expect(emitted).toEqual([
      [0, [30, 50]],
      [1, [30, 50]],
      [2, [1, 2]],
    ]);
  });

  it("refuses columns that go backwards", () => {
    const pooler = new MaxPooler(1, () => undefined);
    pooler.add(Uint8Array.of(1), 3);
    expect(() => pooler.add(Uint8Array.of(1), 2)).toThrow();
  });
});

describe("analyzeSamples", () => {
  it("shows a 1 kHz tone as a bright band at 1 kHz across the recording", () => {
    const analysis = DEFAULT_SETTINGS.analysis;
    const image = analyzeSamples(sine(1000, RATE, RATE, 0.5), RATE, analysis, 10_000);
    expect(image.bins).toBe(analysis.fftSize / 2);
    expect(image.columns).toBe(frameCount(RATE, analysis.fftSize, hopSize(analysis)));
    const toneBin = Math.round(1000 / (RATE / analysis.fftSize));
    for (const column of [0, Math.floor(image.columns / 2), image.columns - 1]) {
      const base = column * image.bins;
      expect(image.levels[base + toneBin]!).toBeGreaterThan(240);
      expect(image.levels[base + 400]!).toBeLessThan(image.levels[base + toneBin]! - 100);
    }
  });

  it("keeps one column per frame and reports the time each column covers", () => {
    const analysis = DEFAULT_SETTINGS.analysis;
    const image = analyzeSamples(sine(500, RATE, RATE), RATE, analysis, 100_000);
    expect(image.secondsPerColumn).toBeCloseTo(hopSize(analysis) / RATE);
  });

  it("merges frames only past the memory limit, keeping the total duration", () => {
    const analysis = DEFAULT_SETTINGS.analysis;
    const frames = frameCount(RATE, analysis.fftSize, hopSize(analysis));
    const image = analyzeSamples(sine(500, RATE, RATE), RATE, analysis, 10);
    expect(image.columns).toBe(10);
    expect(image.secondsPerColumn * image.columns).toBeCloseTo((frames * hopSize(analysis)) / RATE);
  });

  it("knows when a recording is too short for the window", () => {
    const big: AnalysisSettings = { fftSize: 16384, window: "hann", overlap: 0.75, decimation: 6 };
    expect(canAnalyze(50_000, big)).toBe(false);
    expect(canAnalyze(16384 * 6, big)).toBe(true);
    expect(() => analyzeSamples(new Float32Array(100), RATE, DEFAULT_SETTINGS.analysis, 10)).toThrow(/too short/);
  });
});

describe("mixToMono", () => {
  it("averages channels and fails on bad input", () => {
    expect([...mixToMono([Float32Array.of(1, 0), Float32Array.of(0, 1)])]).toEqual([0.5, 0.5]);
    expect(() => mixToMono([])).toThrow();
    expect(() => mixToMono([new Float32Array(2), new Float32Array(3)])).toThrow();
  });
});

