import { describe, expect, it } from "vitest";
import { describeLabel, groupEvents, topLabel, type ClassifiedChunk } from "../src/analysis/soundEvents";

const chunk = (startSec: number, label: string, score: number): ClassifiedChunk => ({
  startSec,
  endSec: startSec + 1,
  labels: [
    { label, score },
    { label: "Other", score: score / 2 },
  ],
});

describe("sound events", () => {
  it("ignores unsure chunks and silence", () => {
    expect(topLabel(chunk(0, "Whistling", 0.2), 0.3)).toBeNull();
    expect(topLabel(chunk(0, "Silence", 0.9), 0.3)).toBeNull();
    expect(topLabel({ startSec: 0, endSec: 1, labels: [] }, 0.3)).toBeNull();
    expect(topLabel(chunk(0, "Whistling", 0.8), 0.3)).toEqual({ label: "Whistling", score: 0.8 });
  });

  it("joins neighbouring chunks with the same label and keeps the best score", () => {
    const events = groupEvents([chunk(0, "Speech", 0.5), chunk(1, "Speech", 0.9), chunk(2, "Dog", 0.7), chunk(3, "Speech", 0.6)], 0.3);
    expect(events).toEqual([
      { startSec: 0, endSec: 2, label: "Speech", score: 0.9 },
      { startSec: 2, endSec: 3, label: "Dog", score: 0.7 },
      { startSec: 3, endSec: 4, label: "Speech", score: 0.6 },
    ]);
  });

  it("splits an event where an unsure chunk interrupts it", () => {
    const events = groupEvents([chunk(0, "Speech", 0.9), chunk(1, "Speech", 0.1), chunk(2, "Speech", 0.9)], 0.3);
    expect(events.map((e) => [e.startSec, e.endSec])).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it("rejects a chunk that ends before it starts", () => {
    expect(() => groupEvents([{ startSec: 2, endSec: 1, labels: [] }], 0.3)).toThrow("ends before");
  });

  it("describes a label with its confidence", () => {
    expect(describeLabel({ label: "Whistling", score: 0.824 })).toBe("Whistling · 82%");
  });
});
