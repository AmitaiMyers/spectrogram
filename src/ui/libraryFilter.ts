import type { RecordingSummary } from "../storage/recordings";

/** "birds, Garden ,birds" -> ["birds", "Garden"]: trimmed, no empties, no repeats (any case). */
export function parseTags(text: string): string[] {
  const tags: string[] = [];
  for (const raw of text.split(",")) {
    const tag = raw.trim();
    if (tag !== "" && !tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) tags.push(tag);
  }
  return tags;
}

/** Recordings whose name (or date), notes or tags contain every word of the query. */
export function filterRecordings(
  recordings: RecordingSummary[],
  query: string,
  favoritesOnly: boolean,
  title: (recording: RecordingSummary) => string,
): RecordingSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter((word) => word !== "");
  return recordings.filter((recording) => {
    if (favoritesOnly && !recording.favorite) return false;
    const haystack = [title(recording), recording.notes, ...recording.tags].join(" ").toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

export function formatBytes(bytes: number): string {
  if (!(bytes >= 0)) throw new Error(`Invalid byte count ${bytes}`);
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}
