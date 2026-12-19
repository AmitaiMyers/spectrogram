import { describe, expect, it } from "vitest";
import { axisTicks, displayMaxFrequency, formatFrequency, frequencyAt, positionOf, LOG_MIN_FREQUENCY } from "../src/render/scale";
import { buildColormap } from "../src/render/colormap";
import { describeAxis, formatDuration, parseScaleMode } from "../src/ui/format";
import { pickRecordingMimeType } from "../src/audio/recorder";

describe("frequency scale", () => {
  it("caps the axis at 20 kHz, or at half the sample rate when lower", () => {
    expect(displayMaxFrequency(48_000)).toBe(20_000);
    expect(displayMaxFrequency(44_100)).toBe(20_000);
    expect(displayMaxFrequency(32_000)).toBe(16_000);
    expect(() => displayMaxFrequency(0)).toThrow();
  });

  it("maps positions to frequencies and back on both scales", () => {
    for (const mode of ["linear", "log"] as const) {
      for (const position of [0, 0.25, 0.5, 1]) {
        expect(positionOf(frequencyAt(position, mode, 20_000), mode, 20_000)).toBeCloseTo(position);
      }
    }
    expect(frequencyAt(0, "log", 20_000)).toBeCloseTo(LOG_MIN_FREQUENCY);
    expect(frequencyAt(1, "log", 20_000)).toBeCloseTo(20_000);
    expect(frequencyAt(0.5, "linear", 20_000)).toBe(10_000);
  });

  it("gives the log scale more room for low frequencies", () => {
    expect(positionOf(1000, "log", 20_000)).toBeGreaterThan(positionOf(1000, "linear", 20_000) * 5);
  });

  it("labels ticks inside the visible range", () => {
    expect(axisTicks("linear", 20_000)).toEqual([0, 5000, 10_000, 15_000, 20_000]);
    expect(axisTicks("log", 16_000)).toEqual([20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000]);
    expect(formatFrequency(2500)).toBe("2.5k");
    expect(formatFrequency(20_000)).toBe("20k");
    expect(formatFrequency(200)).toBe("200");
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
  it("formats durations", () => {
    expect(formatDuration(3.21)).toBe("3.2 s");
    expect(formatDuration(75)).toBe("1:15");
    expect(() => formatDuration(-1)).toThrow();
  });
  it("parses the saved scale mode", () => {
    expect(parseScaleMode(null)).toBe("linear");
    expect(parseScaleMode("log")).toBe("log");
    expect(() => parseScaleMode("weird")).toThrow();
  });
  it("explains when the device caps the range", () => {
    expect(describeAxis(48_000, 20_000, "linear")).toBe("48 kHz sample rate · showing 0 Hz to 20 kHz");
    expect(describeAxis(32_000, 16_000, "log")).toContain("can't capture higher");
  });
});

describe("pickRecordingMimeType", () => {
  it("prefers MP4 (iPhone) and falls back to WebM", () => {
    expect(pickRecordingMimeType(() => true)).toBe("audio/mp4");
    expect(pickRecordingMimeType((type) => type.startsWith("audio/webm"))).toBe("audio/webm;codecs=opus");
  });
  it("fails when nothing can be recorded", () => {
    expect(() => pickRecordingMimeType(() => false)).toThrow(/cannot record/);
  });
});
