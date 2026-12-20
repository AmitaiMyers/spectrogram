/** Linear frequency axis: position 0 is the bottom of the view (0 Hz), 1 the top. */

/** The highest frequency the app shows, when the analysis rate can reach it. */
export const TARGET_MAX_FREQUENCY = 20_000;

/** Top of the axis: 20 kHz, or half the analysis rate when that is lower. */
export function displayMaxFrequency(analysisRate: number): number {
  if (!(analysisRate > 0)) throw new Error(`Invalid sample rate ${analysisRate}`);
  return Math.min(TARGET_MAX_FREQUENCY, analysisRate / 2);
}

const TICK_STEPS = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000];

/** About `targetCount` round frequencies to label between `minHz` and `maxHz`. */
export function axisTicks(minHz: number, maxHz: number, targetCount = 5): number[] {
  const step = TICK_STEPS.find((s) => (maxHz - minHz) / s <= targetCount);
  if (step === undefined) throw new Error(`No tick step fits ${minHz} to ${maxHz} Hz`);
  const ticks: number[] = [];
  for (let f = Math.ceil(minHz / step) * step; f <= maxHz; f += step) ticks.push(f);
  return ticks;
}

export function formatFrequency(frequency: number): string {
  if (frequency >= 1000) {
    const khz = frequency / 1000;
    return `${Number.isInteger(khz) ? khz : khz.toFixed(1)}k`;
  }
  return `${Math.round(frequency)}`;
}

export function formatHz(frequency: number): string {
  if (frequency >= 1000) return `${Number((frequency / 1000).toFixed(1))} kHz`;
  return `${frequency < 10 ? frequency.toFixed(1) : Math.round(frequency)} Hz`;
}
