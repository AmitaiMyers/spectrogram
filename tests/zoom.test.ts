import { describe, expect, it } from "vitest";
import {
  MIN_SPAN_HZ,
  QUICK_RANGES,
  clampView,
  frequencyAt,
  fullView,
  matchingQuickRange,
  panBy,
  quickRangeView,
  zoomAround,
} from "../src/render/zoom";

const LIMIT = 20_000;

describe("frequency zoom", () => {
  it("keeps views inside the available range with a minimum span", () => {
    expect(clampView({ minHz: -500, maxHz: 3000 }, LIMIT)).toEqual({ minHz: 0, maxHz: 3500 });
    expect(clampView({ minHz: 19_000, maxHz: 25_000 }, LIMIT)).toEqual({ minHz: 14_000, maxHz: 20_000 });
    expect(clampView({ minHz: 1000, maxHz: 1010 }, LIMIT)).toEqual({ minHz: 1000, maxHz: 1000 + MIN_SPAN_HZ });
    expect(clampView({ minHz: 0, maxHz: 20_000 }, 12_000)).toEqual({ minHz: 0, maxHz: 12_000 });
  });

  it("zooms around an anchor frequency that stays put", () => {
    const view = zoomAround({ minHz: 0, maxHz: 8000 }, 2000, 2, LIMIT);
    expect(view).toEqual({ minHz: 1000, maxHz: 5000 });
    const anchorPosition = (2000 - 0) / 8000;
    expect(frequencyAt(view, anchorPosition)).toBeCloseTo(2000);
    expect(zoomAround(view, 2000, 0.01, LIMIT)).toEqual(fullView(LIMIT));
    expect(() => zoomAround(view, 2000, 0, LIMIT)).toThrow();
  });

  it("pans without changing the span and stops at the edges", () => {
    expect(panBy({ minHz: 1000, maxHz: 3000 }, 500, LIMIT)).toEqual({ minHz: 1500, maxHz: 3500 });
    expect(panBy({ minHz: 1000, maxHz: 3000 }, -5000, LIMIT)).toEqual({ minHz: 0, maxHz: 2000 });
    expect(panBy({ minHz: 17_000, maxHz: 19_000 }, 5000, LIMIT)).toEqual({ minHz: 18_000, maxHz: 20_000 });
  });

  it("maps quick ranges and recognises them", () => {
    const fourK = QUICK_RANGES.find((range) => range.id === "4k")!;
    expect(quickRangeView(fourK, LIMIT)).toEqual({ minHz: 0, maxHz: 4000 });
    expect(matchingQuickRange({ minHz: 0, maxHz: 4000 }, LIMIT)).toBe("4k");
    expect(matchingQuickRange({ minHz: 0, maxHz: LIMIT }, LIMIT)).toBe("full");
    expect(matchingQuickRange({ minHz: 100, maxHz: 4000 }, LIMIT)).toBeNull();
    const full = QUICK_RANGES.find((range) => range.id === "full")!;
    expect(quickRangeView(full, 12_000)).toEqual({ minHz: 0, maxHz: 12_000 });
  });
});
