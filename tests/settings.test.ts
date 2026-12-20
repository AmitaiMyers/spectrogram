import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  PRESETS,
  decimationsFor,
  hopSize,
  loudnessWindow,
  matchingPreset,
  parseStoredSettings,
  resolution,
  sameAnalysis,
  serializeSettings,
  validateSettings,
} from "../src/audio/settings";
import { encodeWav } from "../src/audio/wav";

describe("settings", () => {
  it("round-trips through storage and starts from defaults", () => {
    expect(parseStoredSettings(null)).toEqual(DEFAULT_SETTINGS);
    const custom = { ...DEFAULT_SETTINGS, display: { brightnessDb: 12, rangeDb: 60, view: { minHz: 200, maxHz: 4000 }, noteGrid: true } };
    expect(parseStoredSettings(serializeSettings(custom))).toEqual(custom);
  });

  it("keeps settings saved before the note grid existed", () => {
    const { noteGrid: _n, ...display } = { ...DEFAULT_SETTINGS.display, brightnessDb: 7 };
    const stored = JSON.stringify({ version: 2, settings: { ...DEFAULT_SETTINGS, display } });
    expect(parseStoredSettings(stored).display).toEqual({ ...DEFAULT_SETTINGS.display, brightnessDb: 7, noteGrid: false });
  });

  it("starts fresh when the stored format version changed", () => {
    expect(parseStoredSettings(JSON.stringify({ version: 1, settings: {} }))).toEqual(DEFAULT_SETTINGS);
  });

  it("rejects values outside the offered choices", () => {
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, analysis: { ...DEFAULT_SETTINGS.analysis, fftSize: 1000 } })).toThrow(/window size/);
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, display: { ...DEFAULT_SETTINGS.display, brightnessDb: 99 } })).toThrow(/brightness/);
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, display: { ...DEFAULT_SETTINGS.display, view: { minHz: 500, maxHz: 520 } } })).toThrow(
      /highest shown frequency/,
    );
  });

  it("recognises presets and the default is Balanced", () => {
    expect(matchingPreset(DEFAULT_SETTINGS.analysis)).toBe("balanced");
    for (const preset of PRESETS) expect(matchingPreset({ ...preset.analysis, decimation: 2 })).toBe(preset.id);
    expect(matchingPreset({ ...DEFAULT_SETTINGS.analysis, overlap: 0.5 })).toBeNull();
  });

  it("explains resolution: bigger windows and lower rates give finer steps", () => {
    const base = resolution(DEFAULT_SETTINGS.analysis, 48_000);
    expect(base.hzPerBin).toBeCloseTo(23.4375);
    expect(base.windowMs).toBeCloseTo(42.67, 1);
    const halfRate = resolution({ ...DEFAULT_SETTINGS.analysis, decimation: 2 }, 48_000);
    expect(halfRate.hzPerBin).toBeCloseTo(base.hzPerBin / 2);
    expect(halfRate.analysisRate).toBe(24_000);
  });

  it("offers only sample rates that keep enough detail", () => {
    expect(decimationsFor(48_000)).toEqual([1, 2, 3, 4, 6]);
    expect(decimationsFor(16_000)).toEqual([1, 2]);
  });

  it("turns brightness and contrast into the drawn loudness window", () => {
    const view = DEFAULT_SETTINGS.display.view;
    expect(loudnessWindow({ brightnessDb: 0, rangeDb: 90, view, noteGrid: false })).toEqual({ floorDb: -100, rangeDb: 90 });
    expect(loudnessWindow({ brightnessDb: 20, rangeDb: 60, view, noteGrid: false })).toEqual({ floorDb: -90, rangeDb: 60 });
  });

  it("computes hop size and compares analysis settings", () => {
    expect(hopSize({ ...DEFAULT_SETTINGS.analysis, fftSize: 8192, overlap: 0.875 })).toBe(1024);
    expect(sameAnalysis(DEFAULT_SETTINGS.analysis, { ...DEFAULT_SETTINGS.analysis })).toBe(true);
    expect(sameAnalysis(DEFAULT_SETTINGS.analysis, { ...DEFAULT_SETTINGS.analysis, window: "hamming" })).toBe(false);
  });
});

describe("encodeWav", () => {
  it("writes a mono 16-bit PCM header and clamps samples", async () => {
    const blob = encodeWav(Float32Array.of(0, 1, -1, 2), 48_000);
    expect(blob.type).toBe("audio/wav");
    const view = new DataView(await blob.arrayBuffer());
    const text = (offset: number) => String.fromCharCode(...new Uint8Array(view.buffer, offset, 4));
    expect(text(0)).toBe("RIFF");
    expect(text(8)).toBe("WAVE");
    expect(view.getUint32(24, true)).toBe(48_000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(8);
    expect([view.getInt16(44, true), view.getInt16(46, true), view.getInt16(48, true), view.getInt16(50, true)]).toEqual([0, 32767, -32767, 32767]);
    expect(() => encodeWav(new Float32Array(1), 44_100.5)).toThrow();
  });
});
