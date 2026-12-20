import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { EMPTY_DETAILS, RecordingStore, displayName, type Recording } from "../src/storage/recordings";

function recording(id: string, createdAt: number): Recording {
  return {
    ...EMPTY_DETAILS,
    id,
    createdAt,
    durationSeconds: 1.5,
    sampleRate: 48_000,
    mimeType: "audio/wav",
    audio: new Blob([new Uint8Array([1, 2, 3])], { type: "audio/wav" }),
  };
}

describe("RecordingStore", () => {
  it("saves, lists newest first, loads, updates and deletes recordings", async () => {
    const store = await RecordingStore.open(new IDBFactory());
    await store.save(recording("a", 1));
    await store.save(recording("b", 2));

    const list = await store.list();
    expect(list.map((r) => r.id)).toEqual(["b", "a"]);
    expect("audio" in list[0]!).toBe(false);
    expect((await store.get("a")).audio.size).toBe(3);

    const updated = await store.update("a", { name: "Kettle", tags: ["kitchen"], favorite: true });
    expect(updated.name).toBe("Kettle");
    expect((await store.get("a")).tags).toEqual(["kitchen"]);
    expect((await store.get("a")).audio.size).toBe(3);
    await expect(store.update("missing", { name: "x" })).rejects.toThrow(/not found/);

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

  it("adds the new detail fields to recordings saved by the first version", async () => {
    const factory = new IDBFactory();
    const legacy = await new Promise<IDBDatabase>((resolve) => {
      const request = factory.open("spectrogram", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("recordings", { keyPath: "id" }).createIndex("createdAt", "createdAt");
      request.onsuccess = () => resolve(request.result);
    });
    const { name: _n, notes: _no, tags: _t, favorite: _f, markers: _m, ...old } = recording("old", 5);
    await new Promise<void>((resolve) => {
      const transaction = legacy.transaction("recordings", "readwrite");
      transaction.objectStore("recordings").add(old);
      transaction.oncomplete = () => resolve();
    });
    legacy.close();

    const store = await RecordingStore.open(factory);
    const migrated = await store.get("old");
    expect(migrated).toMatchObject(EMPTY_DETAILS);
    expect(migrated.durationSeconds).toBe(1.5);
  });

  it("shows the date when a recording has no name", () => {
    expect(displayName({ name: null, createdAt: 7 }, (t) => `date ${t}`)).toBe("date 7");
    expect(displayName({ name: "Birds", createdAt: 7 }, () => "unused")).toBe("Birds");
  });
});
