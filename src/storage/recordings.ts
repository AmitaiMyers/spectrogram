/** Recordings saved on the phone, in the browser's IndexedDB. */

export interface Marker {
  id: string;
  timeSec: number;
  label: string;
}

/** What the user can edit about a recording. */
export interface RecordingDetails {
  /** null = no name given; the app shows the date instead. */
  name: string | null;
  notes: string;
  tags: string[];
  favorite: boolean;
  markers: Marker[];
}

export interface Recording extends RecordingDetails {
  id: string;
  createdAt: number;
  durationSeconds: number;
  sampleRate: number;
  mimeType: string;
  audio: Blob;
}

export type RecordingSummary = Omit<Recording, "audio">;

export const EMPTY_DETAILS: RecordingDetails = { name: null, notes: "", tags: [], favorite: false, markers: [] };

const DATABASE_NAME = "spectrogram";
/** 1: recordings. 2: name, notes, tags, favorite and markers on every recording. */
const DATABASE_VERSION = 2;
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

function upgrade(request: IDBOpenDBRequest, oldVersion: number): void {
  const db = request.result;
  if (oldVersion < 1) db.createObjectStore(STORE, { keyPath: "id" }).createIndex("createdAt", "createdAt");
  if (oldVersion < 2 && oldVersion >= 1) {
    const store = request.transaction!.objectStore(STORE);
    store.openCursor().onsuccess = (event) => {
      const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result;
      if (cursor === null) return;
      cursor.update({ ...EMPTY_DETAILS, ...cursor.value });
      cursor.continue();
    };
  }
}

export class RecordingStore {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(factory: IDBFactory = indexedDB): Promise<RecordingStore> {
    const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = (event) => upgrade(request, event.oldVersion);
    return new RecordingStore(await promisify(request));
  }

  async save(recording: Recording): Promise<void> {
    if (recording.audio.size === 0) throw new Error("Refusing to save an empty recording");
    const transaction = this.db.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).add(recording);
    await transactionDone(transaction);
  }

  async get(id: string): Promise<Recording> {
    const recording = await promisify<Recording | undefined>(this.db.transaction(STORE).objectStore(STORE).get(id));
    if (recording === undefined) throw new Error(`Recording ${id} not found`);
    return recording;
  }

  /** Newest first, without the audio data. */
  async list(): Promise<RecordingSummary[]> {
    const all = await promisify<Recording[]>(this.db.transaction(STORE).objectStore(STORE).index("createdAt").getAll());
    return all.reverse().map(({ audio: _audio, ...summary }) => summary);
  }

  /** Changes the editable details of a recording and returns the updated summary. */
  async update(id: string, details: Partial<RecordingDetails>): Promise<RecordingSummary> {
    const transaction = this.db.transaction(STORE, "readwrite");
    const store = transaction.objectStore(STORE);
    const current = await promisify<Recording | undefined>(store.get(id));
    if (current === undefined) throw new Error(`Recording ${id} not found`);
    const updated = { ...current, ...details };
    store.put(updated);
    await transactionDone(transaction);
    const { audio: _audio, ...summary } = updated;
    return summary;
  }

  async delete(id: string): Promise<void> {
    const transaction = this.db.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).delete(id);
    await transactionDone(transaction);
  }
}

/** The name to show: the user's name, or the recording date. */
export function displayName(recording: Pick<RecordingSummary, "name" | "createdAt">, formatDate: (timestamp: number) => string): string {
  return recording.name ?? formatDate(recording.createdAt);
}
