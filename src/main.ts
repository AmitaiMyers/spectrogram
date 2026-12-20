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
import { addMarker, markerTitle, relabelMarker, removeMarker } from "./analysis/markers";
import type { Marker } from "./storage/recordings";
import { MAX_REFERENCE_POINTS, SpectrumAverager, compareTraces, downsampleTrace, type Reference, type TracePoint } from "./analysis/compare";
import { loadReferences, saveReferences } from "./storage/references";
import { LevelMeter, METER_FLOOR_DB, dominantFrequency } from "./audio/levelMeter";
import { isUsableSelection, normalizeSelection, selectionStats, type Selection, type SelectionStats } from "./analysis/selection";
import { connectBand, renderSelection } from "./audio/bandAudio";
import { drawSpectrumChart } from "./render/spectrumChart";
import type { SpectrogramImage } from "./render/levels";
import { formatHz } from "./render/scale";
import { drawOverlay } from "./render/overlay";
import { displayMaxFrequency } from "./render/scale";
import { QUICK_RANGES, clampView, matchingQuickRange, quickRangeView, type FrequencyView } from "./render/zoom";
import { WebGLSpectrogram } from "./render/webglSpectrogram";
import { EMPTY_DETAILS, RecordingStore, displayName, type RecordingSummary } from "./storage/recordings";
import { composeSpectrogramImage } from "./render/exportImage";
import { baseName, dataUrlToBlob, fileExtension, mimeTypeForFile, safeFileName, shareFiles, timestampName } from "./ui/share";
import { describeView, formatClock, formatDuration, formatRange, formatRecordedAt, zoomDetailHint } from "./ui/format";
import { createSettingsPanel } from "./ui/settingsPanel";
import { Library } from "./ui/library";
import { attachViewGestures } from "./ui/viewGestures";
import { MIN_EVENT_SCORE, describeLabel, groupEvents, topLabel, type SoundEvent } from "./analysis/soundEvents";
import { CLASSIFIER_WINDOW_SEC, SoundClassifier } from "./audio/soundClassifier";
import { RecentSamples } from "./audio/recentSamples";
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
  busyText: element("busy-text", HTMLSpanElement),
  identifySaved: element("identify-saved", HTMLButtonElement),
  identifyLive: element("identify-live", HTMLButtonElement),
  meterSound: element("meter-sound", HTMLSpanElement),
  soundsPanel: element("sounds-panel", HTMLElement),
  soundsNote: element("sounds-note", HTMLParagraphElement),
  soundsClear: element("sounds-clear", HTMLButtonElement),
  soundList: element("sound-list", HTMLOListElement),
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
  selectMode: element("select-mode", HTMLButtonElement),
  selectionPanel: element("selection-panel", HTMLDivElement),
  selectionStats: element("selection-stats", HTMLParagraphElement),
  selectionChart: element("selection-chart", HTMLCanvasElement),
  selectionLoop: element("selection-loop", HTMLButtonElement),
  selectionExport: element("selection-export", HTMLButtonElement),
  selectionClear: element("selection-clear", HTMLButtonElement),
  zoomHint: element("zoom-hint", HTMLParagraphElement),
  ranges: element("ranges", HTMLDivElement),
  noteGrid: element("note-grid", HTMLButtonElement),
  liveMeter: element("live-meter", HTMLDivElement),
  meterClock: element("meter-clock", HTMLSpanElement),
  meterClip: element("meter-clip", HTMLSpanElement),
  meterDominant: element("meter-dominant", HTMLSpanElement),
  meterBar: element("meter-bar", HTMLDivElement),
  meterRms: element("meter-rms", HTMLDivElement),
  meterPeak: element("meter-peak", HTMLDivElement),
  meterHold: element("meter-hold", HTMLDivElement),
  meterText: element("meter-text", HTMLParagraphElement),
  markLive: element("mark-live", HTMLButtonElement),
  markSaved: element("mark-saved", HTMLButtonElement),
  markerList: element("marker-list", HTMLOListElement),
  compareToggle: element("compare-toggle", HTMLButtonElement),
  comparePanel: element("compare-panel", HTMLDivElement),
  compareWith: element("compare-with", HTMLSelectElement),
  compareChart: element("compare-chart", HTMLCanvasElement),
  compareSummary: element("compare-summary", HTMLParagraphElement),
  pinReference: element("pin-reference", HTMLButtonElement),
  removeReference: element("remove-reference", HTMLButtonElement),
  statusChip: element("status-chip", HTMLSpanElement),
  record: element("record", HTMLButtonElement),
  play: element("play", HTMLButtonElement),
  playLabel: element("play-label", HTMLSpanElement),
  toast: element("toast", HTMLDivElement),
  installHint: element("install-hint", HTMLParagraphElement),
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
  meter: LevelMeter;
  /** Markers dropped while recording, saved with the recording. */
  markers: Marker[];
  /** About a second of recent spectra averaged, for comparing live sound. */
  average: SpectrumAverager;
  /** Loudest frequency in the newest frame. */
  dominant: { frequencyHz: number; db: number } | null;
  /** The last classifier window's worth of audio, for naming what is heard now. */
  recent: RecentSamples;
  /** When the live sound was last named (performance.now() ms). */
  namedAt: number;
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
  /** The analysed spectrogram, for reading statistics; null when too short to analyse. */
  image: SpectrogramImage | null;
  /** A box drawn in select mode, and its band-filtered audio once rendered (for sharing). */
  selection: Selection | null;
  selectionClip: Blob | null;
  /** The visible stretch of the recording. */
  time: TimeWindow;
  /** Sounds the classifier named, or null before "Identify sounds" (or after Hide). */
  sounds: SoundEvent[] | null;
}
type Screen = { kind: "empty" } | LiveScreen | SavedScreen;

let screen: Screen = { kind: "empty" };
/** True while a tap's work (starting, saving, opening) is running. */
let pending = false;
let analyzing = false;
/** What the busy overlay says while `analyzing`. */
let busyText = "Analyzing…";
interface Playback {
  source: AudioBufferSourceNode;
  startedAt: number;
  /** Where in the recording playback started. */
  offsetSec: number;
  /** Set while looping a selection: playback repeats this stretch. */
  loop: { startSec: number; endSec: number } | null;
}
let playback: Playback | null = null;
let selectMode = false;

/** Seconds into the recording that playback has reached. */
function playTime(active: Playback): number {
  const elapsed = context.currentTime - active.startedAt;
  if (active.loop === null) return active.offsetSec + elapsed;
  return active.loop.startSec + (elapsed % (active.loop.endSec - active.loop.startSec));
}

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
  // Redraw so a busy overlay left by the failed work goes away.
  requestRender();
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
  const position = (playTime(playback) - saved.time.startSec) / saved.time.spanSec;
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
  ui.noteGrid.setAttribute("aria-pressed", String(settings.display.noteGrid));
  ui.busy.hidden = !analyzing;
  ui.busyText.textContent = busyText;
  syncControls();
  renderMeter(screen.kind === "live" ? screen : null);

  const saved = screen.kind === "saved" ? screen : null;
  if (saved !== null) {
    const durationSec = durationOf(saved);
    if (playback !== null) saved.time = followPlayhead(saved.time, playTime(playback), durationSec, viewWidth());
    saved.time = clampTime(saved.time, durationSec, viewWidth());
    const end = Math.min(saved.time.startSec + saved.time.spanSec, durationSec);
    ui.timeReadout.textContent = `${formatSeconds(saved.time.startSec)} to ${formatSeconds(end)} of ${formatSeconds(durationSec)} · drag sideways to scroll`;
  }
  ui.timeReadout.hidden = saved === null;
  ui.savedActions.hidden = saved === null;
  ui.selectMode.setAttribute("aria-pressed", String(selectMode));
  ui.selectMode.disabled = saved === null || saved.image === null;
  renderSelectionPanel(saved);
  renderMarkerList(saved);
  renderSounds(saved);
  renderCompare(saved);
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
    noteGrid: settings.display.noteGrid,
    markers: saved === null ? [] : markersOnScreen(saved),
    sounds: saved === null ? [] : soundsOnScreen(saved),
    selection: saved === null || saved.selection === null ? null : selectionBox(saved, saved.selection, view),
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

/** Rumble below this is ignored when naming the strongest frequency. */
const DOMINANT_MIN_HZ = 40;
/** A strongest frequency quieter than this is just background noise, so none is named. */
const DOMINANT_MIN_DB = -75;

function renderMeter(live: LiveScreen | null): void {
  ui.liveMeter.hidden = live === null;
  if (live === null) return;
  const now = performance.now();
  const reading = live.meter.reading(now);
  const share = (db: number) => `${((db - METER_FLOOR_DB) / -METER_FLOOR_DB) * 100}%`;
  ui.meterClock.textContent = formatClock((now - live.startedAt) / 1000);
  for (const [bar, db] of [
    [ui.meterRms, reading.rmsDb],
    [ui.meterPeak, reading.peakDb],
  ] as const) {
    bar.style.width = share(db);
    // Keeps the colour gradient fixed to the whole bar, not stretched to the fill.
    bar.style.setProperty("--meter-width", `${ui.meterBar.clientWidth}px`);
  }
  ui.meterHold.style.left = `calc(${share(reading.holdDb)} - 2px)`;
  ui.meterBar.setAttribute("aria-valuenow", String(Math.round(reading.peakDb)));
  ui.meterClip.dataset.on = String(reading.clipping);
  ui.meterText.textContent = `Peak ${Math.round(reading.holdDb)} dBFS · RMS ${Math.round(reading.rmsDb)} dBFS${reading.clipCount > 0 ? ` · clipped ${reading.clipCount}×` : ""}`;
  const dominant = live.dominant;
  ui.meterDominant.textContent =
    dominant === null || dominant.db < DOMINANT_MIN_DB
      ? "Strongest: —"
      : `Strongest: ${Math.round(dominant.frequencyHz).toLocaleString()} Hz · ${formatNote(dominant.frequencyHz)}`;
}

function startLiveAnalysis(): StreamingStft {
  const bins = settings.analysis.fftSize / 2;
  const secondsPerFrame = hopSize(settings.analysis) / (deviceRate / settings.analysis.decimation);
  renderer.startLive(Math.max(1, Math.round(ui.spectrogram.clientWidth)), bins);
  const frameLevels = new Uint8Array(bins);
  const pooler = new MaxPooler(bins, (levels) => renderer.pushColumn(levels));
  const hzPerBin = deviceRate / settings.analysis.decimation / settings.analysis.fftSize;
  return new StreamingStft(settings.analysis, deviceRate, (spectrumDb, frameIndex) => {
    pooler.add(quantizeDb(spectrumDb, frameLevels), Math.floor(frameIndex * secondsPerFrame * COLUMNS_PER_SECOND));
    if (screen.kind === "live") {
      screen.dominant = dominantFrequency(spectrumDb, hzPerBin, DOMINANT_MIN_HZ);
      screen.average.push(spectrumDb);
    }
  });
}

async function startRecording(): Promise<void> {
  stopPlayback();
  pending = true;
  syncControls();
  const running = await tapRunningContext();
  const capture = await startMicCapture(running, (samples) => {
    if (screen.kind !== "live") return;
    screen.meter.push(samples, performance.now());
    screen.stft.push(samples);
    screen.recent.push(samples);
    requestRender();
  });
  screen = {
    kind: "live",
    capture,
    stft: startLiveAnalysis(),
    startedAt: performance.now(),
    meter: new LevelMeter(),
    markers: [],
    average: new SpectrumAverager(LIVE_AVERAGE_SMOOTHING),
    dominant: null,
    recent: new RecentSamples(Math.ceil(CLASSIFIER_WINDOW_SEC * deviceRate)),
    namedAt: 0,
  };
  cursor = null;
  pending = false;
  ui.viewTitle.textContent = "Recording";
  if (namingLive) ui.meterSound.textContent = "Listening…";
  markSelected(null);
  render();
}

async function stopRecording(): Promise<void> {
  if (screen.kind !== "live") throw new Error("Not recording");
  const samples = screen.capture.stop();
  const liveMarkers = screen.markers;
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
    markers: liveMarkers.filter((marker) => marker.timeSec < samples.length / deviceRate),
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
  busyText = "Analyzing…";
  render();
  await nextPaint();
  if (canAnalyze(shown.samples.length, settings.analysis)) {
    const bins = settings.analysis.fftSize / 2;
    const maxColumns = Math.min(renderer.maxTextureSize, Math.floor(MAX_SAVED_LEVEL_BYTES / bins));
    const image = analyzeSamples(shown.samples, shown.sampleRate, settings.analysis, maxColumns);
    renderer.showImage(image);
    shown.secondsPerColumn = image.secondsPerColumn;
    shown.image = image;
  } else {
    shown.secondsPerColumn = null;
    shown.image = null;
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
  screen = {
    kind: "saved",
    recording,
    audio,
    samples,
    sampleRate,
    secondsPerColumn: null,
    image: null,
    selection: null,
    selectionClip: null,
    time,
    sounds: null,
  };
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

const library = new Library(
  {
    list: element("recordings", HTMLUListElement),
    empty: element("empty-list", HTMLParagraphElement),
    search: element("library-search", HTMLInputElement),
    favoritesOnly: element("favorites-only", HTMLButtonElement),
    storage: element("storage-usage", HTMLParagraphElement),
    exportAll: element("export-all", HTMLButtonElement),
    dialog: element("details-dialog", HTMLDialogElement),
    form: element("details-form", HTMLFormElement),
    name: element("details-name", HTMLInputElement),
    notes: element("details-notes", HTMLTextAreaElement),
    tags: element("details-tags", HTMLInputElement),
    favorite: element("details-favorite", HTMLInputElement),
    deleteButton: element("details-delete", HTMLButtonElement),
  },
  store,
  {
    open: (id) => void openRecording(id),
    changed: (recording) => {
      if (screen.kind !== "saved" || screen.recording.id !== recording.id) return;
      screen.recording = recording;
      ui.viewTitle.textContent = `${recordingTitle(recording)} · ${formatDuration(recording.durationSeconds)}`;
      requestRender();
    },
    deleting: (id) => {
      if (screen.kind !== "saved" || screen.recording.id !== id) return;
      stopPlayback();
      screen = { kind: "empty" };
      ui.viewTitle.textContent = "Live view";
      render();
    },
    title: recordingTitle,
    duration: formatDuration,
  },
);

function markSelected(id: string | null): void {
  library.markSelected(id);
}

function refreshList(): Promise<void> {
  return library.refresh();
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

/** Plays the whole recording, or loops the selection's stretch and band when `loop` is set. */
async function startPlayback(loop: Selection | null, fromSec = 0): Promise<void> {
  const saved = savedOnScreen();
  stopPlayback();
  const running = await tapRunningContext();
  const buffer = running.createBuffer(1, saved.samples.length, saved.sampleRate);
  buffer.copyToChannel(saved.samples, 0);
  const source = running.createBufferSource();
  source.buffer = buffer;
  if (loop === null) {
    source.connect(running.destination);
    source.onended = stopPlayback;
    source.start(0, fromSec);
  } else {
    connectBand(running, source, loop, saved.sampleRate / 2).connect(running.destination);
    source.loop = true;
    source.loopStart = loop.startSec;
    source.loopEnd = loop.endSec;
    source.start(0, loop.startSec);
  }
  playback = {
    source,
    startedAt: running.currentTime,
    offsetSec: loop === null ? fromSec : loop.startSec,
    loop: loop === null ? null : { startSec: loop.startSec, endSec: loop.endSec },
  };
  requestRender();
}

// ---------- Markers ----------

function markersOnScreen(saved: SavedScreen): { x: number; title: string }[] {
  const markers = saved.recording.markers;
  return markers
    .map((marker) => ({ x: (marker.timeSec - saved.time.startSec) / saved.time.spanSec, title: markerTitle(markers, marker) }))
    .filter((marker) => marker.x >= 0 && marker.x <= 1);
}

/** The moment a new marker goes: where playback is, else the cursor, else the middle of the view. */
function markTime(saved: SavedScreen): number {
  if (playback !== null) return playTime(playback);
  if (cursor !== null && cursor.timeSec !== null) return cursor.timeSec;
  return saved.time.startSec + Math.min(saved.time.spanSec, durationOf(saved)) / 2;
}

function saveMarkers(saved: SavedScreen, markers: Marker[]): void {
  void library.update(saved.recording.id, { markers });
}

/** Rebuilds the marker list only when the markers change, so typing in a label is not interrupted. */
let shownMarkers: Marker[] | null = null;

function renderMarkerList(saved: SavedScreen | null): void {
  const markers = saved === null ? [] : saved.recording.markers;
  ui.markerList.hidden = markers.length === 0;
  if (markers === shownMarkers || saved === null) return;
  shownMarkers = markers;
  ui.markerList.replaceChildren(
    ...markers.map((marker) => {
      const item = document.createElement("li");
      const title = markerTitle(markers, marker);
      const play = Object.assign(document.createElement("button"), {
        type: "button",
        className: "chip-button marker-time",
        textContent: `▶ ${formatSeconds(marker.timeSec)}`,
      });
      play.setAttribute("aria-label", `Play from ${title}`);
      play.addEventListener("click", () => void startPlayback(null, marker.timeSec));
      const label = Object.assign(document.createElement("input"), {
        type: "text",
        className: "marker-label",
        value: marker.label,
        placeholder: title,
      });
      label.setAttribute("aria-label", `Label for ${title}`);
      label.addEventListener("change", () => saveMarkers(saved, relabelMarker(saved.recording.markers, marker.id, label.value)));
      const remove = Object.assign(document.createElement("button"), { type: "button", className: "marker-remove", textContent: "✕" });
      remove.setAttribute("aria-label", `Remove ${title}`);
      remove.addEventListener("click", () => saveMarkers(saved, removeMarker(saved.recording.markers, marker.id)));
      item.append(play, label, remove);
      return item;
    }),
  );
}

ui.markSaved.addEventListener("click", () => {
  const saved = savedOnScreen();
  saveMarkers(saved, addMarker(saved.recording.markers, markTime(saved), crypto.randomUUID()));
});
ui.markLive.addEventListener("click", () => {
  if (screen.kind !== "live") throw new Error("Not recording");
  const timeSec = (performance.now() - screen.startedAt) / 1000;
  screen.markers = addMarker(screen.markers, timeSec, crypto.randomUUID());
  showToast(`Marked ${formatClock(timeSec)}`, "success");
});

// ---------- Identify sounds ----------

/** Loaded once, on the first tap that needs it (the first load downloads the model). */
let classifierLoad: Promise<SoundClassifier> | null = null;
let classifier: SoundClassifier | null = null;
/** Set by "Name sounds": the live view then names what it hears about once a second. */
let namingLive = false;
const LIVE_NAMING_INTERVAL_MS = 1000;

function loadClassifier(): Promise<SoundClassifier> {
  if (classifierLoad === null) {
    classifierLoad = SoundClassifier.load(import.meta.env.BASE_URL).then((loaded) => {
      classifier = loaded;
      return loaded;
    });
    // A failed load (e.g. offline before the first download) may be retried with the next tap.
    classifierLoad.catch(() => {
      classifierLoad = null;
    });
  }
  return classifierLoad;
}

/** Says what went wrong in the browser's own words, so a failure on a phone can be reported and fixed. */
function modelLoadFailed(error: unknown): string {
  console.error("Sound model failed to load", error);
  const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const offline = navigator.onLine ? "" : " You're offline, and the first use needs an internet connection.";
  return `Couldn't load the sound model.${offline} (${reason}; runtime ${__SOUND_RUNTIME_VERSION__})`;
}

async function identifySaved(saved: SavedScreen): Promise<void> {
  analyzing = true;
  busyText = classifier === null ? "Loading the sound model…" : "Identifying sounds…";
  render();
  let loaded: SoundClassifier;
  try {
    loaded = await loadClassifier();
  } catch (error) {
    // Expected on a phone that can't run the model; the reason is shown so it can be fixed.
    onFailure(modelLoadFailed(error));
    return;
  }
  const chunks = await loaded.classifyRecording(
    saved.samples,
    saved.sampleRate,
    (share) => {
      busyText = `Identifying sounds… ${Math.round(share * 100)}%`;
      ui.busyText.textContent = busyText;
    },
    nextPaint,
  );
  saved.sounds = groupEvents(chunks, MIN_EVENT_SCORE);
  analyzing = false;
  render();
}

function soundTitle(event: SoundEvent): string {
  return describeLabel({ label: event.label, score: event.score });
}

function soundsOnScreen(saved: SavedScreen): { x0: number; x1: number; title: string }[] {
  if (saved.sounds === null) return [];
  return saved.sounds
    .map((event) => ({
      x0: (event.startSec - saved.time.startSec) / saved.time.spanSec,
      x1: (event.endSec - saved.time.startSec) / saved.time.spanSec,
      title: event.label,
    }))
    .filter((event) => event.x1 > 0 && event.x0 < 1);
}

/** Rebuilds the list only when the events change. */
let shownSounds: SoundEvent[] | null = null;

function renderSounds(saved: SavedScreen | null): void {
  const sounds = saved === null ? null : saved.sounds;
  ui.soundsPanel.hidden = sounds === null;
  ui.identifySaved.disabled = saved === null || analyzing || pending;
  if (sounds === shownSounds || saved === null || sounds === null) return;
  shownSounds = sounds;
  ui.soundsNote.textContent =
    sounds.length === 0
      ? "No clear sounds found. Quiet or unusual sounds may not be named."
      : `${sounds.length} found. Names are the model's best guess, with its confidence.`;
  ui.soundList.replaceChildren(
    ...sounds.map((event) => {
      const item = document.createElement("li");
      const when = `${formatSeconds(event.startSec)}`;
      const play = Object.assign(document.createElement("button"), {
        type: "button",
        className: "chip-button sound-time",
        textContent: `▶ ${when}`,
      });
      play.setAttribute("aria-label", `Play ${event.label} from ${when}`);
      play.addEventListener("click", () => void startPlayback(null, event.startSec));
      const name = Object.assign(document.createElement("span"), { className: "sound-name", textContent: soundTitle(event) });
      const select = Object.assign(document.createElement("button"), { type: "button", className: "chip-button", textContent: "Select" });
      select.setAttribute("aria-label", `Select ${event.label} at ${when}`);
      select.addEventListener("click", () => {
        saved.time = { ...saved.time, startSec: Math.max(0, event.startSec - saved.time.spanSec * 0.1) };
        setSelection(saved, { startSec: event.startSec, endSec: event.endSec, minHz: 0, maxHz: currentView().limitHz });
      });
      item.append(play, name, select);
      return item;
    }),
  );
}

function nameLiveSound(live: LiveScreen): void {
  if (!namingLive || classifier === null || !live.recent.full) return;
  const now = performance.now();
  if (now - live.namedAt < LIVE_NAMING_INTERVAL_MS) return;
  live.namedAt = now;
  const chunks = classifier.classify(live.recent.latest(), deviceRate);
  const newest = chunks[chunks.length - 1];
  if (newest === undefined) throw new Error("The classifier named nothing for a full window of audio");
  const best = topLabel(newest, MIN_EVENT_SCORE);
  ui.meterSound.textContent = best === null ? "Hearing: nothing clear" : `Hearing: ${describeLabel(best)}`;
}

function syncLiveNaming(): void {
  ui.identifyLive.hidden = namingLive;
  if (!namingLive) ui.meterSound.textContent = "";
}

ui.identifySaved.addEventListener("click", () => void identifySaved(savedOnScreen()));
ui.soundsClear.addEventListener("click", () => {
  const saved = savedOnScreen();
  saved.sounds = null;
  requestRender();
});
ui.identifyLive.addEventListener("click", () => {
  ui.meterSound.textContent = classifier === null ? "Loading the sound model…" : "Listening…";
  ui.identifyLive.disabled = true;
  void loadClassifier().then(
    () => {
      namingLive = true;
      ui.identifyLive.disabled = false;
      ui.meterSound.textContent = "Listening…";
      syncLiveNaming();
    },
    (error: unknown) => {
      ui.identifyLive.disabled = false;
      ui.meterSound.textContent = "";
      showToast(modelLoadFailed(error), "error");
    },
  );
});
syncLiveNaming();

// The first release cached a runtime that iPhone cannot run under this name; drop it to free the space.
void caches.delete("sound-model");

// ---------- Compare with a reference ----------

/** Share of each new live frame in the running average: about a second of memory at typical frame rates. */
const LIVE_AVERAGE_SMOOTHING = 0.015;
let references: Reference[] = loadReferences();
let compareOpen = false;
let selectedReferenceId: string | null = references.length > 0 ? references[0]!.id : null;
/** Average spectrum of the visible stretch, recomputed only when the stretch or the analysis changes. */
let visibleTraceCache: { image: SpectrogramImage; startSec: number; spanSec: number; trace: TracePoint[] } | null = null;

/** The spectrum being compared: the selection, else the visible stretch, else the live average. */
function currentTrace(saved: SavedScreen | null): { trace: TracePoint[]; label: string } | null {
  if (screen.kind === "live") {
    const hzPerBin = deviceRate / settings.analysis.decimation / settings.analysis.fftSize;
    const trace = screen.average.trace(hzPerBin);
    return trace === null ? null : { trace, label: "Live sound" };
  }
  if (saved === null || saved.image === null) return null;
  if (saved.selection !== null) return { trace: statsFor(saved, saved.selection, saved.image).spectrum, label: "Selection" };
  const { startSec, spanSec } = saved.time;
  if (visibleTraceCache === null || visibleTraceCache.image !== saved.image || visibleTraceCache.startSec !== startSec || visibleTraceCache.spanSec !== spanSec) {
    const nyquist = saved.sampleRate / settings.analysis.decimation / 2;
    const window = { startSec, endSec: Math.min(startSec + spanSec, durationOf(saved)), minHz: 0, maxHz: nyquist };
    visibleTraceCache = { image: saved.image, startSec, spanSec, trace: selectionStats(saved.image, nyquist, window).spectrum };
  }
  return { trace: visibleTraceCache.trace, label: "Visible part" };
}

function renderReferenceOptions(): void {
  ui.compareWith.replaceChildren(
    Object.assign(document.createElement("option"), { value: "", textContent: references.length === 0 ? "No references yet" : "None" }),
    ...references.map((reference) => Object.assign(document.createElement("option"), { value: reference.id, textContent: reference.name })),
  );
  ui.compareWith.value = selectedReferenceId ?? "";
}

function renderCompare(saved: SavedScreen | null): void {
  ui.compareToggle.setAttribute("aria-pressed", String(compareOpen));
  ui.comparePanel.hidden = !compareOpen;
  if (!compareOpen) return;
  const current = currentTrace(saved);
  const reference = references.find((r) => r.id === selectedReferenceId) ?? null;
  ui.pinReference.disabled = current === null;
  ui.removeReference.disabled = reference === null;
  const { view } = currentView();
  const traces = [];
  if (reference !== null) traces.push({ points: reference.points, color: "#f7a35c", label: reference.name });
  if (current !== null) traces.push({ points: current.trace, color: "#5ee7ff", label: current.label });
  drawSpectrumChart(ui.compareChart, traces, view, null);
  if (current === null) {
    ui.compareSummary.textContent = "Record or open a recording to see its spectrum.";
    return;
  }
  if (reference === null) {
    ui.compareSummary.textContent = `${current.label} in cyan. Pin it as a reference to compare later recordings or live sound with it.`;
    return;
  }
  const difference = compareTraces(current.trace, reference.points, view);
  if (difference === null) {
    ui.compareSummary.textContent = `"${reference.name}" has no data in this frequency range.`;
    return;
  }
  const signed = (db: number) => `${db >= 0 ? "+" : "−"}${Math.abs(db).toFixed(1)} dB`;
  ui.compareSummary.textContent =
    `${current.label} (cyan) vs "${reference.name}" (amber): ${signed(difference.meanDb)} on average in this range.\n` +
    `Largest difference ${signed(difference.largest.db)} at ${formatHz(difference.largest.frequencyHz)}.`;
}

ui.compareToggle.addEventListener("click", () => {
  compareOpen = !compareOpen;
  renderReferenceOptions();
  requestRender();
});
ui.compareWith.addEventListener("change", () => {
  selectedReferenceId = ui.compareWith.value === "" ? null : ui.compareWith.value;
  requestRender();
});
ui.pinReference.addEventListener("click", () => {
  const saved = screen.kind === "saved" ? screen : null;
  const current = currentTrace(saved);
  if (current === null) throw new Error("There is no spectrum to pin yet");
  const name =
    saved === null
      ? `Live ${new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
      : `${recordingTitle(saved.recording)} · ${current.label.toLowerCase()}`;
  const reference: Reference = { id: crypto.randomUUID(), name, createdAt: Date.now(), points: downsampleTrace(current.trace, MAX_REFERENCE_POINTS) };
  references = saveReferences([reference, ...references]);
  selectedReferenceId = reference.id;
  renderReferenceOptions();
  showToast(`Pinned "${name}"`, "success");
  requestRender();
});
ui.removeReference.addEventListener("click", () => {
  references = saveReferences(references.filter((r) => r.id !== selectedReferenceId));
  selectedReferenceId = references.length > 0 ? references[0]!.id : null;
  renderReferenceOptions();
  requestRender();
});

// ---------- Selection ----------

/** The selection as fractions of the view, for drawing. */
function selectionBox(saved: SavedScreen, selection: Selection, view: FrequencyView): { x0: number; x1: number; y0: number; y1: number } {
  return {
    x0: (selection.startSec - saved.time.startSec) / saved.time.spanSec,
    x1: (selection.endSec - saved.time.startSec) / saved.time.spanSec,
    y0: positionOfFrequency(selection.minHz, view),
    y1: positionOfFrequency(selection.maxHz, view),
  };
}

/** Recording time and frequency under a point of the view. */
function pointAt(saved: SavedScreen, x: number, y: number): { sec: number; hz: number } {
  const { view } = currentView();
  return { sec: saved.time.startSec + x * saved.time.spanSec, hz: view.minHz + y * (view.maxHz - view.minHz) };
}

let selectionAnchor: { sec: number; hz: number } | null = null;

function setSelection(saved: SavedScreen, selection: Selection | null): void {
  if (playback !== null && playback.loop !== null) stopPlayback();
  saved.selection = selection;
  saved.selectionClip = null;
  requestRender();
  if (selection === null) return;
  // Render the clip now, so Export can open the share sheet straight from the tap.
  void renderSelection(saved.samples, saved.sampleRate, selection).then((clip) => {
    if (screen !== saved || saved.selection !== selection) return; // selection changed meanwhile
    saved.selectionClip = encodeWav(clip, saved.sampleRate);
    requestRender();
  });
}

/** Statistics for the last selection shown; recomputed only when the selection or the analysis changes. */
let statsCache: { selection: Selection; image: SpectrogramImage; stats: SelectionStats } | null = null;

function statsFor(saved: SavedScreen, selection: Selection, image: SpectrogramImage): SelectionStats {
  if (statsCache === null || statsCache.selection !== selection || statsCache.image !== image) {
    const nyquist = saved.sampleRate / settings.analysis.decimation / 2;
    statsCache = { selection, image, stats: selectionStats(image, nyquist, selection) };
  }
  return statsCache.stats;
}

function renderSelectionPanel(saved: SavedScreen | null): void {
  const selection = saved === null ? null : saved.selection;
  ui.selectionPanel.hidden = selection === null || saved === null || saved.image === null || selectionAnchor !== null;
  if (selection === null || saved === null || saved.image === null || selectionAnchor !== null) return;
  const stats = statsFor(saved, selection, saved.image);
  const length = selection.endSec - selection.startSec;
  ui.selectionStats.textContent =
    `${formatSeconds(selection.startSec)} to ${formatSeconds(selection.endSec)} (${formatDuration(length)}) · ${formatHz(selection.minHz)} to ${formatHz(selection.maxHz)}\n` +
    `Peak ${Math.round(stats.peakHz).toLocaleString()} Hz (${formatNote(Math.max(stats.peakHz, 1))}) at ${Math.round(stats.peakDb)} dBFS · ` +
    `peak width ${formatHz(stats.peakWidthHz)} · average ${Math.round(stats.meanDb)} dBFS`;
  drawSpectrumChart(
    ui.selectionChart,
    [{ points: stats.spectrum, color: "#5ee7ff", label: "Selection" }],
    { minHz: selection.minHz, maxHz: selection.maxHz },
    { frequencyHz: stats.peakHz, color: "#f7a35c" },
  );
  const looping = playback !== null && playback.loop !== null;
  ui.selectionLoop.textContent = looping ? "Stop loop" : "Loop play";
  ui.selectionExport.disabled = saved.selectionClip === null;
}

ui.selectMode.addEventListener("click", () => {
  selectMode = !selectMode;
  requestRender();
});
ui.selectionClear.addEventListener("click", () => setSelection(savedOnScreen(), null));
ui.selectionLoop.addEventListener("click", () => {
  const saved = savedOnScreen();
  if (playback !== null && playback.loop !== null) stopPlayback();
  else void startPlayback(saved.selection);
});
ui.selectionExport.addEventListener("click", () => {
  const saved = savedOnScreen();
  if (saved.selectionClip === null || saved.selection === null) throw new Error("The clip is still being prepared");
  const name = `${fileBaseName(saved.recording)} ${formatSeconds(saved.selection.startSec)}-${formatSeconds(saved.selection.endSec)}.wav`;
  void shareFiles([new File([saved.selectionClip], safeFileName(name), { type: "audio/wav" })], recordingTitle(saved.recording));
});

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
ui.noteGrid.addEventListener("click", () =>
  applySettings({ ...settings, display: { ...settings.display, noteGrid: !settings.display.noteGrid } }),
);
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
  {
    active: () => selectMode && screen.kind === "saved" && screen.image !== null,
    begin: (x, y) => {
      selectionAnchor = pointAt(savedOnScreen(), x, y);
    },
    update: (x, y) => {
      const saved = savedOnScreen();
      if (selectionAnchor === null) throw new Error("Selection update before it began");
      saved.selection = normalizeSelection(selectionAnchor, pointAt(saved, x, y), durationOf(saved), currentView().limitHz);
      requestRender();
    },
    finish: () => {
      const saved = savedOnScreen();
      selectionAnchor = null;
      setSelection(saved, saved.selection !== null && isUsableSelection(saved.selection) ? saved.selection : null);
    },
  },
);

// ---------- Wiring ----------

ui.record.addEventListener("click", () => void (screen.kind === "live" ? stopRecording() : startRecording()));
ui.play.addEventListener("click", () => void (playback === null ? startPlayback(null) : stopPlayback()));
new ResizeObserver(() => requestRender()).observe(ui.view);
// Keep the recording timer ticking even in silence.
window.setInterval(() => {
  if (screen.kind !== "live") return;
  syncControls();
  renderMeter(screen);
  nameLiveSound(screen);
}, 250);

ui.installHint.hidden = window.matchMedia("(display-mode: standalone)").matches;
sheet.sync();
render();
await refreshList();
