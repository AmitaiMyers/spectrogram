/** Turns per-second sound labels from the classifier into events on the recording's timeline. */

export interface SoundLabel {
  label: string;
  score: number;
}

/** The classifier's verdict for one stretch of audio (about a second), best label first. */
export interface ClassifiedChunk {
  startSec: number;
  endSec: number;
  labels: SoundLabel[];
}

export interface SoundEvent {
  startSec: number;
  endSec: number;
  label: string;
  /** Best confidence the label reached during the event (0..1). */
  score: number;
}

/** A label below this confidence is a guess, not a finding. */
export const MIN_EVENT_SCORE = 0.3;
/** Labels that say nothing is there, so they never become events. */
const NOTHING_LABELS = new Set(["Silence"]);

/** The chunk's best label if it is confident and names a sound; otherwise null. */
export function topLabel(chunk: ClassifiedChunk, minScore: number): SoundLabel | null {
  const best = chunk.labels[0];
  if (best === undefined || best.score < minScore || NOTHING_LABELS.has(best.label)) return null;
  return best;
}

/** Joins neighbouring chunks that carry the same best label into one event. */
export function groupEvents(chunks: ClassifiedChunk[], minScore: number): SoundEvent[] {
  const events: SoundEvent[] = [];
  let previousEnd: number | null = null;
  for (const chunk of chunks) {
    if (chunk.endSec <= chunk.startSec) throw new Error(`Chunk ends before it starts: ${chunk.startSec}..${chunk.endSec}`);
    const best = topLabel(chunk, minScore);
    const last = events[events.length - 1];
    const continues = best !== null && last !== undefined && last.label === best.label && previousEnd === last.endSec && chunk.startSec <= last.endSec + 1e-6;
    if (continues) {
      last.endSec = chunk.endSec;
      last.score = Math.max(last.score, best.score);
    } else if (best !== null) {
      events.push({ startSec: chunk.startSec, endSec: chunk.endSec, label: best.label, score: best.score });
    }
    previousEnd = best === null ? null : chunk.endSec;
  }
  return events;
}

/** "Whistling · 82%" */
export function describeLabel(label: SoundLabel): string {
  return `${label.label} · ${Math.round(label.score * 100)}%`;
}
