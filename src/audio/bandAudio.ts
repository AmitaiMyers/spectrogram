import type { Selection } from "../analysis/selection";

/** Bands narrower than the full range are filtered with two stacked biquads per edge (24 dB/octave). */
const STAGES = 2;
/** Edges this close to 0 Hz or to the top are left open. */
const OPEN_LOW_HZ = 20;
const OPEN_HIGH_SHARE = 0.98;

/**
 * Routes `input` through a band-pass for the selection's frequency band and returns the
 * last node, so what you hear (and export) is only the selected band.
 */
export function connectBand(context: BaseAudioContext, input: AudioNode, selection: Selection, nyquist: number): AudioNode {
  let node = input;
  const addFilter = (type: BiquadFilterType, frequency: number) => {
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = Math.SQRT1_2;
    node.connect(filter);
    node = filter;
  };
  for (let stage = 0; stage < STAGES; stage++) {
    if (selection.minHz > OPEN_LOW_HZ) addFilter("highpass", selection.minHz);
    if (selection.maxHz < nyquist * OPEN_HIGH_SHARE) addFilter("lowpass", selection.maxHz);
  }
  return node;
}

/** The selected stretch and band as mono samples, rendered offline with the same filters as playback. */
export async function renderSelection(samples: Float32Array<ArrayBuffer>, sampleRate: number, selection: Selection): Promise<Float32Array<ArrayBuffer>> {
  const start = Math.floor(selection.startSec * sampleRate);
  const end = Math.min(samples.length, Math.ceil(selection.endSec * sampleRate));
  if (end <= start) throw new Error("Selection holds no audio");
  const offline = new OfflineAudioContext(1, end - start, sampleRate);
  const buffer = offline.createBuffer(1, end - start, sampleRate);
  buffer.copyToChannel(samples.subarray(start, end), 0);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  connectBand(offline, source, selection, sampleRate / 2).connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}
