/** Musical names for frequencies (equal temperament, A4 = 440 Hz). */

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const A4_HZ = 440;
const A4_MIDI = 69;

/** Fractional MIDI note number: 69 = A4, 60 = middle C. */
export function midiNumber(frequency: number): number {
  if (!(frequency > 0)) throw new Error(`Frequency must be positive, got ${frequency}`);
  return A4_MIDI + 12 * Math.log2(frequency / A4_HZ);
}

export function midiToFrequency(midi: number): number {
  return A4_HZ * Math.pow(2, (midi - A4_MIDI) / 12);
}

export function midiName(midi: number): string {
  const rounded = Math.round(midi);
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES[((rounded % 12) + 12) % 12]}${octave}`;
}

/** Nearest note and how far off it the frequency is, in cents (hundredths of a semitone). */
export function nearestNote(frequency: number): { name: string; cents: number; midi: number } {
  const midi = midiNumber(frequency);
  const rounded = Math.round(midi);
  return { name: midiName(rounded), cents: Math.round((midi - rounded) * 100), midi: rounded };
}

export function formatNote(frequency: number): string {
  const { name, cents } = nearestNote(frequency);
  if (cents === 0) return name;
  return `${name} ${cents > 0 ? "+" : "−"}${Math.abs(cents)}¢`;
}
