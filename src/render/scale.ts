/**
 * Frequency axis mapping shared by the shader and the axis labels.
 * Position 0 is the bottom of the view, 1 the top.
 */

export type ScaleMode = "linear" | "log";

/** Lowest frequency shown on the log axis (a log axis cannot start at 0 Hz). */
export const LOG_MIN_FREQUENCY = 20;

/** The highest frequency the app shows, when the device can capture it. */
export const TARGET_MAX_FREQUENCY = 20_000;

/** Top of the axis: 20 kHz, or less when the sample rate cannot reach it. */
export function displayMaxFrequency(sampleRate: number): number {
  if (!(sampleRate > 0)) throw new Error(`Invalid sample rate ${sampleRate}`);
  return Math.min(TARGET_MAX_FREQUENCY, sampleRate / 2);
}

export function frequencyAt(position: number, mode: ScaleMode, maxFrequency: number): number {
  if (mode === "linear") return position * maxFrequency;
  return LOG_MIN_FREQUENCY * Math.pow(maxFrequency / LOG_MIN_FREQUENCY, position);
}

export function positionOf(frequency: number, mode: ScaleMode, maxFrequency: number): number {
  if (mode === "linear") return frequency / maxFrequency;
  return Math.log(frequency / LOG_MIN_FREQUENCY) / Math.log(maxFrequency / LOG_MIN_FREQUENCY);
}

const LINEAR_TICK_STEPS = [500, 1000, 2000, 2500, 5000];
const LOG_TICKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000];

/** Tick frequencies to label on the axis, about `targetCount` for linear. */
export function axisTicks(mode: ScaleMode, maxFrequency: number, targetCount = 5): number[] {
  if (mode === "log") return LOG_TICKS.filter((f) => f >= LOG_MIN_FREQUENCY && f <= maxFrequency);
  const step = LINEAR_TICK_STEPS.find((s) => maxFrequency / s <= targetCount);
  if (step === undefined) throw new Error(`No tick step fits ${maxFrequency} Hz`);
  const ticks: number[] = [];
  for (let f = 0; f <= maxFrequency; f += step) ticks.push(f);
  return ticks;
}

export function formatFrequency(frequency: number): string {
  if (frequency >= 1000) {
    const khz = frequency / 1000;
    return `${Number.isInteger(khz) ? khz : khz.toFixed(1)}k`;
  }
  return `${Math.round(frequency)}`;
}
