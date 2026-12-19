import processorUrl from "./capture-processor.js?url&no-inline";

/**
 * Microphone capture. Raw samples arrive through an AudioWorklet at the device's own
 * sample rate (iPhone Safari delivers wrong data when the AudioContext is forced to
 * another rate, so lower rates are made in software by the Decimator instead).
 */

let sharedContext: AudioContext | null = null;
const contextsWithProcessor = new WeakSet<AudioContext>();

/** The app's AudioContext, at the device rate. Created suspended; tapRunningContext starts it. */
export function appAudioContext(): AudioContext {
  if (sharedContext === null) sharedContext = new AudioContext();
  return sharedContext;
}

/** iOS only lets audio start inside a user tap, so call this from a tap handler. */
export async function tapRunningContext(): Promise<AudioContext> {
  const context = appAudioContext();
  if (context.state !== "running") await context.resume();
  return context;
}

export interface MicCapture {
  sampleRate: number;
  /** Stops the microphone and returns everything recorded, as mono samples. */
  stop(): Float32Array<ArrayBuffer>;
}

export async function startMicCapture(context: AudioContext, onSamples: (samples: Float32Array) => void): Promise<MicCapture> {
  if (!window.isSecureContext) throw new Error("The microphone only works over HTTPS");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  if (!contextsWithProcessor.has(context)) {
    await context.audioWorklet.addModule(processorUrl);
    contextsWithProcessor.add(context);
  }

  const source = context.createMediaStreamSource(stream);
  const capture = new AudioWorkletNode(context, "capture-processor", {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: 1,
    channelCountMode: "explicit",
  });
  // Safari only runs nodes that lead to the speakers, so route through a muted gain.
  const mute = context.createGain();
  mute.gain.value = 0;
  source.connect(capture).connect(mute).connect(context.destination);

  const chunks: Float32Array[] = [];
  capture.port.onmessage = (event: MessageEvent<Float32Array>) => {
    chunks.push(event.data);
    onSamples(event.data);
  };

  return {
    sampleRate: context.sampleRate,
    stop: () => {
      capture.port.onmessage = null;
      source.disconnect();
      capture.disconnect();
      mute.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      return concatenate(chunks);
    },
  };
}

export function concatenate(chunks: Float32Array[]): Float32Array<ArrayBuffer> {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const joined = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return joined;
}
