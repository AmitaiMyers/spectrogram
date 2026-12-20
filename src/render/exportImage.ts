/**
 * A PNG of exactly what is on screen (spectrogram + axis labels), with a header strip
 * naming the recording and the analysis settings, so the picture makes sense on its own.
 */

/** Matches --color-surface / --color-text / --color-text-muted in styles.css. */
const HEADER_BACKGROUND = "#15151f";
const TITLE_COLOR = "#ededf5";
const DETAIL_COLOR = "#a3a3bc";
const HEADER_HEIGHT_CSS = 56;

export function composeSpectrogramImage(
  spectrogram: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  title: string,
  details: string,
): HTMLCanvasElement {
  if (spectrogram.width !== overlay.width || spectrogram.height !== overlay.height) {
    throw new Error("Spectrogram and overlay canvases differ in size");
  }
  const ratio = window.devicePixelRatio;
  const header = Math.round(HEADER_HEIGHT_CSS * ratio);
  const output = document.createElement("canvas");
  output.width = spectrogram.width;
  output.height = spectrogram.height + header;
  const ctx = output.getContext("2d");
  if (ctx === null) throw new Error("2D canvas is not available");

  ctx.fillStyle = HEADER_BACKGROUND;
  ctx.fillRect(0, 0, output.width, header);
  ctx.textBaseline = "top";
  ctx.fillStyle = TITLE_COLOR;
  ctx.font = `600 ${Math.round(15 * ratio)}px -apple-system, system-ui, sans-serif`;
  ctx.fillText(title, Math.round(12 * ratio), Math.round(10 * ratio));
  ctx.fillStyle = DETAIL_COLOR;
  ctx.font = `${Math.round(12 * ratio)}px -apple-system, system-ui, sans-serif`;
  ctx.fillText(details, Math.round(12 * ratio), Math.round(32 * ratio));

  ctx.drawImage(spectrogram, 0, header);
  ctx.drawImage(overlay, 0, header);
  return output;
}
