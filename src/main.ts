import "./styles.css";
import { registerSW } from "virtual:pwa-register";
import { analyzeSamples, audioBufferToMono, canAnalyze, decodeRecording } from "./audio/analyzeRecording";
import { appAudioContext, startMicCapture, tapRunningContext, type MicCapture } from "./audio/micCapture";
import {
  hopSize,
  loudnessWindow,
  parseStoredSettings,
  resolution,
  sameAnalysis,
  serializeSettings,
  validateSettings,
  type Settings,
} from "./audio/settings";
import { StreamingStft } from "./audio/stft";
import { encodeWav } from "./audio/wav";
import { buildColormap } from "./render/colormap";
import { MaxPooler, levelToDb, quantizeDb } from "./render/levels";
import { binForFrequency, harmonicsInView, positionOfFrequency } from "./render/cursor";
import { formatNote } from "./audio/music";
import { drawOverlay } from "./render/overlay";
import { displayMaxFrequency } from "./render/scale";
import { QUICK_RANGES, clampView, matchingQuickRange, quickRangeView, type FrequencyView } from "./render/zoom";
import { WebGLSpectrogram } from "./render/webglSpectrogram";
import { EMPTY_DETAILS, RecordingStore, displayName, type RecordingSummary } from "./storage/recordings";
import { composeSpectrogramImage } from "./render/exportImage";
import { baseName, dataUrlToBlob, fileExtension, mimeTypeForFile, safeFileName, shareFiles, timestampName } from "./ui/share";
import { describeView, formatClock, formatDuration, formatRange, formatRecordedAt, zoomDetailHint } from "./ui/format";
import { createSettingsPanel } from "./ui/settingsPanel";
import { attachViewGestures } from "./ui/viewGestures";
import { COLUMNS_PER_SECOND, clampTime, followPlayhead, formatSeconds, initialTime, type TimeWindow } from "./render/timeView";

registerSW({ immediate: true });

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Element #${id} is missing or not a ${type.name}`);
  return found;
}

const ui = {
  view: element("view", HTMLElement),
  spectrogram: element("spectrogram", HTMLCanvasElement),
  overlay: element("overlay", HTMLCanvasElement),
  placeholder: element("placeholder", HTMLParagraphElement),
  busy: element("busy", HTMLDivElement),
  viewTitle: element("view-title", HTMLHeadingElement),
  readout: element("readout", HTMLParagraphElement),
  timeReadout: element("time-readout", HTMLParagraphElement),
  savedActions: element("saved-actions", HTMLDivElement),
  shareAudio: element("share-audio", HTMLButtonElement),
  shareImage: element("share-image", HTMLButtonElement),
  importButton: element("import", HTMLButtonElement),
  importFile: element("import-file", HTMLInputElement),
  cursorCard: element("cursor-card", HTMLDivElement),
  cursorText: element("cursor-text", HTMLParagraphElement),
  cursorClose: element("cursor-close", HTMLButtonElement),
  zoomHint: element("zoom-hint", HTMLParagraphElement),
  ranges: element("ranges", HTMLDivElement),
  statusChip: element("status-chip", HTMLSpanElement),
  record: element("record", HTMLButtonElement),
  play: element("play", HTMLButtonElement),
  playLabel: element("play-label", HTMLSpanElement),
  toast: element("toast", HTMLDivElement),
  installHint: element("install-hint", HTMLParagraphElement),
  emptyList: element("empty-list", HTMLParagraphElement),
  recordings: element("recordings", HTMLUListElement),
};

// ---------- Feedback ----------

let toastTimer: number | null = null;

function showToast(message: string, tone: "success" | "error"): void {
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = null;
  ui.toast.textContent = message;
  ui.toast.dataset.tone = tone;
  ui.toast.hidden = false;
  // Errors stay until tapped so they are not missed; success messages fade on their own.
  if (tone === "success") toastTimer = window.setTimeout(() => (ui.toast.hidden = true), 3000);
}
ui.toast.addEventListener("click", () => (ui.toast.hidden = true));

window.addEventListener("error", (event) => onFailure(event.message));
window.addEventListener("unhandledrejection", (event) => onFailure(String(event.reason)));

// ---------- State ----------

const SETTINGS_KEY = "spectrogramSettings";
/**
 * GPU memory allowed for a saved recording's spectrogram. Recordings that fit keep one
 * column per analysis frame; only longer ones have neighbouring frames merged.
 */
const MAX_SAVED_LEVEL_BYTES = 32 * 1024 * 1024;

const context = appAudioContext();
const deviceRate = context.sampleRate;
const renderer = new WebGLSpectrogram(ui.spectrogram, buildColormap());
const store = await RecordingStore.open();
let settings: Settings = parseStoredSettings(localStorage.getItem(SETTINGS_KEY));

interface LiveScreen {
  kind: "live";
  capture: MicCapture;
  stft: StreamingStft;
  startedAt: number;
}
interface SavedScreen {
  kind: "saved";
  recording: RecordingSummary;
  /** The stored audio file, as recorded or imported, for sharing. */
  audio: Blob;
  samples: Float32Array<ArrayBuffer>;
  sampleRate: number;
  /** Recording time per image column, or null when the recording is shorter than one analysis window. */
  secondsPerColumn: number | null;
  /** The visible stretch of the recording. */
  time: TimeWindow;
}
type Screen = { kind: "empty" } | LiveScreen | SavedScreen;

let screen: Screen = { kind: "empty" };
/** True while a tap's work (starting, saving, opening) is running. */
let pending = false;
let analyzing = false;
let playback: { source: AudioBufferSourceNode; startedAt: number } | null = null;

/**
 * The measuring cursor. On a saved recording it sticks to a moment in time; on the live
 * view it stays at one place on screen and reads whatever scrolls under it.
 */
interface Cursor {
  frequencyHz: number;
  timeSec: number | null;
  liveX: number | null;
}
let cursor: Cursor | null = null;

function onFailure(message: string): void {
  pending = false;
  analyzing = false;
  showToast(message, "error");
  syncControls();
}

// ---------- Drawing ----------

let renderRequested = false;

function requestRender(): void {
  if (renderRequested) return;
  renderRequested = true;
  requestAnimationFrame(() => {
    renderRequested = false;
    render();
    if (playback !== null) requestRender();
  });
}

function rateOnScreen(): number {
  if (screen.kind === "saved") return screen.sampleRate;
  return deviceRate;
}

function durationOf(saved: SavedScreen): number {
  return saved.samples.length / saved.sampleRate;
}

function viewWidth(): number {
  return Math.max(1, ui.view.clientWidth);
}

/** Where the playhead is in the visible window (0..1), or null when not playing or off screen. */
function playheadPosition(saved: SavedScreen): number | null {
  if (playback === null) return null;
  const position = (context.currentTime - playback.startedAt - saved.time.startSec) / saved.time.spanSec;
  return position >= 0 && position <= 1 ? position : null;
}

/** Columns to draw across the view: the whole ring while live, the time window when saved. */
function visibleColumns(): { firstColumn: number; visibleColumns: number } {
  if (screen.kind === "live") return { firstColumn: 0, visibleColumns: renderer.columnCount };
  if (screen.kind === "saved" && screen.secondsPerColumn !== null) {
    return { firstColumn: screen.time.startSec / screen.secondsPerColumn, visibleColumns: screen.time.spanSec / screen.secondsPerColumn };
  }
  throw new Error("Nothing drawn on screen");
}

/** The highest frequency the current analysis can show, and the visible window inside it. */
function currentView(): { view: FrequencyView; limitHz: number } {
  const limitHz = displayMaxFrequency(resolution(settings.analysis, rateOnScreen()).analysisRate);
  return { view: clampView(settings.display.view, limitHz), limitHz };
}

function setView(view: FrequencyView): void {
  applySettings({ ...settings, display: { ...settings.display, view } });
}

function render(): void {
  const { analysisRate, hzPerBin, windowMs } = resolution(settings.analysis, rateOnScreen());
  const { view, limitHz } = currentView();
  ui.readout.textContent = describeView({ analysisRate, view, hzPerBin, windowMs });
  const hint = zoomDetailHint(view, hzPerBin);
  ui.zoomHint.hidden = hint === null;
  ui.zoomHint.textContent = hint;
  const rangeId = matchingQuickRange(view, limitHz);
  for (const button of rangeButtons) button.setAttribute("aria-pressed", String(button.dataset.range === rangeId));
  ui.busy.hidden = !analyzing;
  syncControls();

  const saved = screen.kind === "saved" ? screen : null;
  if (saved !== null) {
    const durationSec = durationOf(saved);
    if (playback !== null) saved.time = followPlayhead(saved.time, context.currentTime - playback.startedAt, durationSec, viewWidth());
    saved.time = clampTime(saved.time, durationSec, viewWidth());
    const end = Math.min(saved.time.startSec + saved.time.spanSec, durationSec);
    ui.timeReadout.textContent = `${formatSeconds(saved.time.startSec)} to ${formatSeconds(end)} of ${formatSeconds(durationSec)} · drag sideways to scroll`;
  }
  ui.timeReadout.hidden = saved === null;
  ui.savedActions.hidden = saved === null;
  ui.shareImage.disabled = saved === null || saved.secondsPerColumn === null || analyzing;

  const drawn = screen.kind === "live" || (saved !== null && saved.secondsPerColumn !== null);
  ui.placeholder.hidden = drawn;
  if (!drawn) {
    ui.overlay.getContext("2d")!.clearRect(0, 0, ui.overlay.width, ui.overlay.height);
    ui.cursorCard.hidden = true;
    return;
  }
  renderer.fitToDisplay();
  renderer.draw({
    minFrequency: view.minHz,
    maxFrequency: view.maxHz,
    nyquist: analysisRate / 2,
    ...loudnessWindow(settings.display),
    ...visibleColumns(),
  });
  drawOverlay(ui.overlay, {
    view,
    playhead: saved === null ? null : playheadPosition(saved),
    time: saved === null ? null : { window: saved.time, durationSec: durationOf(saved) },
    cursor: cursorOnScreen(view),
  });
  ui.view.setAttribute("aria-label", `Spectrogram, ${ui.viewTitle.textContent}, ${formatRange(view)}`);
  renderCursorCard(view, analysisRate / 2);
}

function syncControls(): void {
  const live = screen.kind === "live";
  ui.record.dataset.state = pending ? "busy" : live ? "recording" : "idle";
  ui.record.disabled = pending;
  ui.record.setAttribute("aria-label", live ? "Stop recording" : "Start recording");
  ui.play.disabled = pending || screen.kind !== "saved";
  ui.play.dataset.playing = String(playback !== null);
  ui.playLabel.textContent = playback === null ? "Play" : "Stop";

  if (screen.kind === "live") {
    ui.statusChip.dataset.tone = "recording";
    ui.statusChip.textContent = formatClock((performance.now() - screen.startedAt) / 1000);
  } else if (playback !== null) {
    ui.statusChip.dataset.tone = "playing";
    ui.statusChip.textContent = "Playing";
  } else {
    ui.statusChip.dataset.tone = "idle";
    ui.statusChip.textContent = analyzing ? "Analyzing" : "Ready";
  }
}

/** Lets the browser paint (e.g. the "Analyzing…" overlay) before heavy work blocks it. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// ---------- Measuring cursor ----------

/** Cursor x (0..1 across the view), or null when its moment is scrolled off screen. */
function cursorX(at: Cursor): number | null {
  if (at.liveX !== null) return at.liveX;
  if (screen.kind !== "saved" || at.timeSec === null) return null;
  const x = (at.timeSec - screen.time.startSec) / screen.time.spanSec;
  return x >= 0 && x <= 1 ? x : null;
}

function cursorOnScreen(view: FrequencyView): { x: number; y: number; harmonics: { multiple: number; y: number }[] } | null {
  if (cursor === null) return null;
  const x = cursorX(cursor);
  const y = positionOfFrequency(cursor.frequencyHz, view);
  if (x === null || y < 0 || y > 1) return null;
  const harmonics = harmonicsInView(cursor.frequencyHz, view).map((h) => ({ multiple: h.multiple, y: positionOfFrequency(h.frequency, view) }));
  return { x, y, harmonics };
}

/** Stored loudness under the cursor, in dBFS, or null where there is no data. */
function cursorLevelDb(at: Cursor, x: number, nyquist: number): number | null {
  const { firstColumn, visibleColumns: span } = visibleColumns();
  const column = Math.floor(firstColumn + x * span);
  const level = renderer.levelAt(column, binForFrequency(at.frequencyHz, nyquist, settings.analysis.fftSize / 2));
  return level === null ? null : levelToDb(level);
}

function renderCursorCard(view: FrequencyView, nyquist: number): void {
  const onScreen = cursorOnScreen(view);
  ui.cursorCard.hidden = cursor === null || onScreen === null;
  if (cursor === null || onScreen === null) return;
  const level = cursorLevelDb(cursor, onScreen.x, nyquist);
  const levelText = level === null ? "no data" : `${Math.round(level)} dBFS`;
  const when = cursor.timeSec === null ? "live" : formatSeconds(cursor.timeSec);
  ui.cursorText.textContent = `${Math.round(cursor.frequencyHz).toLocaleString()} Hz · ${formatNote(cursor.frequencyHz)}\n${levelText} · ${when}`;
  ui.cursorCard.setAttribute("aria-label", `Measuring: ${ui.cursorText.textContent}`);
  // Keep the card beside the crosshair, flipping sides near the edges.
  const width = ui.view.clientWidth;
  const height = ui.view.clientHeight;
  const cardWidth = ui.cursorCard.offsetWidth;
  const cardHeight = ui.cursorCard.offsetHeight;
  const px = onScreen.x * width;
  const py = (1 - onScreen.y) * height;
  ui.cursorCard.style.left = `${px + 12 + cardWidth > width ? Math.max(px - 12 - cardWidth, 4) : px + 12}px`;
  ui.cursorCard.style.top = `${py + 12 + cardHeight > height ? Math.max(py - 12 - cardHeight, 4) : py + 12}px`;
}

function placeCursor(x: number, y: number): void {
  const drawn = screen.kind === "live" || (screen.kind === "saved" && screen.secondsPerColumn !== null);
  if (!drawn) return;
  const frequencyHz = currentView().view.minHz + y * (currentView().view.maxHz - currentView().view.minHz);
  cursor =
    screen.kind === "saved"
      ? { frequencyHz, timeSec: screen.time.startSec + x * screen.time.spanSec, liveX: null }
      : { frequencyHz, timeSec: null, liveX: x };
  requestRender();
}

ui.cursorClose.addEventListener("click", () => {
  cursor = null;
  requestRender();
});

// ---------- Live recording ----------

function startLiveAnalysis(): StreamingStft {
  const bins = settings.analysis.fftSize / 2;
  const secondsPerFrame = hopSize(settings.analysis) / (deviceRate / settings.analysis.decimation);
  renderer.startLive(Math.max(1, Math.round(ui.spectrogram.clientWidth)), bins);
  const frameLevels = new Uint8Array(bins);
  const pooler = new MaxPooler(bins, (levels) => renderer.pushColumn(levels));
  return new StreamingStft(settings.analysis, deviceRate, (spectrumDb, frameIndex) => {
    pooler.add(quantizeDb(spectrumDb, frameLevels), Math.floor(frameIndex * secondsPerFrame * COLUMNS_PER_SECOND));
  });
}

async function startRecording(): Promise<void> {
  stopPlayback();
  pending = true;
  syncControls();
  const running = await tapRunningContext();
  const capture = await startMicCapture(running, (samples) => {
    if (screen.kind !== "live") return;
    screen.stft.push(samples);
    requestRender();
  });
  screen = { kind: "live", capture, stft: startLiveAnalysis(), startedAt: performance.now() };
  cursor = null;
  pending = false;
  ui.viewTitle.textContent = "Live view";
  markSelected(null);
  render();
}

async function stopRecording(): Promise<void> {
  if (screen.kind !== "live") throw new Error("Not recording");
  const samples = screen.capture.stop();
  screen = { kind: "empty" };
  if (!canAnalyze(samples.length, settings.analysis)) {
    ui.viewTitle.textContent = "Live view";
    showToast("Too short to keep. Record a little longer.", "error");
    render();
    return;
  }
  pending = true;
  render();
  const recording: RecordingSummary = {
    ...EMPTY_DETAILS,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    durationSeconds: samples.length / deviceRate,
    sampleRate: deviceRate,
    mimeType: "audio/wav",
  };
  const audio = encodeWav(samples, deviceRate);
  await store.save({ ...recording, audio });
  await navigator.storage.persist();
  await refreshList();
  pending = false;
  showToast("Saved on this phone", "success");
  await showSaved(recording, audio, samples, deviceRate);
}

// ---------- Saved recordings ----------

async function analyzeSaved(): Promise<void> {
  if (screen.kind !== "saved") throw new Error("No saved recording on screen");
  const shown = screen;
  analyzing = true;
  render();
  await nextPaint();
  if (canAnalyze(shown.samples.length, settings.analysis)) {
    const bins = settings.analysis.fftSize / 2;
    const maxColumns = Math.min(renderer.maxTextureSize, Math.floor(MAX_SAVED_LEVEL_BYTES / bins));
    const image = analyzeSamples(shown.samples, shown.sampleRate, settings.analysis, maxColumns);
    renderer.showImage(image);
    shown.secondsPerColumn = image.secondsPerColumn;
  } else {
    shown.secondsPerColumn = null;
    ui.placeholder.firstElementChild!.textContent = "This recording is shorter than the window size. Pick a smaller one in Settings.";
  }
  analyzing = false;
  render();
}

function recordingTitle(recording: RecordingSummary): string {
  return displayName(recording, formatRecordedAt);
}

async function showSaved(
  recording: RecordingSummary,
  audio: Blob,
  samples: Float32Array<ArrayBuffer>,
  sampleRate: number,
): Promise<void> {
  const time = initialTime(samples.length / sampleRate, viewWidth());
  screen = { kind: "saved", recording, audio, samples, sampleRate, secondsPerColumn: null, time };
  cursor = null;
  ui.viewTitle.textContent = `${recordingTitle(recording)} · ${formatDuration(recording.durationSeconds)}`;
  markSelected(recording.id);
  await analyzeSaved();
}

async function openRecording(id: string): Promise<void> {
  if (screen.kind === "live" || pending) return;
  stopPlayback();
  pending = true;
  syncControls();
  const running = await tapRunningContext();
  const recording = await store.get(id);
  const buffer = await decodeRecording(running, recording.audio);
  pending = false;
  const { audio, ...summary } = recording;
  await showSaved(summary, audio, audioBufferToMono(buffer), buffer.sampleRate);
}

/**
 * Decodes a picked file, keeps the original file as the recording's audio, and opens it.
 * A file that is not audio is the user's pick, not a bug: it is reported and skipped.
 */
async function importFile(file: File): Promise<boolean> {
  const mimeType = mimeTypeForFile(file.name, file.type);
  const decoded = await context.decodeAudioData(await file.arrayBuffer()).then(
    (buffer) => buffer,
    () => null,
  );
  if (decoded === null) {
    showToast(`"${file.name}" could not be read as audio`, "error");
    return false;
  }
  const buffer = decoded;
  const recording: RecordingSummary = {
    ...EMPTY_DETAILS,
    name: baseName(file.name),
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    durationSeconds: buffer.duration,
    sampleRate: buffer.sampleRate,
    mimeType,
  };
  const audio = new Blob([file], { type: mimeType });
  await store.save({ ...recording, audio });
  await refreshList();
  await showSaved(recording, audio, audioBufferToMono(buffer), buffer.sampleRate);
  return true;
}

async function importFiles(files: File[]): Promise<void> {
  if (screen.kind === "live" || pending) return;
  stopPlayback();
  pending = true;
  syncControls();
  let imported = 0;
  for (const file of files) if (await importFile(file)) imported++;
  pending = false;
  if (imported > 0) {
    await navigator.storage.persist();
    if (imported === files.length) showToast(imported === 1 ? "Imported" : `Imported ${imported} files`, "success");
  }
  render();
}

ui.importButton.addEventListener("click", () => ui.importFile.click());
ui.importFile.addEventListener("change", () => {
  const files = [...ui.importFile.files!];
  ui.importFile.value = "";
  void importFiles(files);
});

async function deleteRecording(id: string): Promise<void> {
  if (!confirm("Delete this recording? This can't be undone.")) return;
  if (screen.kind === "saved" && screen.recording.id === id) {
    stopPlayback();
    screen = { kind: "empty" };
    ui.viewTitle.textContent = "Live view";
    render();
  }
  await store.delete(id);
  await refreshList();
}

function markSelected(id: string | null): void {
  for (const button of ui.recordings.querySelectorAll<HTMLButtonElement>(".row-button")) {
    button.setAttribute("aria-current", String(button.dataset.id === id));
  }
}

async function refreshList(): Promise<void> {
  const recordings = await store.list();
  ui.emptyList.hidden = recordings.length > 0;
  ui.recordings.replaceChildren(
    ...recordings.map((recording) => {
      const item = document.createElement("li");
      const open = document.createElement("button");
      open.type = "button";
      open.className = "row-button";
      open.dataset.id = recording.id;
      open.append(
        Object.assign(document.createElement("span"), { textContent: recordingTitle(recording) }),
        Object.assign(document.createElement("span"), {
          className: "duration",
          textContent: formatDuration(recording.durationSeconds),
        }),
      );
      open.addEventListener("click", () => void openRecording(recording.id));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "delete-button";
      remove.textContent = "✕";
      remove.setAttribute("aria-label", `Delete recording ${recordingTitle(recording)}`);
      remove.addEventListener("click", () => void deleteRecording(recording.id));
      item.append(open, remove);
      return item;
    }),
  );
  markSelected(screen.kind === "saved" ? screen.recording.id : null);
}

// ---------- Sharing ----------

function savedOnScreen(): SavedScreen {
  if (screen.kind !== "saved") throw new Error("Open a recording first");
  return screen;
}

function fileBaseName(recording: RecordingSummary): string {
  return safeFileName(recording.name ?? `Spectrogram ${timestampName(recording.createdAt)}`);
}

function shareAudio(): Promise<void> {
  const saved = savedOnScreen();
  const name = `${fileBaseName(saved.recording)}.${fileExtension(saved.audio.type)}`;
  return shareFiles([new File([saved.audio], name, { type: saved.audio.type })], recordingTitle(saved.recording));
}

/** Shares the spectrogram exactly as shown, built without awaiting so the share stays inside the tap. */
function shareImage(): Promise<void> {
  const saved = savedOnScreen();
  render();
  const image = composeSpectrogramImage(
    ui.spectrogram,
    ui.overlay,
    `${recordingTitle(saved.recording)} · ${formatDuration(saved.recording.durationSeconds)}`,
    `${ui.readout.textContent} · ${ui.timeReadout.textContent!.split(" · ")[0]}`,
  );
  const blob = dataUrlToBlob(image.toDataURL("image/png"));
  const file = new File([blob], `${fileBaseName(saved.recording)}.png`, { type: "image/png" });
  return shareFiles([file], recordingTitle(saved.recording));
}

ui.shareAudio.addEventListener("click", () => void shareAudio());
ui.shareImage.addEventListener("click", () => void shareImage());

// ---------- Playback ----------

function stopPlayback(): void {
  if (playback === null) return;
  playback.source.onended = null;
  playback.source.stop();
  playback = null;
  render();
}

async function startPlayback(): Promise<void> {
  if (screen.kind !== "saved") throw new Error("Open a recording before playing");
  const running = await tapRunningContext();
  const buffer = running.createBuffer(1, screen.samples.length, screen.sampleRate);
  buffer.copyToChannel(screen.samples, 0);
  const source = running.createBufferSource();
  source.buffer = buffer;
  source.connect(running.destination);
  source.onended = stopPlayback;
  source.start();
  playback = { source, startedAt: running.currentTime };
  requestRender();
}

// ---------- Settings ----------

function applySettings(next: Settings): void {
  const previous = settings;
  settings = validateSettings(next);
  localStorage.setItem(SETTINGS_KEY, serializeSettings(settings));
  sheet.sync();
  if (sameAnalysis(previous.analysis, settings.analysis)) {
    requestRender();
    return;
  }
  if (screen.kind === "live") {
    screen.stft = startLiveAnalysis();
    requestRender();
  } else if (screen.kind === "saved") {
    void analyzeSaved();
  } else {
    requestRender();
  }
}

const sheet = createSettingsPanel(
  {
    panel: element("settings", HTMLElement),
    openButton: element("open-settings", HTMLButtonElement),
    closeButton: element("close-settings", HTMLButtonElement),
    presets: element("presets", HTMLDivElement),
    presetHint: element("preset-hint", HTMLParagraphElement),
    brightness: element("brightness", HTMLInputElement),
    brightnessValue: element("brightness-value", HTMLOutputElement),
    contrast: element("contrast", HTMLInputElement),
    contrastValue: element("contrast-value", HTMLOutputElement),
    fftSize: element("fft-size", HTMLSelectElement),
    sampleRate: element("sample-rate", HTMLSelectElement),
    windowShape: element("window-shape", HTMLSelectElement),
    overlap: element("overlap", HTMLSelectElement),
    reset: element("reset-settings", HTMLButtonElement),
  },
  deviceRate,
  renderer.maxTextureSize,
  () => settings,
  applySettings,
);

// ---------- Frequency zoom ----------

const rangeButtons = QUICK_RANGES.map((range) => {
  const button = Object.assign(document.createElement("button"), {
    type: "button",
    className: "chip-button",
    textContent: range.label,
  });
  button.dataset.range = range.id;
  button.setAttribute("aria-label", range.ariaLabel);
  button.addEventListener("click", () => setView(quickRangeView(range, currentView().limitHz)));
  return button;
});
ui.ranges.replaceChildren(...rangeButtons);
attachViewGestures(
  ui.view,
  { current: currentView, change: setView },
  {
    current: () =>
      screen.kind === "saved" && screen.secondsPerColumn !== null ? { window: screen.time, durationSec: durationOf(screen) } : null,
    change: (window) => {
      if (screen.kind !== "saved") throw new Error("Time scrolling needs a saved recording");
      screen.time = window;
      requestRender();
    },
    reset: () => {
      if (screen.kind !== "saved") return; // double-tap on the live view only resets frequency
      screen.time = initialTime(durationOf(screen), viewWidth());
      requestRender();
    },
  },
  placeCursor,
);

// ---------- Wiring ----------

ui.record.addEventListener("click", () => void (screen.kind === "live" ? stopRecording() : startRecording()));
ui.play.addEventListener("click", () => void (playback === null ? startPlayback() : stopPlayback()));
new ResizeObserver(() => requestRender()).observe(ui.view);
// Keep the recording timer ticking even in silence.
window.setInterval(() => {
  if (screen.kind === "live") syncControls();
}, 250);

ui.installHint.hidden = window.matchMedia("(display-mode: standalone)").matches;
sheet.sync();
render();
await refreshList();
