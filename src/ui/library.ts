import type { RecordingDetails, RecordingStore, RecordingSummary } from "../storage/recordings";
import { filterRecordings, formatBytes, parseTags } from "./libraryFilter";
import { fileExtension, safeFileName, shareFiles, timestampName } from "./share";

export interface LibraryElements {
  list: HTMLUListElement;
  empty: HTMLParagraphElement;
  search: HTMLInputElement;
  favoritesOnly: HTMLButtonElement;
  storage: HTMLParagraphElement;
  exportAll: HTMLButtonElement;
  dialog: HTMLDialogElement;
  form: HTMLFormElement;
  name: HTMLInputElement;
  notes: HTMLTextAreaElement;
  tags: HTMLInputElement;
  favorite: HTMLInputElement;
  deleteButton: HTMLButtonElement;
}

export interface LibraryActions {
  open(id: string): void;
  /** Called after a recording's details changed, so the open view can update its title. */
  changed(recording: RecordingSummary): void;
  /** Called before a recording is deleted, so the open view can close it. */
  deleting(id: string): void;
  title(recording: RecordingSummary): string;
  duration(seconds: number): string;
}

/** The "Saved on this phone" list: search, favorites, editing details, storage use and export. */
export class Library {
  private recordings: RecordingSummary[] = [];
  private selectedId: string | null = null;
  private editingId: string | null = null;
  /** Files gathered by the first tap on Export all, shared by the second (iPhone needs a fresh tap to share). */
  private exportFiles: File[] | null = null;

  constructor(
    private readonly ui: LibraryElements,
    private readonly store: RecordingStore,
    private readonly actions: LibraryActions,
  ) {
    ui.search.addEventListener("input", () => this.renderList());
    ui.favoritesOnly.addEventListener("click", () => {
      ui.favoritesOnly.setAttribute("aria-pressed", String(ui.favoritesOnly.getAttribute("aria-pressed") !== "true"));
      this.renderList();
    });
    ui.form.addEventListener("submit", (event) => {
      if (event.submitter instanceof HTMLButtonElement && event.submitter.value === "save") void this.saveDetails();
    });
    ui.deleteButton.addEventListener("click", () => void this.deleteEditing());
    ui.exportAll.addEventListener("click", () => void this.exportAll());
  }

  async refresh(): Promise<void> {
    this.recordings = await this.store.list();
    this.exportFiles = null;
    this.renderList();
    await this.renderStorage();
  }

  markSelected(id: string | null): void {
    this.selectedId = id;
    for (const button of this.ui.list.querySelectorAll<HTMLButtonElement>(".row-button")) {
      button.setAttribute("aria-current", String(button.dataset.id === id));
    }
  }

  private renderList(): void {
    const favoritesOnly = this.ui.favoritesOnly.getAttribute("aria-pressed") === "true";
    const shown = filterRecordings(this.recordings, this.ui.search.value, favoritesOnly, (r) => this.actions.title(r));
    this.ui.empty.hidden = shown.length > 0;
    this.ui.empty.textContent =
      this.recordings.length === 0 ? "Your recordings and imported audio files will appear here." : "No recordings match.";
    this.ui.list.replaceChildren(...shown.map((recording) => this.row(recording)));
    this.ui.exportAll.disabled = this.recordings.length === 0;
    this.ui.exportAll.textContent = this.exportFiles === null ? "Export all" : `Share ${this.exportFiles.length} files`;
    this.markSelected(this.selectedId);
  }

  private row(recording: RecordingSummary): HTMLLIElement {
    const title = this.actions.title(recording);
    const item = document.createElement("li");

    const star = Object.assign(document.createElement("button"), { type: "button", className: "star-button", textContent: "★" });
    star.setAttribute("aria-pressed", String(recording.favorite));
    star.setAttribute("aria-label", `Favorite ${title}`);
    star.addEventListener("click", () => void this.update(recording.id, { favorite: !recording.favorite }));

    const open = Object.assign(document.createElement("button"), { type: "button", className: "row-button" });
    open.dataset.id = recording.id;
    const text = Object.assign(document.createElement("span"), { className: "row-text" });
    text.append(Object.assign(document.createElement("span"), { className: "row-title", textContent: title }));
    if (recording.tags.length > 0 || recording.markers.length > 0) {
      const extras = [...recording.tags.map((tag) => `#${tag}`)];
      if (recording.markers.length > 0) extras.push(`${recording.markers.length} marker${recording.markers.length === 1 ? "" : "s"}`);
      text.append(Object.assign(document.createElement("span"), { className: "row-tags", textContent: extras.join(" ") }));
    }
    open.append(text, Object.assign(document.createElement("span"), { className: "duration", textContent: this.actions.duration(recording.durationSeconds) }));
    open.addEventListener("click", () => this.actions.open(recording.id));

    const edit = Object.assign(document.createElement("button"), { type: "button", className: "delete-button", textContent: "⋯" });
    edit.setAttribute("aria-label", `Edit details of ${title}`);
    edit.addEventListener("click", () => this.openEditor(recording));

    item.append(star, open, edit);
    return item;
  }

  private async renderStorage(): Promise<void> {
    const { usage, quota } = await navigator.storage.estimate();
    if (usage === undefined || quota === undefined) throw new Error("This browser does not report storage use");
    const count = this.recordings.length;
    this.ui.storage.textContent = `${count} recording${count === 1 ? "" : "s"} · ${formatBytes(usage)} used of ${formatBytes(quota)}`;
  }

  private openEditor(recording: RecordingSummary): void {
    this.editingId = recording.id;
    this.ui.name.value = recording.name ?? "";
    this.ui.name.placeholder = this.actions.title({ ...recording, name: null });
    this.ui.notes.value = recording.notes;
    this.ui.tags.value = recording.tags.join(", ");
    this.ui.favorite.checked = recording.favorite;
    this.ui.dialog.showModal();
  }

  private async saveDetails(): Promise<void> {
    if (this.editingId === null) throw new Error("No recording is being edited");
    const name = this.ui.name.value.trim();
    await this.update(this.editingId, {
      name: name === "" ? null : name,
      notes: this.ui.notes.value.trim(),
      tags: parseTags(this.ui.tags.value),
      favorite: this.ui.favorite.checked,
    });
  }

  async update(id: string, details: Partial<RecordingDetails>): Promise<void> {
    const updated = await this.store.update(id, details);
    this.actions.changed(updated);
    await this.refresh();
  }

  private async deleteEditing(): Promise<void> {
    if (this.editingId === null) throw new Error("No recording is being edited");
    if (!confirm("Delete this recording? This can't be undone.")) return;
    const id = this.editingId;
    this.ui.dialog.close();
    this.actions.deleting(id);
    await this.store.delete(id);
    await this.refresh();
  }

  /** First tap gathers every file (and a notes file); the next tap shares them all at once. */
  private async exportAll(): Promise<void> {
    if (this.exportFiles !== null) {
      const files = this.exportFiles;
      this.exportFiles = null;
      this.renderList();
      await shareFiles(files, "Spectrogram recordings");
      return;
    }
    this.ui.exportAll.disabled = true;
    this.ui.exportAll.textContent = "Preparing…";
    const files: File[] = [];
    const used = new Set<string>();
    for (const summary of this.recordings) {
      const recording = await this.store.get(summary.id);
      let base = safeFileName(recording.name ?? `Spectrogram ${timestampName(recording.createdAt)}`);
      while (used.has(base)) base = `${base} (2)`;
      used.add(base);
      files.push(new File([recording.audio], `${base}.${fileExtension(recording.audio.type)}`, { type: recording.audio.type }));
    }
    const catalogue = this.recordings.map(({ id: _id, ...details }) => details);
    files.push(new File([JSON.stringify(catalogue, null, 2)], "Spectrogram library.json", { type: "application/json" }));
    this.exportFiles = files;
    this.renderList();
  }
}
