import { describe, expect, it } from "vitest";
import { frameCount } from "../src/audio/stft";
import { analyzeSamples, mixToMono } from "../src/audio/analyzeRecording";
import { FFT_SIZE, RECORDING_HOP } from "../src/audio/constants";
import { buildSpectrogramImage, quantizeDb, DISPLAY_MAX_DB, DISPLAY_MIN_DB } from "../src/render/levels";

describe("frameCount", () => {
  it("counts the full windows that fit", () => {
    expect(frameCount(2048, 2048, 512)).toBe(1);
    expect(frameCount(2047, 2048, 512)).toBe(0);
    expect(frameCount(4096, 2048, 512)).toBe(5);
  });
  it("rejects a hop of zero", () => {
    expect(() => frameCount(4096, 2048, 0)).toThrow();
  });
});

describe("quantizeDb", () => {
  it("maps the display range to 0..255 and clamps outside it", () => {
    const out = quantizeDb(Float32Array.of(DISPLAY_MIN_DB - 50, DISPLAY_MIN_DB, DISPLAY_MAX_DB, 0), new Uint8Array(4));
    expect([...out]).toEqual([0, 0, 255, 255]);
  });
  it("refuses mismatched lengths", () => {
    expect(() => quantizeDb(new Float32Array(3), new Uint8Array(4))).toThrow();
  });
});

describe("buildSpectrogramImage", () => {
  const frame = (level: number) => Float32Array.of(level, DISPLAY_MIN_DB);

  it("keeps one column per frame when they fit", () => {
    const image = buildSpectrogramImage([frame(-10), frame(-110), frame(-60)], 3, 2, 10);
    expect(image.columns).toBe(3);
    expect([...image.levels]).toEqual([255, 0, 0, 0, 128, 0]);
  });

  it("keeps the loudest value when squeezing frames into fewer columns", () => {
    const frames = [frame(-110), frame(-110), frame(-10), frame(-110)];
    const image = buildSpectrogramImage(frames, 4, 2, 2);
    expect(image.columns).toBe(2);
    expect(image.levels[0]).toBe(0);
    expect(image.levels[2]).toBe(255);
  });

  it("fails when the frame count is wrong", () => {
    expect(() => buildSpectrogramImage([frame(-10)], 2, 2, 10)).toThrow(/Expected 2 frames/);
    expect(() => buildSpectrogramImage([], 0, 2, 10)).toThrow(/too short/);
  });
});

describe("analyzeSamples", () => {
  it("shows a 1 kHz tone as a bright band at 1 kHz across the recording", () => {
    const sampleRate = 48_000;
    const samples = Float32Array.from({ length: sampleRate }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / sampleRate));
    const image = analyzeSamples(samples, 10_000);
    expect(image.bins).toBe(FFT_SIZE / 2);
    expect(image.columns).toBe(frameCount(sampleRate, FFT_SIZE, RECORDING_HOP));
    const toneBin = Math.round(1000 / (sampleRate / FFT_SIZE));
    for (const column of [0, Math.floor(image.columns / 2), image.columns - 1]) {
      const base = column * image.bins;
      expect(image.levels[base + toneBin]!).toBeGreaterThan(200);
      expect(image.levels[base + 400]!).toBeLessThan(20);
    }
  });
});

describe("mixToMono", () => {
  it("averages channels", () => {
    expect([...mixToMono([Float32Array.of(1, 0), Float32Array.of(0, 1)])]).toEqual([0.5, 0.5]);
  });
  it("fails with no channels or uneven channels", () => {
    expect(() => mixToMono([])).toThrow();
    expect(() => mixToMono([new Float32Array(2), new Float32Array(3)])).toThrow();
  });
});
