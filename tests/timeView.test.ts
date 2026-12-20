import { describe, expect, it } from "vitest";
import {
  COLUMNS_PER_SECOND,
  MIN_SPAN_SEC,
  clampTime,
  followPlayhead,
  formatSeconds,
  initialTime,
  naturalSpan,
  panTime,
  timeAt,
  timeTicks,
  zoomTimeAround,
} from "../src/render/timeView";

const WIDTH = 400; // px: 8 s at the natural scale

describe("time window", () => {
  it("opens recordings at the live view's scale instead of squeezing them", () => {
    expect(naturalSpan(WIDTH)).toBe(WIDTH / COLUMNS_PER_SECOND);
    expect(initialTime(60, WIDTH)).toEqual({ startSec: 0, spanSec: 8 });
    expect(initialTime(3, WIDTH)).toEqual({ startSec: 0, spanSec: 8 });
  });

  it("scrolls within the recording", () => {
    expect(panTime({ startSec: 0, spanSec: 8 }, 5, 60, WIDTH)).toEqual({ startSec: 5, spanSec: 8 });
    expect(panTime({ startSec: 50, spanSec: 8 }, 30, 60, WIDTH)).toEqual({ startSec: 52, spanSec: 8 });
    expect(panTime({ startSec: 2, spanSec: 8 }, -30, 60, WIDTH)).toEqual({ startSec: 0, spanSec: 8 });
    expect(panTime({ startSec: 0, spanSec: 8 }, 4, 3, WIDTH)).toEqual({ startSec: 0, spanSec: 8 });
  });

  it("zooms around an anchor and stays within limits", () => {
    const zoomed = zoomTimeAround({ startSec: 0, spanSec: 8 }, 4, 2, 60, WIDTH);
    expect(zoomed).toEqual({ startSec: 2, spanSec: 4 });
    expect(timeAt(zoomed, 0.5)).toBe(4);
    expect(zoomTimeAround(zoomed, 4, 1000, 60, WIDTH).spanSec).toBe(MIN_SPAN_SEC);
    expect(zoomTimeAround(zoomed, 4, 0.001, 60, WIDTH)).toEqual({ startSec: 0, spanSec: 60 });
    expect(() => zoomTimeAround(zoomed, 4, 0, 60, WIDTH)).toThrow();
    expect(() => clampTime(zoomed, 0, WIDTH)).toThrow();
  });

  it("follows the playhead once it nears the right edge", () => {
    const window = { startSec: 0, spanSec: 8 };
    expect(followPlayhead(window, 5, 60, WIDTH)).toBe(window);
    expect(followPlayhead(window, 7.5, 60, WIDTH)).toEqual({ startSec: 7.5 - 1.2, spanSec: 8 });
    expect(followPlayhead({ startSec: 30, spanSec: 8 }, 2, 60, WIDTH)).toEqual({ startSec: 0.8, spanSec: 8 });
  });

  it("labels round times", () => {
    expect(timeTicks({ startSec: 0, spanSec: 8 })).toEqual([0, 2, 4, 6, 8]);
    expect(timeTicks({ startSec: 0.33, spanSec: 0.5 })).toEqual([0.4, 0.5, 0.6, 0.7, 0.8]);
    expect(formatSeconds(2)).toBe("2s");
    expect(formatSeconds(0.25)).toBe("0.25s");
    expect(formatSeconds(75)).toBe("1:15");
  });
});
