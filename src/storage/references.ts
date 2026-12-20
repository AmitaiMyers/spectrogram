import type { Reference, TracePoint } from "../analysis/compare";

/** Pinned reference spectra, kept in localStorage (they are small). */
const KEY = "spectrogramReferences";
const VERSION = 1;
export const MAX_REFERENCES = 20;

function validPoint(point: TracePoint): boolean {
  return Number.isFinite(point.frequencyHz) && Number.isFinite(point.db);
}

export function parseReferences(stored: string | null): Reference[] {
  if (stored === null) return [];
  const parsed = JSON.parse(stored) as { version: number; references: Reference[] };
  if (parsed.version !== VERSION) return [];
  for (const reference of parsed.references) {
    if (typeof reference.id !== "string" || typeof reference.name !== "string" || !reference.points.every(validPoint)) {
      throw new Error("Stored reference spectra are damaged");
    }
  }
  return parsed.references;
}

export function loadReferences(): Reference[] {
  return parseReferences(localStorage.getItem(KEY));
}

/** Saves the list, newest first, keeping at most MAX_REFERENCES. */
export function saveReferences(references: Reference[]): Reference[] {
  const kept = references.slice(0, MAX_REFERENCES);
  localStorage.setItem(KEY, JSON.stringify({ version: VERSION, references: kept }));
  return kept;
}
