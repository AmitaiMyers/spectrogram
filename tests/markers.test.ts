import { describe, expect, it } from "vitest";
import { addMarker, markerTitle, relabelMarker, removeMarker } from "../src/analysis/markers";

describe("markers", () => {
  it("adds in time order, relabels and removes", () => {
    let markers = addMarker([], 5, "b");
    markers = addMarker(markers, 1.5, "a");
    expect(markers.map((m) => m.id)).toEqual(["a", "b"]);
    markers = relabelMarker(markers, "b", "  door slam ");
    expect(markers[1]!.label).toBe("door slam");
    expect(markerTitle(markers, markers[0]!)).toBe("Marker 1");
    expect(markerTitle(markers, markers[1]!)).toBe("door slam");
    expect(removeMarker(markers, "a").map((m) => m.id)).toEqual(["b"]);
  });

  it("rejects bad times and unknown markers", () => {
    expect(() => addMarker([], -1, "x")).toThrow();
    expect(() => relabelMarker([], "x", "y")).toThrow(/not found/);
    expect(() => removeMarker([], "x")).toThrow(/not found/);
  });
});
