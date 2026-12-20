import { WINDOW_KINDS, type WindowKind } from "./windows";
import { MIN_SPAN_HZ, type FrequencyView } from "../render/zoom";
import { TARGET_MAX_FREQUENCY } from "../render/scale";

/** How sound is turned into spectra. Changing any of these means re-analysing. */
export interface AnalysisSettings {
  /** Samples per analysis window: bigger = sharper frequency, blurrier timing. */
  fftSize: number;
  window: WindowKind;
  /** Fraction (0..1) that consecutive windows share: more = smoother in time. */
  overlap: number;
  /** Sample rate divider: 2 halves the rate (and the top frequency) for finer Hz per bin. */
  decimation: number;
}

/** How spectra are coloured. Changing these only redraws. */
export interface DisplaySettings {
  /** Positive values make quiet sounds brighter. */
  brightnessDb: number;
  /** Loudness span from black to full colour: smaller = more contrast. */
  rangeDb: number;
  /** Visible frequency window; drawn clamped to what the analysis rate can show. */
  view: FrequencyView;
  /** Piano-note lines over the spectrogram. */
  noteGrid: boolean;
}

export interface Settings {
  analysis: AnalysisSettings;
  display: DisplaySettings;
}

export const FFT_SIZES = [256, 512, 1024, 2048, 4096, 8192, 16384] as const;
export const OVERLAPS = [0.5, 0.75, 0.875, 0.9375] as const;
export const DECIMATIONS = [1, 2, 3, 4, 6] as const;
export const BRIGHTNESS_RANGE = { min: -30, max: 40, step: 1 } as const;
export const RANGE_DB_RANGE = { min: 30, max: 140, step: 5 } as const;
/** Lowest analysis rate offered: below this even speech loses its detail. */
const MIN_ANALYSIS_RATE = 7_000;

export interface Preset {
  id: "pitch" | "balanced" | "timing";
  label: string;
  hint: string;
  analysis: Omit<AnalysisSettings, "decimation">;
}

export const PRESETS: readonly Preset[] = [
  {
    id: "pitch",
    label: "Sharp pitch",
    hint: "Thin, precise frequency lines. Good for tones, whistles, birdsong, engines.",
    analysis: { fftSize: 8192, window: "blackman-harris", overlap: 0.875 },
  },
  {
    id: "balanced",
    label: "Balanced",
    hint: "A good all-round view of most sounds.",
    analysis: { fftSize: 2048, window: "hann", overlap: 0.75 },
  },
  {
    id: "timing",
    label: "Sharp timing",
    hint: "Exact onsets of clicks, taps and drums; frequencies look wider.",
    analysis: { fftSize: 256, window: "hann", overlap: 0.75 },
  },
];

export const DEFAULT_SETTINGS: Settings = {
  analysis: { fftSize: 2048, window: "hann", overlap: 0.75, decimation: 1 },
  display: { brightnessDb: 0, rangeDb: 90, view: { minHz: 0, maxHz: TARGET_MAX_FREQUENCY }, noteGrid: false },
};

export function hopSize(analysis: AnalysisSettings): number {
  return Math.round(analysis.fftSize * (1 - analysis.overlap));
}

export function decimationsFor(deviceRate: number): number[] {
  return DECIMATIONS.filter((factor) => deviceRate / factor >= MIN_ANALYSIS_RATE);
}

export function matchingPreset(analysis: AnalysisSettings): Preset["id"] | null {
  const match = PRESETS.find(
    (preset) =>
      preset.analysis.fftSize === analysis.fftSize &&
      preset.analysis.window === analysis.window &&
      preset.analysis.overlap === analysis.overlap,
  );
  return match === undefined ? null : match.id;
}

/** What the current analysis can resolve, for the readout under the spectrogram. */
export function resolution(analysis: AnalysisSettings, deviceRate: number): { hzPerBin: number; windowMs: number; analysisRate: number } {
  const analysisRate = deviceRate / analysis.decimation;
  return {
    analysisRate,
    hzPerBin: analysisRate / analysis.fftSize,
    windowMs: (analysis.fftSize / analysisRate) * 1000,
  };
}

function assertOneOf<T>(value: unknown, allowed: readonly T[], name: string): T {
  if (!allowed.includes(value as T)) throw new Error(`Invalid ${name}: ${String(value)}`);
  return value as T;
}

function assertInRange(value: unknown, range: { min: number; max: number }, name: string): number {
  if (typeof value !== "number" || value < range.min || value > range.max) throw new Error(`Invalid ${name}: ${String(value)}`);
  return value;
}

function validateView(view: FrequencyView): FrequencyView {
  const minHz = assertInRange(view.minHz, { min: 0, max: TARGET_MAX_FREQUENCY - MIN_SPAN_HZ }, "lowest shown frequency");
  const maxHz = assertInRange(view.maxHz, { min: minHz + MIN_SPAN_HZ - 0.001, max: TARGET_MAX_FREQUENCY }, "highest shown frequency");
  return { minHz, maxHz };
}

export function validateSettings(value: Settings): Settings {
  const { analysis, display } = value;
  return {
    analysis: {
      fftSize: assertOneOf(analysis.fftSize, FFT_SIZES, "window size"),
      window: assertOneOf(analysis.window, WINDOW_KINDS, "window shape"),
      overlap: assertOneOf(analysis.overlap, OVERLAPS, "overlap"),
      decimation: assertOneOf(analysis.decimation, DECIMATIONS, "sample rate divider"),
    },
    display: {
      brightnessDb: assertInRange(display.brightnessDb, BRIGHTNESS_RANGE, "brightness"),
      rangeDb: assertInRange(display.rangeDb, RANGE_DB_RANGE, "contrast"),
      view: validateView(display.view),
      noteGrid: assertOneOf(display.noteGrid, [true, false], "note grid"),
    },
  };
}

/**
 * Settings are stored with a version. 2 -> 3 added the note grid (filled in on load);
 * any older format starts fresh instead of breaking.
 */
const STORAGE_VERSION = 3;

export function serializeSettings(settings: Settings): string {
  return JSON.stringify({ version: STORAGE_VERSION, settings: validateSettings(settings) });
}

export function parseStoredSettings(stored: string | null): Settings {
  if (stored === null) return DEFAULT_SETTINGS;
  const parsed = JSON.parse(stored) as { version: number; settings: Settings };
  if (parsed.version === 2) {
    return validateSettings({ ...parsed.settings, display: { ...parsed.settings.display, noteGrid: false } });
  }
  if (parsed.version !== STORAGE_VERSION) return DEFAULT_SETTINGS;
  return validateSettings(parsed.settings);
}

/** Loudness drawn at full colour when brightness is 0. */
const DEFAULT_CEILING_DB = -10;

/** Turns brightness and contrast into the loudness window the renderer draws. */
export function loudnessWindow(display: DisplaySettings): { floorDb: number; rangeDb: number } {
  const ceilingDb = DEFAULT_CEILING_DB - display.brightnessDb;
  return { floorDb: ceilingDb - display.rangeDb, rangeDb: display.rangeDb };
}

export function sameAnalysis(a: AnalysisSettings, b: AnalysisSettings): boolean {
  return a.fftSize === b.fftSize && a.window === b.window && a.overlap === b.overlap && a.decimation === b.decimation;
}
