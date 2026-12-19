import { SpectrumAnalyzer } from "./fft";
import { frameCount, stftFrames } from "./stft";
import { FFT_SIZE, RECORDING_HOP } from "./constants";
import { buildSpectrogramImage, type SpectrogramImage } from "../render/levels";

/** Averages all channels into one. */
export function mixToMono(channels: Float32Array[]): Float32Array {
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

export function audioBufferToMono(buffer: AudioBuffer): Float32Array {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return mixToMono(channels);
}

/** Spectrogram of a whole recording, squeezed into at most `maxColumns` columns. */
export function analyzeSamples(samples: Float32Array, maxColumns: number): SpectrogramImage {
  const analyzer = new SpectrumAnalyzer(FFT_SIZE);
  const frames = frameCount(samples.length, FFT_SIZE, RECORDING_HOP);
  return buildSpectrogramImage(stftFrames(samples, analyzer, RECORDING_HOP), frames, analyzer.binCount, maxColumns);
}

export async function decodeRecording(context: AudioContext, blob: Blob): Promise<AudioBuffer> {
  return context.decodeAudioData(await blob.arrayBuffer());
}
