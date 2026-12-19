/** Recordings saved on the phone, in the browser's IndexedDB. */

export interface Recording {
  id: string;
  createdAt: number;
  durationSeconds: number;
  sampleRate: number;
  mimeType: string;
  audio: Blob;
}

export type RecordingSummary = Omit<Recording, "audio">;

const DATABASE_NAME = "spectrogram";
const DATABASE_VERSION = 1;
const STORE = "recordings";

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export class RecordingStore {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(factory: IDBFactory = indexedDB): Promise<RecordingStore> {
    const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "id" }).createIndex("createdAt", "createdAt");
    };
    return new RecordingStore(await promisify(request));
  }

  async save(recording: Recording): Promise<void> {
    if (recording.audio.size === 0) throw new Error("Refusing to save an empty recording");
    const transaction = this.db.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).add(recording);
    await transactionDone(transaction);
  }

  async get(id: string): Promise<Recording> {
    const recording = await promisify<Recording | undefined>(
      this.db.transaction(STORE).objectStore(STORE).get(id),
    );
    if (recording === undefined) throw new Error(`Recording ${id} not found`);
    return recording;
  }

  /** Newest first, without the audio data. */
  async list(): Promise<RecordingSummary[]> {
    const all = await promisify<Recording[]>(this.db.transaction(STORE).objectStore(STORE).index("createdAt").getAll());
    return all.reverse().map(({ audio: _audio, ...summary }) => summary);
  }

  async delete(id: string): Promise<void> {
    const transaction = this.db.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).delete(id);
    await transactionDone(transaction);
  }
}
