import { decimatedLength, frameCount, StreamingStft } from "./stft";
import { hopSize, type AnalysisSettings } from "./settings";
import { MaxPooler, quantizeDb, type SpectrogramImage } from "../render/levels";

/** Averages all channels into one. */
export function mixToMono(channels: Float32Array<ArrayBuffer>[]): Float32Array<ArrayBuffer> {
  const first = channels[0];
  if (first === undefined) throw new Error("Audio has no channels");
  if (channels.length === 1) return first;
  const mono = new Float32Array(first.length);
  for (const channel of channels) {
    if (channel.length !== first.length) throw new Error("Audio channels differ in length");
    for (let i = 0; i < mono.length; i++) mono[i] = mono[i]! + channel[i]! / channels.length;
  }
  return mono;
}

export function audioBufferToMono(buffer: AudioBuffer): Float32Array<ArrayBuffer> {
  const channels: Float32Array<ArrayBuffer>[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return mixToMono(channels);
}

/** Whether a recording is long enough for at least one analysis window. */
export function canAnalyze(sampleCount: number, analysis: AnalysisSettings): boolean {
  return frameCount(decimatedLength(sampleCount, analysis.decimation), analysis.fftSize, hopSize(analysis)) > 0;
}

/**
 * Spectrogram of a whole recording, one column per analysis frame. Only when a recording
 * has more frames than `maxColumns` (a GPU memory limit) are neighbouring frames merged.
 */
export function analyzeSamples(
  samples: Float32Array,
  deviceRate: number,
  analysis: AnalysisSettings,
  maxColumns: number,
): SpectrogramImage {
  if (maxColumns <= 0) throw new Error(`maxColumns must be positive, got ${maxColumns}`);
  const frames = frameCount(decimatedLength(samples.length, analysis.decimation), analysis.fftSize, hopSize(analysis));
  if (frames === 0) throw new Error("Recording is too short to analyze with this window size");
  const bins = analysis.fftSize / 2;
  const columns = Math.min(frames, maxColumns);
  const levels = new Uint8Array(columns * bins);
  const frameLevels = new Uint8Array(bins);
  const pooler = new MaxPooler(bins, (pooled, column) => levels.set(pooled, column * bins));
  const stft = new StreamingStft(analysis, deviceRate, (spectrumDb, frameIndex) => {
    pooler.add(quantizeDb(spectrumDb, frameLevels), Math.floor((frameIndex * columns) / frames));
  });
  stft.push(samples);
  pooler.flush();
  if (stft.frames !== frames) throw new Error(`Expected ${frames} frames, analysed ${stft.frames}`);
  const secondsPerFrame = hopSize(analysis) / (deviceRate / analysis.decimation);
  return { columns, bins, levels, secondsPerColumn: (secondsPerFrame * frames) / columns };
}

export async function decodeRecording(context: AudioContext, blob: Blob): Promise<AudioBuffer> {
  return context.decodeAudioData(await blob.arrayBuffer());
}
