import { describe, expect, it } from "vitest";
import { RecentSamples } from "../src/audio/recentSamples";

describe("recent samples", () => {
  it("keeps the newest samples in order once full", () => {
    const recent = new RecentSamples(4);
    recent.push(Float32Array.of(1, 2, 3));
    expect(recent.full).toBe(false);
    expect(() => recent.latest()).toThrow("Not enough audio");
    recent.push(Float32Array.of(4, 5, 6));
    expect(recent.full).toBe(true);
    expect([...recent.latest()]).toEqual([3, 4, 5, 6]);
  });

  it("rejects a length that is not a positive whole number", () => {
    expect(() => new RecentSamples(0)).toThrow();
    expect(() => new RecentSamples(1.5)).toThrow();
  });
});
