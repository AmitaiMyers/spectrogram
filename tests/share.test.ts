import { describe, expect, it } from "vitest";
import { dataUrlToBlob, fileExtension, safeFileName, timestampName } from "../src/ui/share";

describe("sharing helpers", () => {
  it("maps audio types to file extensions", () => {
    expect(fileExtension("audio/wav")).toBe("wav");
    expect(fileExtension("audio/webm;codecs=opus")).toBe("webm");
    expect(fileExtension("audio/x-m4a")).toBe("m4a");
    expect(() => fileExtension("video/quicktime")).toThrow();
  });

  it("cleans file names", () => {
    expect(safeFileName('  Bird: "song" / 1  ')).toBe("Bird song 1");
    expect(() => safeFileName("///")).toThrow();
  });

  it("names files by date and time", () => {
    expect(timestampName(new Date(2026, 11, 20, 9, 5, 7).getTime())).toBe("2026-12-20 09-05-07");
  });

  it("turns a data URL into a blob", async () => {
    const blob = dataUrlToBlob("data:image/png;base64,AAEC");
    expect(blob.type).toBe("image/png");
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([0, 1, 2]);
  });
});
