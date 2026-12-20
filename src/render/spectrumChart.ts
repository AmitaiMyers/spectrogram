import { axisTicks, formatFrequency } from "./scale";

export interface Trace {
  points: { frequencyHz: number; db: number }[];
  /** CSS colour of the line. */
  color: string;
  label: string;
}

/** Matches the design tokens in styles.css. */
const GRID = "rgba(255,255,255,0.10)";
const LABEL = "#a3a3bc";
const DB_STEP = 20;

/**
 * A small line chart of level (dBFS) against frequency, for selection statistics and
 * comparisons. Traces are drawn in order, so the last one sits on top.
 */
export function drawSpectrumChart(
  canvas: HTMLCanvasElement,
  traces: Trace[],
  range: { minHz: number; maxHz: number },
  marker: { frequencyHz: number; color: string } | null,
): void {
  const ratio = window.devicePixelRatio;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("2D canvas is not available");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const all = traces.flatMap((trace) => trace.points.map((p) => p.db));
  if (all.length === 0) return;
  const topDb = Math.ceil(Math.max(...all) / DB_STEP) * DB_STEP;
  const bottomDb = Math.max(Math.floor(Math.min(...all) / DB_STEP) * DB_STEP, topDb - 100);
  const x = (hz: number) => ((hz - range.minHz) / (range.maxHz - range.minHz)) * width;
  const y = (db: number) => ((topDb - Math.max(db, bottomDb)) / (topDb - bottomDb)) * (height - 14);

  ctx.font = "10px -apple-system, system-ui, sans-serif";
  ctx.lineWidth = 1;
  ctx.strokeStyle = GRID;
  ctx.fillStyle = LABEL;
  for (let db = bottomDb; db <= topDb; db += DB_STEP) {
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y(db)) + 0.5);
    ctx.lineTo(width, Math.round(y(db)) + 0.5);
    ctx.stroke();
    ctx.fillText(`${db} dB`, 2, y(db) - 2);
  }
  for (const hz of axisTicks(range.minHz, range.maxHz, 4)) ctx.fillText(formatFrequency(hz), x(hz) + 2, height - 2);

  ctx.lineWidth = 1.5;
  for (const trace of traces) {
    ctx.strokeStyle = trace.color;
    ctx.beginPath();
    trace.points.forEach((point, index) => {
      if (index === 0) ctx.moveTo(x(point.frequencyHz), y(point.db));
      else ctx.lineTo(x(point.frequencyHz), y(point.db));
    });
    ctx.stroke();
  }
  if (marker !== null) {
    ctx.strokeStyle = marker.color;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(Math.round(x(marker.frequencyHz)) + 0.5, 0);
    ctx.lineTo(Math.round(x(marker.frequencyHz)) + 0.5, height - 14);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
