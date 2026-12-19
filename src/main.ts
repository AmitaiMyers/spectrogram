import "./styles.css";
import { registerSW } from "virtual:pwa-register";
import { FFT_SIZE } from "./audio/constants";
import { LiveSpectrum } from "./audio/liveSpectrum";
import { audioContextFromTap, startMicSession, type MicSession } from "./audio/recorder";
import { analyzeSamples, audioBufferToMono, decodeRecording } from "./audio/analyzeRecording";
import { buildColormap } from "./render/colormap";
import { quantizeDb } from "./render/levels";
import { drawOverlay } from "./render/overlay";
import { displayMaxFrequency, type ScaleMode } from "./render/scale";
import { WebGLSpectrogram, type AxisSettings } from "./render/webglSpectrogram";
import { RecordingStore, type RecordingSummary } from "./storage/recordings";
import { describeAxis, formatDuration, formatRecordedAt, parseScaleMode } from "./ui/format";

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
  axisInfo: element("axis-info", HTMLParagraphElement),
  viewTitle: element("view-title", HTMLParagraphElement),
  record: element("record", HTMLButtonElement),
  play: element("play", HTMLButtonElement),
  scale: element("scale", HTMLButtonElement),
  error: element("error", HTMLParagraphElement),
  installHint: element("install-hint", HTMLParagraphElement),
  emptyList: element("empty-list", HTMLParagraphElement),
  recordings: element("recordings", HTMLUListElement),
};

function showError(message: string): void {
  ui.error.textContent = message;
  ui.error.hidden = false;
}
window.addEventListener("error", (event) => showError(event.message));
window.addEventListener("unhandledrejection", (event) => showError(String(event.reason)));

const SCALE_STORAGE_KEY = "scaleMode";
const renderer = new WebGLSpectrogram(ui.spectrogram, buildColormap());
const store = await RecordingStore.open();

/** What the view shows right now. */
type Screen =
  | { kind: "empty" }
  | { kind: "live"; session: MicSession; live: LiveSpectrum; sampleRate: number; startedAt: number }
  | { kind: "saved"; recording: RecordingSummary; buffer: AudioBuffer };

let screen: Screen = { kind: "empty" };
let scaleMode: ScaleMode = parseScaleMode(localStorage.getItem(SCALE_STORAGE_KEY));
let playback: { source: AudioBufferSourceNode; context: AudioContext; startedAt: number } | null = null;

function sampleRateOnScreen(): number {
  if (screen.kind === "live") return screen.sampleRate;
  if (screen.kind === "saved") return screen.buffer.sampleRate;
  throw new Error("No audio on screen");
}

function axis(): AxisSettings {
  const sampleRate = sampleRateOnScreen();
  return { scaleMode, maxFrequency: displayMaxFrequency(sampleRate), nyquist: sampleRate / 2 };
}

function playheadPosition(): number | null {
  if (playback === null || screen.kind !== "saved") return null;
  return Math.min((playback.context.currentTime - playback.startedAt) / screen.buffer.duration, 1);
}

function render(): void {
  ui.scale.textContent = scaleMode === "log" ? "Log" : "Linear";
  ui.placeholder.hidden = screen.kind !== "empty";
  if (screen.kind === "empty") return;
  const settings = axis();
  ui.axisInfo.textContent = describeAxis(sampleRateOnScreen(), settings.maxFrequency, scaleMode);
  renderer.fitToDisplay();
  renderer.draw(settings);
  drawOverlay(ui.overlay, { scaleMode, maxFrequency: settings.maxFrequency, playhead: playheadPosition() });
}

function stopPlayback(): void {
  if (playback === null) return;
  playback.source.onended = null;
  playback.source.stop();
  playback = null;
  ui.play.textContent = "Play";
  render();
}

async function startPlayback(): Promise<void> {
  if (screen.kind !== "saved") throw new Error("Open a recording before playing");
  const context = await audioContextFromTap();
  const source = context.createBufferSource();
  source.buffer = screen.buffer;
  source.connect(context.destination);
  source.onended = stopPlayback;
  source.start();
  playback = { source, context, startedAt: context.currentTime };
  ui.play.textContent = "Stop";
  const follow = (): void => {
    if (playback === null) return;
    render();
    requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
}

/** Lets the browser paint (e.g. "Analyzing…") before heavy work blocks it. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

async function showSaved(recording: RecordingSummary, buffer: AudioBuffer): Promise<void> {
  ui.viewTitle.textContent = "Analyzing…";
  await nextPaint();
  renderer.showImage(analyzeSamples(audioBufferToMono(buffer), renderer.maxColumns));
  screen = { kind: "saved", recording, buffer };
  ui.viewTitle.textContent = `${formatRecordedAt(recording.createdAt)} · ${formatDuration(recording.durationSeconds)}`;
  ui.play.disabled = false;
  render();
  markSelected(recording.id);
}

async function startRecording(): Promise<void> {
  stopPlayback();
  const context = await audioContextFromTap();
  const session = await startMicSession(context, FFT_SIZE);
  const column = new Uint8Array(FFT_SIZE / 2);
  renderer.startLive(Math.max(1, Math.round(ui.spectrogram.clientWidth)), column.length);
  const live = new LiveSpectrum(session.analyser, (spectrumDb) => {
    renderer.pushColumn(quantizeDb(spectrumDb, column));
    if (screen.kind === "live") {
      ui.viewTitle.textContent = `Recording · ${formatDuration((performance.now() - screen.startedAt) / 1000)}`;
    }
    render();
  });
  screen = { kind: "live", session, live, sampleRate: context.sampleRate, startedAt: performance.now() };
  live.start();
  ui.record.textContent = "Stop";
  ui.record.classList.add("active");
  ui.play.disabled = true;
  markSelected(null);
}

async function stopRecording(): Promise<void> {
  if (screen.kind !== "live") throw new Error("Not recording");
  const { session, live } = screen;
  live.stop();
  ui.record.disabled = true;
  ui.record.textContent = "Record";
  ui.record.classList.remove("active");
  const audio = await session.stop();
  const buffer = await decodeRecording(await audioContextFromTap(), audio);
  ui.record.disabled = false;
  if (buffer.length < FFT_SIZE) {
    screen = { kind: "empty" };
    ui.viewTitle.textContent = "That recording was too short to analyze.";
    render();
    return;
  }
  const recording = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    durationSeconds: buffer.duration,
    sampleRate: buffer.sampleRate,
    mimeType: session.mimeType,
  };
  await store.save({ ...recording, audio });
  await navigator.storage.persist();
  await refreshList();
  await showSaved(recording, buffer);
}

async function openRecording(id: string): Promise<void> {
  if (screen.kind === "live") return;
  stopPlayback();
  const context = await audioContextFromTap();
  const recording = await store.get(id);
  await showSaved(recording, await decodeRecording(context, recording.audio));
}

async function deleteRecording(id: string): Promise<void> {
  if (!confirm("Delete this recording?")) return;
  if (screen.kind === "saved" && screen.recording.id === id) {
    stopPlayback();
    screen = { kind: "empty" };
    ui.viewTitle.textContent = "";
    ui.play.disabled = true;
    render();
  }
  await store.delete(id);
  await refreshList();
}

function markSelected(id: string | null): void {
  for (const button of ui.recordings.querySelectorAll<HTMLButtonElement>(".recording-open")) {
    button.classList.toggle("selected", button.dataset.id === id);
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
      open.className = "button recording-open";
      open.dataset.id = recording.id;
      open.append(
        Object.assign(document.createElement("span"), { textContent: formatRecordedAt(recording.createdAt) }),
        Object.assign(document.createElement("span"), { textContent: formatDuration(recording.durationSeconds) }),
      );
      open.addEventListener("click", () => void openRecording(recording.id));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "button recording-delete";
      remove.textContent = "✕";
      remove.setAttribute("aria-label", "Delete recording");
      remove.addEventListener("click", () => void deleteRecording(recording.id));
      item.append(open, remove);
      return item;
    }),
  );
  if (screen.kind === "saved") markSelected(screen.recording.id);
}

ui.record.addEventListener("click", () => void (screen.kind === "live" ? stopRecording() : startRecording()));
ui.play.addEventListener("click", () => void (playback === null ? startPlayback() : stopPlayback()));
ui.scale.addEventListener("click", () => {
  scaleMode = scaleMode === "linear" ? "log" : "linear";
  localStorage.setItem(SCALE_STORAGE_KEY, scaleMode);
  render();
});
new ResizeObserver(() => render()).observe(ui.view);

ui.installHint.hidden = window.matchMedia("(display-mode: standalone)").matches;
render();
await refreshList();
