import { describe, expect, it } from "vitest";
import { axisTicks, displayMaxFrequency, formatFrequency, formatHz } from "../src/render/scale";
import { buildColormap } from "../src/render/colormap";
import { describeView, formatClock, formatDuration, formatRange, zoomDetailHint } from "../src/ui/format";

describe("frequency axis", () => {
  it("caps the axis at 20 kHz, or at half the analysis rate when lower", () => {
    expect(displayMaxFrequency(48_000)).toBe(20_000);
    expect(displayMaxFrequency(44_100)).toBe(20_000);
    expect(displayMaxFrequency(16_000)).toBe(8000);
    expect(() => displayMaxFrequency(0)).toThrow();
  });

  it("labels round frequencies from 0 to the top", () => {
    expect(axisTicks(0, 20_000)).toEqual([0, 5000, 10_000, 15_000, 20_000]);
    expect(axisTicks(0, 4000)).toEqual([0, 1000, 2000, 3000, 4000]);
    expect(axisTicks(1230, 1480)).toEqual([1250, 1300, 1350, 1400, 1450]);
    expect(formatFrequency(2500)).toBe("2.5k");
    expect(formatFrequency(200)).toBe("200");
    expect(formatHz(23.4375)).toBe("23 Hz");
    expect(formatHz(5.86)).toBe("5.9 Hz");
    expect(formatHz(48_000)).toBe("48 kHz");
    expect(formatHz(22_050)).toBe("22.1 kHz");
  });
});

describe("colormap", () => {
  it("has 256 opaque colours going from dark to bright", () => {
    const lut = buildColormap();
    expect(lut.length).toBe(1024);
    const brightness = (level: number) => lut[level * 4]! + lut[level * 4 + 1]! + lut[level * 4 + 2]!;
    expect(brightness(0)).toBeLessThan(10);
    expect(brightness(255)).toBeGreaterThan(600);
    for (let level = 0; level < 256; level++) expect(lut[level * 4 + 3]).toBe(255);
  });
});

describe("formatting", () => {
  it("formats durations and the recording clock", () => {
    expect(formatDuration(3.21)).toBe("3.2 s");
    expect(formatDuration(75)).toBe("1:15");
    expect(() => formatDuration(-1)).toThrow();
    expect(formatClock(7.9)).toBe("0:07");
    expect(formatClock(83)).toBe("1:23");
  });

  it("describes the view in one line", () => {
    expect(describeView({ analysisRate: 48_000, view: { minHz: 0, maxHz: 20_000 }, hzPerBin: 23.4375, windowMs: 42.7 })).toBe(
      "48 kHz · 0 to 20 kHz · 23 Hz steps · 43 ms window",
    );
    expect(formatRange({ minHz: 1250, maxHz: 3400 })).toBe("1.3 kHz to 3.4 kHz");
    expect(formatRange({ minHz: 0.2, maxHz: 800 })).toBe("0 to 800 Hz");
  });

  it("suggests finer settings only when zoomed past the analysis detail", () => {
    expect(zoomDetailHint({ minHz: 0, maxHz: 4000 }, 23.4)).toBeNull();
    expect(zoomDetailHint({ minHz: 0, maxHz: 500 }, 23.4)).toContain("Sharp pitch");
  });
});
