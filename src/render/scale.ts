/** Linear frequency axis: position 0 is the bottom of the view (0 Hz), 1 the top. */

/** The highest frequency the app shows, when the analysis rate can reach it. */
export const TARGET_MAX_FREQUENCY = 20_000;

/** Top of the axis: 20 kHz, or half the analysis rate when that is lower. */
export function displayMaxFrequency(analysisRate: number): number {
  if (!(analysisRate > 0)) throw new Error(`Invalid sample rate ${analysisRate}`);
  return Math.min(TARGET_MAX_FREQUENCY, analysisRate / 2);
}

const TICK_STEPS = [250, 500, 1000, 2000, 2500, 5000];

/** About `targetCount` round frequencies to label, from 0 Hz up to the top. */
export function axisTicks(maxFrequency: number, targetCount = 5): number[] {
  const step = TICK_STEPS.find((s) => maxFrequency / s <= targetCount);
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

export function formatHz(frequency: number): string {
  if (frequency >= 1000) return `${(frequency / 1000).toFixed(frequency % 1000 === 0 ? 0 : 1)} kHz`;
  return `${frequency < 10 ? frequency.toFixed(1) : Math.round(frequency)} Hz`;
}
