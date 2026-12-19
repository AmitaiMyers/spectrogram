import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { RecordingStore, type Recording } from "../src/storage/recordings";

function recording(id: string, createdAt: number): Recording {
  return {
    id,
    createdAt,
    durationSeconds: 1.5,
    sampleRate: 48_000,
    mimeType: "audio/wav",
    audio: new Blob([new Uint8Array([1, 2, 3])], { type: "audio/wav" }),
  };
}

describe("RecordingStore", () => {
  it("saves, lists newest first, loads and deletes recordings", async () => {
    const store = await RecordingStore.open(new IDBFactory());
    await store.save(recording("a", 1));
    await store.save(recording("b", 2));

    const list = await store.list();
    expect(list.map((r) => r.id)).toEqual(["b", "a"]);
    expect("audio" in list[0]!).toBe(false);

    const loaded = await store.get("a");
    expect(loaded.audio.size).toBe(3);

    await store.delete("a");
    expect((await store.list()).map((r) => r.id)).toEqual(["b"]);
    await expect(store.get("a")).rejects.toThrow(/not found/);
  });

  it("refuses empty audio and duplicate ids", async () => {
    const store = await RecordingStore.open(new IDBFactory());
    await expect(store.save({ ...recording("x", 1), audio: new Blob([]) })).rejects.toThrow(/empty/);
    await store.save(recording("y", 1));
    await expect(store.save(recording("y", 2))).rejects.toThrow();
  });
});
