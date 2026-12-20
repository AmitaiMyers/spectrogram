import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Every element the app looks up by id must exist in index.html, or the app stops at start-up. */
describe("page markup", () => {
  it("has every element main.ts asks for", () => {
    const html = readFileSync("index.html", "utf8");
    const main = readFileSync("src/main.ts", "utf8");
    const ids = [...main.matchAll(/element\("([\w-]+)"/g)].map((match) => match[1]!);
    expect(ids.length).toBeGreaterThan(10);
    const missing = ids.filter((id) => !html.includes(`id="${id}"`));
    expect(missing).toEqual([]);
  });
});
