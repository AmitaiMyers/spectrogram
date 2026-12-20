import { describe, expect, it } from "vitest";
import { noteLines } from "../src/render/noteGrid";

describe("note grid", () => {
  it("draws every semitone with labels when there is room", () => {
    const lines = noteLines({ minHz: 430, maxHz: 500 }, 400);
    expect(lines.map((l) => l.label)).toEqual(["A4", "A#4", "B4"]);
    expect(lines[0]!.frequencyHz).toBeCloseTo(440);
  });

  it("keeps only C lines where notes crowd together (low notes on a linear axis)", () => {
    const lines = noteLines({ minHz: 0, maxHz: 20_000 }, 300);
    expect(lines.filter((l) => l.frequencyHz < 2000).every((l) => l.strong)).toBe(true);
    expect(lines.some((l) => !l.strong && l.frequencyHz > 10_000)).toBe(true);
    expect(lines.map((l) => l.label)).toContain("C4");
    expect(lines.map((l) => l.label)).toContain("C9");
  });

  it("returns nothing below the lowest note", () => {
    expect(noteLines({ minHz: 0, maxHz: 10 }, 300)).toEqual([]);
  });
});
