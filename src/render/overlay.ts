import { axisTicks, formatFrequency } from "./scale";
import type { FrequencyView } from "./zoom";

/** Matches --color-primary in styles.css. */
const PLAYHEAD_COLOR = "#5ee7ff";

export interface OverlayState {
  view: FrequencyView;
  /** 0..1 across the view, or null when nothing is playing. */
  playhead: number | null;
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
  for (const frequency of axisTicks(minHz, maxHz)) {
    const y = height - ((frequency - minHz) / (maxHz - minHz)) * height;
    const labelY = Math.min(Math.max(y, 8), height - 8);
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(width, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    const label = `${formatFrequency(frequency)}Hz`;
    ctx.fillRect(2, labelY - 7, ctx.measureText(label).width + 6, 14);
    ctx.fillStyle = "#e8e8f0";
    ctx.fillText(label, 5, labelY);
  }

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
