import { describe, expect, it } from "vitest";
import { LevelMeter, METER_FLOOR_DB, dominantFrequency, toDb } from "../src/audio/levelMeter";
import { SpectrumAnalyzer } from "../src/audio/fft";
import { sine } from "./signals";

describe("level meter", () => {
  it("reads peak and RMS of a half-scale sine", () => {
    const meter = new LevelMeter();
    const block = sine(1000, 48_000, 2048, 0.5);
    for (let i = 0; i < 20; i++) meter.push(block, i * 40);
    const reading = meter.reading(800);
    expect(reading.peakDb).toBeCloseTo(-6, 0);
    expect(reading.rmsDb).toBeCloseTo(-9, 0);
    expect(reading.clipping).toBe(false);
  });

  it("flags clipping for a while and counts it", () => {
    const meter = new LevelMeter();
    meter.push(Float32Array.of(0.1, 1, -0.2), 1000);
    expect(meter.reading(1500)).toMatchObject({ clipping: true, clipCount: 1 });
    expect(meter.reading(3500).clipping).toBe(false);
  });

  it("holds a short peak, then lets it fall", () => {
    const meter = new LevelMeter();
    meter.push(Float32Array.of(0.8), 0);
    meter.push(Float32Array.of(0.01), 100);
    expect(meter.reading(200).holdDb).toBeCloseTo(toDb(0.8));
    meter.push(Float32Array.of(0.01), 2000);
    expect(meter.reading(2000).holdDb).toBeCloseTo(-40);
  });

  it("floors silence", () => {
    expect(toDb(0)).toBe(METER_FLOOR_DB);
  });
});

describe("dominantFrequency", () => {
  it("finds the loudest tone and ignores rumble", () => {
    const analyzer = new SpectrumAnalyzer(2048, "hann");
    const samples = sine(440, 48_000, 2048, 0.5).map((x, i) => x + 0.2 * Math.sin((2 * Math.PI * 25 * i) / 48_000));
    const result = dominantFrequency(analyzer.spectrumDb(samples, 0), 48_000 / 2048, 40);
    expect(Math.abs(result.frequencyHz - 440)).toBeLessThan(48_000 / 2048);
    expect(() => dominantFrequency(new Float32Array(4), 100, 1000)).toThrow();
  });
});
