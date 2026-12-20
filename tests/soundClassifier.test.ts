import { describe, expect, it } from "vitest";
import type { AudioClassifierResult } from "@mediapipe/tasks-audio";
import { toChunks } from "../src/audio/soundClassifier";

const result = (timestampMs: number, label: string): AudioClassifierResult => ({
  timestampMs,
  classifications: [{ headIndex: 0, headName: "scores", categories: [{ index: 0, score: 0.9, categoryName: label, displayName: "" }] }],
});

describe("classifier results", () => {
  it("times each window from the block's offset and trims the last one to the audio", () => {
    const chunks = toChunks([result(0, "Speech"), result(975, "Dog")], 1.5, 10);
    expect(chunks.map((c) => [c.startSec, c.endSec, c.labels[0]!.label])).toEqual([
      [10, 10.975, "Speech"],
      [10.975, 11.5, "Dog"],
    ]);
  });

  // On an iPhone, an 8-window block (7.8 s) came back with a ninth result at 7800 ms.
  it("drops a result that starts where the audio ends", () => {
    const results = Array.from({ length: 9 }, (_, i) => result(i * 975, "Engine"));
    const chunks = toChunks(results, 7.8, 0);
    expect(chunks).toHaveLength(8);
    expect(chunks[7]!.endSec).toBeCloseTo(7.8);
  });
});
