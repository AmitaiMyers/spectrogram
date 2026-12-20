import { describe, expect, it } from "vitest";
import { isUsableSelection, normalizeSelection, selectionStats } from "../src/analysis/selection";
import { analyzeSamples } from "../src/audio/analyzeRecording";
import { DEFAULT_SETTINGS } from "../src/audio/settings";
import { sine } from "./signals";

const RATE = 48_000;

describe("selection", () => {
  it("orders dragged corners and keeps them inside the recording", () => {
    expect(normalizeSelection({ sec: 3, hz: 5000 }, { sec: -1, hz: 1000 }, 2, 20_000)).toEqual({
      startSec: 0,
      endSec: 2,
      minHz: 1000,
      maxHz: 5000,
    });
    expect(isUsableSelection({ startSec: 1, endSec: 1.001, minHz: 0, maxHz: 1000 })).toBe(false);
    expect(isUsableSelection({ startSec: 1, endSec: 1.5, minHz: 100, maxHz: 1000 })).toBe(true);
  });

  it("finds the peak of a tone inside the selected band", () => {
    const samples = new Float32Array(RATE * 2);
    const tone = sine(1500, RATE, RATE, 0.5);
    samples.set(tone, RATE); // silence for 1 s, then the tone
    const image = analyzeSamples(samples, RATE, DEFAULT_SETTINGS.analysis, 100_000);
    const stats = selectionStats(image, RATE / 2, { startSec: 1.2, endSec: 1.8, minHz: 500, maxHz: 3000 });
    expect(Math.abs(stats.peakHz - 1500)).toBeLessThan(RATE / DEFAULT_SETTINGS.analysis.fftSize);
    expect(stats.peakDb).toBeGreaterThan(-12);
    expect(stats.peakWidthHz).toBeLessThan(150);
    expect(stats.spectrum[0]!.frequencyHz).toBeGreaterThanOrEqual(500);

    const quiet = selectionStats(image, RATE / 2, { startSec: 0.1, endSec: 0.6, minHz: 500, maxHz: 3000 });
    expect(quiet.meanDb).toBeLessThan(stats.meanDb - 30);
  });

  it("refuses a selection with no data", () => {
    const image = analyzeSamples(sine(500, RATE, RATE), RATE, DEFAULT_SETTINGS.analysis, 100_000);
    expect(() => selectionStats(image, RATE / 2, { startSec: 5, endSec: 6, minHz: 100, maxHz: 1000 })).toThrow(/no analysed data/);
  });
});
