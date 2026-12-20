import { describe, expect, it } from "vitest";
import { SpectrumAverager, compareTraces, downsampleTrace, levelAt } from "../src/analysis/compare";
import { parseReferences } from "../src/storage/references";

const flat = (db: number, from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => ({ frequencyHz: from + i * step, db }));

describe("comparing spectra", () => {
  it("downsamples by averaging power", () => {
    const points = [
      { frequencyHz: 0, db: 0 },
      { frequencyHz: 10, db: -100 },
      { frequencyHz: 20, db: -10 },
      { frequencyHz: 30, db: -10 },
    ];
    const result = downsampleTrace(points, 2);
    expect(result).toHaveLength(2);
    expect(result[0]!.frequencyHz).toBe(5);
    expect(result[0]!.db).toBeCloseTo(-3, 1);
    expect(downsampleTrace(points, 10)).toBe(points);
  });

  it("interpolates levels and returns null outside the trace", () => {
    const trace = [
      { frequencyHz: 100, db: -20 },
      { frequencyHz: 200, db: -40 },
    ];
    expect(levelAt(trace, 150)).toBe(-30);
    expect(levelAt(trace, 100)).toBe(-20);
    expect(levelAt(trace, 50)).toBeNull();
  });

  it("reports the mean and largest difference inside the range", () => {
    const reference = flat(-50, 0, 4000, 100);
    const current = flat(-44, 0, 4000, 50).map((p) => (p.frequencyHz === 2000 ? { ...p, db: -20 } : p));
    const difference = compareTraces(current, reference, { minHz: 0, maxHz: 4000 })!;
    // The 2000 Hz reference point covers 1950 to 2050 Hz, so the peak is power-averaged with 1950 Hz.
    expect(difference.largest.frequencyHz).toBe(2000);
    expect(difference.largest.db).toBeCloseTo(10 * Math.log10((10 ** -4.4 + 10 ** -2) / 2) + 50, 5);
    expect(difference.meanDb).toBeGreaterThan(6);
    expect(compareTraces(current, flat(-50, 5000, 6000, 100), { minHz: 0, maxHz: 4000 })).toBeNull();
  });

  it("averages live spectra so the trace settles", () => {
    const averager = new SpectrumAverager(0.5);
    expect(averager.trace(10)).toBeNull();
    averager.push(Float32Array.of(-10, -10));
    averager.push(Float32Array.of(-30, -10));
    const trace = averager.trace(10)!;
    expect(trace[1]).toEqual({ frequencyHz: 10, db: -10 });
    expect(trace[0]!.db).toBeLessThan(-10);
    expect(trace[0]!.db).toBeGreaterThan(-30);
    expect(() => new SpectrumAverager(0)).toThrow();
  });

  it("reads stored references and rejects damaged ones", () => {
    expect(parseReferences(null)).toEqual([]);
    const good = JSON.stringify({ version: 1, references: [{ id: "a", name: "Room", createdAt: 1, points: [{ frequencyHz: 0, db: -50 }] }] });
    expect(parseReferences(good)[0]!.name).toBe("Room");
    const bad = JSON.stringify({ version: 1, references: [{ id: "a", name: "Room", createdAt: 1, points: [{ frequencyHz: "x", db: -50 }] }] });
    expect(() => parseReferences(bad)).toThrow(/damaged/);
    expect(parseReferences(JSON.stringify({ version: 9, references: [] }))).toEqual([]);
  });
});

describe("comparing a trace with its own stored copy", () => {
  it("finds no difference even with a sharp peak", () => {
    const trace = Array.from({ length: 2048 }, (_, bin) => ({ frequencyHz: bin * 10, db: bin === 100 ? -10 : -90 + (bin % 7) }));
    const stored = downsampleTrace(trace, 512);
    const difference = compareTraces(trace, stored, { minHz: 0, maxHz: 20480 })!;
    expect(Math.abs(difference.meanDb)).toBeLessThan(0.01);
    expect(Math.abs(difference.largest.db)).toBeLessThan(0.01);
  });
});

