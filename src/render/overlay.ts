import { axisTicks, formatFrequency } from "./scale";
import type { FrequencyView } from "./zoom";
import { formatSeconds, timeTicks, type TimeWindow } from "./timeView";
import { noteLines } from "./noteGrid";

/** Matches --color-primary in styles.css. */
const PLAYHEAD_COLOR = "#5ee7ff";

export interface OverlayState {
  view: FrequencyView;
  /** 0..1 across the view, or null when nothing is playing or it is off screen. */
  playhead: number | null;
  /** The visible stretch of a saved recording, or null for the live view. */
  time: { window: TimeWindow; durationSec: number } | null;
  /** Measuring cursor position (0..1 from left, 0..1 from bottom) and its harmonics' heights. */
  cursor: { x: number; y: number; harmonics: { multiple: number; y: number }[] } | null;
  /** Markers on screen: x from the left (0..1) and their titles. */
  markers: { x: number; title: string }[];
  /** Named sounds overlapping the screen: start and end (0..1 from the left, may run past either edge). */
  sounds: { x0: number; x1: number; title: string }[];
  /** Piano-note lines instead of the Hz grid. */
  noteGrid: boolean;
  /** Selection box in view fractions (x from left, y from bottom), possibly partly off screen. */
  selection: { x0: number; x1: number; y0: number; y1: number } | null;
}

const MARKER = "rgba(247,163,92,0.95)";

function drawMarkers(ctx: CanvasRenderingContext2D, width: number, height: number, markers: OverlayState["markers"]): void {
  for (const marker of markers) {
    const x = Math.round(marker.x * width) + 0.5;
    ctx.strokeStyle = MARKER;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
    const labelWidth = Math.min(ctx.measureText(marker.title).width + 8, width - x);
    ctx.fillStyle = MARKER;
    ctx.fillRect(x, 0, labelWidth, 15);
    ctx.fillStyle = "#1a1208";
    ctx.fillText(marker.title, x + 4, 8, labelWidth - 8);
  }
}

/** Matches --color-sound in styles.css. */
const SOUND = "rgba(94,234,212,0.85)";
/** Sound bars sit in a row under the marker labels. */
const SOUND_ROW_TOP = 17;
const SOUND_ROW_HEIGHT = 15;

function drawSounds(ctx: CanvasRenderingContext2D, width: number, sounds: OverlayState["sounds"]): void {
  for (const sound of sounds) {
    const left = Math.max(0, sound.x0 * width);
    const right = Math.min(width, sound.x1 * width);
    const barWidth = Math.max(right - left - 1, 2);
    ctx.fillStyle = SOUND;
    ctx.fillRect(left, SOUND_ROW_TOP, barWidth, SOUND_ROW_HEIGHT);
    ctx.fillStyle = "#06201c";
    if (barWidth > 16) ctx.fillText(sound.title, left + 4, SOUND_ROW_TOP + SOUND_ROW_HEIGHT / 2, barWidth - 8);
  }
}

const NOTE_LINE = "rgba(247,163,92,0.22)";
const NOTE_LINE_STRONG = "rgba(247,163,92,0.55)";
const NOTE_LABEL = "rgba(247,163,92,0.95)";

function drawNoteGrid(ctx: CanvasRenderingContext2D, width: number, height: number, view: FrequencyView): void {
  ctx.lineWidth = 1;
  for (const line of noteLines(view, height)) {
    const y = Math.round(height - ((line.frequencyHz - view.minHz) / (view.maxHz - view.minHz)) * height) + 0.5;
    ctx.strokeStyle = line.strong ? NOTE_LINE_STRONG : NOTE_LINE;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
    if (line.label !== null) {
      ctx.fillStyle = NOTE_LABEL;
      ctx.fillText(line.label, width - ctx.measureText(line.label).width - 6, y - 6);
    }
  }
}

const OUTSIDE_SELECTION = "rgba(0,0,0,0.45)";
const SELECTION_EDGE = "rgba(94,231,255,0.95)";

function drawSelection(ctx: CanvasRenderingContext2D, width: number, height: number, box: NonNullable<OverlayState["selection"]>): void {
  const left = Math.max(box.x0, 0) * width;
  const right = Math.min(box.x1, 1) * width;
  const top = (1 - Math.min(box.y1, 1)) * height;
  const bottom = (1 - Math.max(box.y0, 0)) * height;
  ctx.fillStyle = OUTSIDE_SELECTION;
  if (right <= left || bottom <= top) {
    ctx.fillRect(0, 0, width, height);
    return;
  }
  ctx.fillRect(0, 0, width, top);
  ctx.fillRect(0, bottom, width, height - bottom);
  ctx.fillRect(0, top, left, bottom - top);
  ctx.fillRect(right, top, width - right, bottom - top);
  ctx.strokeStyle = SELECTION_EDGE;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(left + 0.75, top + 0.75, right - left - 1.5, bottom - top - 1.5);
}

/** Matches --color-secondary in styles.css. */
const HARMONIC = "rgba(247,163,92,0.9)";
const CROSSHAIR = "rgba(255,255,255,0.9)";

function drawCursor(ctx: CanvasRenderingContext2D, width: number, height: number, cursor: NonNullable<OverlayState["cursor"]>): void {
  const x = Math.round(cursor.x * width) + 0.5;
  const y = Math.round((1 - cursor.y) * height) + 0.5;
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = HARMONIC;
  for (const harmonic of cursor.harmonics) {
    const hy = Math.round((1 - harmonic.y) * height) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, hy);
    ctx.lineTo(width, hy);
    ctx.stroke();
    ctx.fillStyle = HARMONIC;
    ctx.fillText(`×${harmonic.multiple}`, width - 26, hy - 8);
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = CROSSHAIR;
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, height);
  ctx.moveTo(0, y);
  ctx.lineTo(width, y);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 5, 0, 2 * Math.PI);
  ctx.stroke();
}

const LABEL_BACKGROUND = "rgba(0,0,0,0.55)";
const LABEL_TEXT = "#e8e8f0";
const GRID = "rgba(255,255,255,0.18)";
/** Matches --color-text-muted / --color-primary in styles.css. */
const TRACK = "rgba(255,255,255,0.16)";
const THUMB = "rgba(94,231,255,0.85)";
const POSITION_BAR_HEIGHT = 3;

function drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  const width = ctx.measureText(text).width + 6;
  ctx.fillStyle = LABEL_BACKGROUND;
  ctx.fillRect(x - 3, y - 7, width, 14);
  ctx.fillStyle = LABEL_TEXT;
  ctx.fillText(text, x, y);
}

/** Time labels along the bottom and a thin bar showing which part of the recording is on screen. */
function drawTimeAxis(ctx: CanvasRenderingContext2D, width: number, height: number, time: NonNullable<OverlayState["time"]>): void {
  const { window, durationSec } = time;
  for (const seconds of timeTicks(window)) {
    const x = ((seconds - window.startSec) / window.spanSec) * width;
    ctx.strokeStyle = GRID;
    ctx.beginPath();
    ctx.moveTo(Math.round(x) + 0.5, height - 26);
    ctx.lineTo(Math.round(x) + 0.5, height - POSITION_BAR_HEIGHT);
    ctx.stroke();
    if (x > 40) drawLabel(ctx, formatSeconds(seconds), x + 4, height - 16);
  }
  const visibleShare = Math.min(window.spanSec / durationSec, 1);
  ctx.fillStyle = TRACK;
  ctx.fillRect(0, height - POSITION_BAR_HEIGHT, width, POSITION_BAR_HEIGHT);
  ctx.fillStyle = THUMB;
  ctx.fillRect((window.startSec / durationSec) * width, height - POSITION_BAR_HEIGHT, Math.max(visibleShare * width, 6), POSITION_BAR_HEIGHT);
}

/** Frequency labels and the playback line, drawn on a 2D canvas over the spectrogram. */
export function drawOverlay(canvas: HTMLCanvasElement, state: OverlayState): void {
  const ratio = window.devicePixelRatio;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("2D canvas is not available");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);

  ctx.font = "11px -apple-system, system-ui, sans-serif";
  ctx.textBaseline = "middle";
  const { minHz, maxHz } = state.view;
  if (state.noteGrid) drawNoteGrid(ctx, width, height, state.view);
  for (const frequency of axisTicks(minHz, maxHz)) {
    const y = height - ((frequency - minHz) / (maxHz - minHz)) * height;
    const labelY = Math.min(Math.max(y, 8), height - 8);
    ctx.strokeStyle = GRID;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(width, Math.round(y) + 0.5);
    ctx.stroke();
    drawLabel(ctx, `${formatFrequency(frequency)}Hz`, 5, labelY);
  }
  if (state.selection !== null) drawSelection(ctx, width, height, state.selection);
  if (state.time !== null) drawTimeAxis(ctx, width, height, state.time);
  drawSounds(ctx, width, state.sounds);
  drawMarkers(ctx, width, height, state.markers);
  if (state.cursor !== null) drawCursor(ctx, width, height, state.cursor);

  if (state.playhead !== null) {
    const x = Math.round(state.playhead * width) + 0.5;
    ctx.strokeStyle = PLAYHEAD_COLOR;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
}
