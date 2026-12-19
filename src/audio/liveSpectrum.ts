import { SpectrumAnalyzer } from "./fft";

/**
 * Reads the newest audio from an AnalyserNode once per screen refresh and
 * hands each dB spectrum to `onFrame`. This is the live feature stream:
 * the renderer consumes it now, and a sound detector can subscribe later.
 */
export class LiveSpectrum {
  private readonly analyzer: SpectrumAnalyzer;
  private readonly samples: Float32Array<ArrayBuffer>;
  private frameRequest: number | null = null;

  constructor(
    private readonly analyser: AnalyserNode,
    private readonly onFrame: (spectrumDb: Float32Array) => void,
  ) {
    this.analyzer = new SpectrumAnalyzer(analyser.fftSize);
    this.samples = new Float32Array(analyser.fftSize);
  }

  start(): void {
    if (this.frameRequest !== null) throw new Error("Live spectrum is already running");
    const tick = (): void => {
      this.analyser.getFloatTimeDomainData(this.samples);
      this.onFrame(this.analyzer.spectrumDb(this.samples, 0));
      this.frameRequest = requestAnimationFrame(tick);
    };
    this.frameRequest = requestAnimationFrame(tick);
  }

  stop(): void {
    if (this.frameRequest === null) throw new Error("Live spectrum is not running");
    cancelAnimationFrame(this.frameRequest);
    this.frameRequest = null;
  }
}
