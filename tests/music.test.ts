import { describe, expect, it } from "vitest";
import { formatNote, midiName, midiNumber, midiToFrequency, nearestNote } from "../src/audio/music";

describe("musical notes", () => {
  it("names notes and octaves", () => {
    expect(midiNumber(440)).toBe(69);
    expect(midiName(60)).toBe("C4");
    expect(midiName(21)).toBe("A0");
    expect(midiToFrequency(60)).toBeCloseTo(261.63, 1);
  });

  it("finds the nearest note with cents", () => {
    expect(nearestNote(440)).toEqual({ name: "A4", cents: 0, midi: 69 });
    expect(nearestNote(1000)).toEqual({ name: "B5", cents: 21, midi: 83 });
    expect(formatNote(440)).toBe("A4");
    expect(formatNote(445)).toBe("A4 +20¢");
    expect(formatNote(1000)).toBe("B5 +21¢");
    expect(formatNote(435)).toBe("A4 −20¢");
    expect(() => midiNumber(0)).toThrow();
  });
});
