import { describe, expect, it } from "vitest";
import { binForFrequency, harmonicsInView, positionOfFrequency } from "../src/render/cursor";
import { levelToDb, STORED_MAX_DB, STORED_MIN_DB } from "../src/render/levels";

describe("measuring cursor", () => {
  it("finds the bin nearest a frequency", () => {
    expect(binForFrequency(1000, 24_000, 1024)).toBe(43);
    expect(binForFrequency(0, 24_000, 1024)).toBe(0);
    expect(binForFrequency(30_000, 24_000, 1024)).toBe(1023);
  });

  it("lists harmonics inside the view", () => {
    expect(harmonicsInView(1000, { minHz: 0, maxHz: 4500 })).toEqual([
      { multiple: 2, frequency: 2000 },
      { multiple: 3, frequency: 3000 },
      { multiple: 4, frequency: 4000 },
    ]);
    expect(harmonicsInView(1000, { minHz: 2500, maxHz: 20_000 }, 3).map((h) => h.multiple)).toEqual([3, 4]);
  });

  it("maps frequencies to heights and levels to dB", () => {
    expect(positionOfFrequency(3000, { minHz: 1000, maxHz: 5000 })).toBe(0.5);
    expect(levelToDb(0)).toBe(STORED_MIN_DB);
    expect(levelToDb(255)).toBe(STORED_MAX_DB);
  });
});
