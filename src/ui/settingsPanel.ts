import {
  BRIGHTNESS_RANGE,
  DEFAULT_SETTINGS,
  FFT_SIZES,
  OVERLAPS,
  PRESETS,
  RANGE_DB_RANGE,
  decimationsFor,
  matchingPreset,
  resolution,
  type Settings,
} from "../audio/settings";
import { WINDOW_KINDS, type WindowKind } from "../audio/windows";
import { displayMaxFrequency, formatHz } from "../render/scale";
import { formatMs } from "./format";

const WINDOW_LABELS: Record<WindowKind, string> = {
  hann: "Hann (balanced)",
  hamming: "Hamming (slightly narrower peaks)",
  "blackman-harris": "Blackman-Harris (cleanest)",
  rectangular: "Rectangular (narrowest, most smearing)",
};

export interface SettingsPanelElements {
  panel: HTMLElement;
  openButton: HTMLButtonElement;
  closeButton: HTMLButtonElement;
  presets: HTMLElement;
  presetHint: HTMLParagraphElement;
  brightness: HTMLInputElement;
  brightnessValue: HTMLOutputElement;
  contrast: HTMLInputElement;
  contrastValue: HTMLOutputElement;
  fftSize: HTMLSelectElement;
  sampleRate: HTMLSelectElement;
  windowShape: HTMLSelectElement;
  overlap: HTMLSelectElement;
  reset: HTMLButtonElement;
}

function option(value: string, label: string): HTMLOptionElement {
  return Object.assign(document.createElement("option"), { value, textContent: label });
}

/** Contrast slider runs the other way from the loudness span: right = narrower span = more contrast. */
function contrastToRange(contrast: number): number {
  return RANGE_DB_RANGE.max + RANGE_DB_RANGE.min - contrast;
}

function setRange(input: HTMLInputElement, range: { min: number; max: number; step: number }): void {
  input.min = String(range.min);
  input.max = String(range.max);
  input.step = String(range.step);
}

/**
 * The settings panel, docked under the spectrogram so every change is seen as it is made.
 * It shows `current()` and reports every change through `onChange`; the caller stores
 * the settings and calls `sync` to refresh the controls.
 */
export function createSettingsPanel(
  ui: SettingsPanelElements,
  deviceRate: number,
  maxBins: number,
  current: () => Settings,
  onChange: (next: Settings) => void,
): { sync(): void } {
  setRange(ui.brightness, BRIGHTNESS_RANGE);
  setRange(ui.contrast, RANGE_DB_RANGE);
  ui.windowShape.replaceChildren(...WINDOW_KINDS.map((kind) => option(kind, WINDOW_LABELS[kind])));
  ui.overlap.replaceChildren(...OVERLAPS.map((value) => option(String(value), `${value * 100}%`)));
  ui.sampleRate.replaceChildren(
    ...decimationsFor(deviceRate).map((factor) => {
      const rate = deviceRate / factor;
      return option(String(factor), `${formatHz(rate)} · up to ${formatHz(displayMaxFrequency(rate))}`);
    }),
  );

  const presetButtons = PRESETS.map((preset) => {
    const button = Object.assign(document.createElement("button"), {
      type: "button",
      className: "segment",
      textContent: preset.label,
    });
    button.dataset.preset = preset.id;
    button.addEventListener("click", () => {
      const settings = current();
      onChange({ ...settings, analysis: { ...preset.analysis, decimation: settings.analysis.decimation } });
    });
    return button;
  });
  ui.presets.replaceChildren(...presetButtons);

  const changeAnalysis = (patch: Partial<Settings["analysis"]>) => {
    const settings = current();
    onChange({ ...settings, analysis: { ...settings.analysis, ...patch } });
  };
  const changeDisplay = (patch: Partial<Settings["display"]>) => {
    const settings = current();
    onChange({ ...settings, display: { ...settings.display, ...patch } });
  };

  ui.brightness.addEventListener("input", () => changeDisplay({ brightnessDb: Number(ui.brightness.value) }));
  ui.contrast.addEventListener("input", () => changeDisplay({ rangeDb: contrastToRange(Number(ui.contrast.value)) }));
  ui.fftSize.addEventListener("change", () => changeAnalysis({ fftSize: Number(ui.fftSize.value) }));
  ui.sampleRate.addEventListener("change", () => changeAnalysis({ decimation: Number(ui.sampleRate.value) }));
  ui.windowShape.addEventListener("change", () => changeAnalysis({ window: ui.windowShape.value as WindowKind }));
  ui.overlap.addEventListener("change", () => changeAnalysis({ overlap: Number(ui.overlap.value) }));
  ui.reset.addEventListener("click", () => onChange(DEFAULT_SETTINGS));
  const setOpen = (open: boolean) => {
    ui.panel.hidden = !open;
    document.body.classList.toggle("settings-open", open);
    ui.openButton.setAttribute("aria-expanded", String(open));
    // Bring the spectrogram and the top of the panel into view together.
    if (open) window.scrollTo({ top: 0, behavior: "smooth" });
  };
  ui.openButton.addEventListener("click", () => setOpen(ui.panel.hidden === true));
  ui.closeButton.addEventListener("click", () => setOpen(false));

  const sync = () => {
    const { analysis, display } = current();
    const rate = deviceRate / analysis.decimation;
    ui.fftSize.replaceChildren(
      ...FFT_SIZES.filter((size) => size / 2 <= maxBins).map((size) =>
        option(String(size), `${size} · ${formatHz(rate / size)} steps · ${formatMs((size / rate) * 1000)}`),
      ),
    );
    ui.fftSize.value = String(analysis.fftSize);
    ui.sampleRate.value = String(analysis.decimation);
    ui.windowShape.value = analysis.window;
    ui.overlap.value = String(analysis.overlap);
    ui.brightness.value = String(display.brightnessDb);
    ui.brightnessValue.value = `${display.brightnessDb > 0 ? "+" : ""}${display.brightnessDb} dB`;
    ui.contrast.value = String(contrastToRange(display.rangeDb));
    ui.contrastValue.value = `${display.rangeDb} dB span`;

    const presetId = matchingPreset(analysis);
    for (const button of presetButtons) button.setAttribute("aria-pressed", String(button.dataset.preset === presetId));
    const preset = PRESETS.find((p) => p.id === presetId);
    const { hzPerBin, windowMs } = resolution(analysis, deviceRate);
    ui.presetHint.textContent = `${preset === undefined ? "Custom settings." : preset.hint} Now: ${formatHz(hzPerBin)} steps, ${formatMs(windowMs)} window.`;
  };
  return { sync };
}
