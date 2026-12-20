import { describe, expect, it } from "vitest";
import { filterRecordings, formatBytes, parseTags } from "../src/ui/libraryFilter";
import { EMPTY_DETAILS, type RecordingSummary } from "../src/storage/recordings";

function summary(id: string, details: Partial<RecordingSummary>): RecordingSummary {
  return { ...EMPTY_DETAILS, id, createdAt: 0, durationSeconds: 1, sampleRate: 48_000, mimeType: "audio/wav", ...details };
}

describe("library filtering", () => {
  const list = [
    summary("a", { name: "Kettle whistle", tags: ["kitchen"], favorite: true }),
    summary("b", { name: "Dawn chorus", notes: "blackbird near the fence", tags: ["birds", "garden"] }),
    summary("c", { name: null }),
  ];
  const title = (r: RecordingSummary) => r.name ?? "Dec 20, 10:00";

  it("matches every word against name, notes and tags", () => {
    expect(filterRecordings(list, "", false, title).map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(filterRecordings(list, "BIRDS fence", false, title).map((r) => r.id)).toEqual(["b"]);
    expect(filterRecordings(list, "kitchen", false, title).map((r) => r.id)).toEqual(["a"]);
    expect(filterRecordings(list, "dec 20", false, title).map((r) => r.id)).toEqual(["c"]);
  });

  it("can show favorites only", () => {
    expect(filterRecordings(list, "", true, title).map((r) => r.id)).toEqual(["a"]);
  });

  it("parses tags and formats sizes", () => {
    expect(parseTags("birds, Garden ,birds,, BIRDS ")).toEqual(["birds", "Garden"]);
    expect(parseTags("  ")).toEqual([]);
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatBytes(3 * 1024 ** 3)).toBe("3.0 GB");
  });
});
