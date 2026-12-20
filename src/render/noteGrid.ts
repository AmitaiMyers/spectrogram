import { midiName, midiNumber, midiToFrequency } from "../audio/music";
import type { FrequencyView } from "./zoom";

export interface NoteLine {
  frequencyHz: number;
  /** Label to draw, or null when there is no room for it. */
  label: string | null;
  /** C notes (octave starts) are drawn stronger. */
  strong: boolean;
}

/** Below this spacing between neighbouring semitones, only C lines are drawn. */
const MIN_SEMITONE_PX = 4;
/** Below this spacing, only C lines get labels. */
const MIN_LABEL_PX = 14;
const LOWEST_MIDI = 12; // C0, 16 Hz

/** Piano-note lines inside the view, thinned out as they crowd together. */
export function noteLines(view: FrequencyView, heightPx: number): NoteLine[] {
  const low = Math.max(view.minHz, midiToFrequency(LOWEST_MIDI));
  if (low >= view.maxHz) return [];
  const first = Math.ceil(midiNumber(low));
  const last = Math.floor(midiNumber(view.maxHz));
  const pxPerHz = heightPx / (view.maxHz - view.minHz);
  const lines: NoteLine[] = [];
  for (let midi = first; midi <= last; midi++) {
    const frequencyHz = midiToFrequency(midi);
    const spacing = (midiToFrequency(midi + 1) - frequencyHz) * pxPerHz;
    const isC = midi % 12 === 0;
    if (!isC && spacing < MIN_SEMITONE_PX) continue;
    const label = isC || spacing >= MIN_LABEL_PX ? midiName(midi) : null;
    lines.push({ frequencyHz, label, strong: isC });
  }
  return lines;
}
