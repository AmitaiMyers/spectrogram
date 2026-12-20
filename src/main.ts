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
import { MaxPooler, quantizeDb } from "./render/levels";
import { drawOverlay } from "./render/overlay";
import { displayMaxFrequency } from "./render/scale";
import { QUICK_RANGES, clampView, matchingQuickRange, quickRangeView, type FrequencyView } from "./render/zoom";
import { WebGLSpectrogram } from "./render/webglSpectrogram";
import { RecordingStore, type RecordingSummary } from "./storage/recordings";
import { describeView, formatClock, formatDuration, formatRange, formatRecordedAt, zoomDetailHint } from "./ui/format";
import { createSettingsPanel } from "./ui/settingsPanel";
import { attachZoomGestures } from "./ui/zoomGestures";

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
/** Live view scroll speed, whatever the analysis settings: one column per 20 ms. */
const LIVE_COLUMNS_PER_SECOND = 50;
/** Saved recordings are squeezed into at most this many columns (the screen shows fewer). */
const MAX_SAVED_COLUMNS = 4096;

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
  samples: Float32Array<ArrayBuffer>;
  sampleRate: number;
  /** False when the recording is shorter than one analysis window. */
  drawn: boolean;
}
type Screen = { kind: "empty" } | LiveScreen | SavedScreen;

let screen: Screen = { kind: "empty" };
/** True while a tap's work (starting, saving, opening) is running. */
let pending = false;
let analyzing = false;
let playback: { source: AudioBufferSourceNode; startedAt: number } | null = null;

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

function playheadPosition(): number | null {
  if (playback === null || screen.kind !== "saved") return null;
  const duration = screen.samples.length / screen.sampleRate;
  return Math.min((context.currentTime - playback.startedAt) / duration, 1);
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

  const drawn = screen.kind === "live" || (screen.kind === "saved" && screen.drawn);
  ui.placeholder.hidden = drawn;
  if (!drawn) {
    ui.overlay.getContext("2d")!.clearRect(0, 0, ui.overlay.width, ui.overlay.height);
    return;
  }
  renderer.fitToDisplay();
  renderer.draw({
    minFrequency: view.minHz,
    maxFrequency: view.maxHz,
    nyquist: analysisRate / 2,
    ...loudnessWindow(settings.display),
  });
  drawOverlay(ui.overlay, { view, playhead: playheadPosition() });
  ui.view.setAttribute("aria-label", `Spectrogram, ${ui.viewTitle.textContent}, ${formatRange(view)}`);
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

// ---------- Live recording ----------

function startLiveAnalysis(): StreamingStft {
  const bins = settings.analysis.fftSize / 2;
  const secondsPerFrame = hopSize(settings.analysis) / (deviceRate / settings.analysis.decimation);
  renderer.startLive(Math.max(1, Math.round(ui.spectrogram.clientWidth)), bins);
  const frameLevels = new Uint8Array(bins);
  const pooler = new MaxPooler(bins, (levels) => renderer.pushColumn(levels));
  return new StreamingStft(settings.analysis, deviceRate, (spectrumDb, frameIndex) => {
    pooler.add(quantizeDb(spectrumDb, frameLevels), Math.floor(frameIndex * secondsPerFrame * LIVE_COLUMNS_PER_SECOND));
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
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    durationSeconds: samples.length / deviceRate,
    sampleRate: deviceRate,
    mimeType: "audio/wav",
  };
  await store.save({ ...recording, audio: encodeWav(samples, deviceRate) });
  await navigator.storage.persist();
  await refreshList();
  pending = false;
  showToast("Saved on this phone", "success");
  await showSaved(recording, samples, deviceRate);
}

// ---------- Saved recordings ----------

async function analyzeSaved(): Promise<void> {
  if (screen.kind !== "saved") throw new Error("No saved recording on screen");
  const shown = screen;
  analyzing = true;
  render();
  await nextPaint();
  shown.drawn = canAnalyze(shown.samples.length, settings.analysis);
  if (shown.drawn) {
    const maxColumns = Math.min(renderer.maxTextureSize, MAX_SAVED_COLUMNS);
    renderer.showImage(analyzeSamples(shown.samples, shown.sampleRate, settings.analysis, maxColumns));
  } else {
    ui.placeholder.firstElementChild!.textContent = "This recording is shorter than the window size. Pick a smaller one in Settings.";
  }
  analyzing = false;
  render();
}

async function showSaved(recording: RecordingSummary, samples: Float32Array<ArrayBuffer>, sampleRate: number): Promise<void> {
  screen = { kind: "saved", recording, samples, sampleRate, drawn: false };
  ui.viewTitle.textContent = `${formatRecordedAt(recording.createdAt)} · ${formatDuration(recording.durationSeconds)}`;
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
  await showSaved(recording, audioBufferToMono(buffer), buffer.sampleRate);
}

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
        Object.assign(document.createElement("span"), { textContent: formatRecordedAt(recording.createdAt) }),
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
      remove.setAttribute("aria-label", `Delete recording from ${formatRecordedAt(recording.createdAt)}`);
      remove.addEventListener("click", () => void deleteRecording(recording.id));
      item.append(open, remove);
      return item;
    }),
  );
  markSelected(screen.kind === "saved" ? screen.recording.id : null);
}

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
attachZoomGestures(ui.view, { current: currentView, change: setView });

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
