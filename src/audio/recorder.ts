/** Microphone capture: one AudioContext for the app, plus MediaRecorder for saving. */

/** iPhone Safari records AAC in MP4; Chrome and Firefox record Opus in WebM. */
const MIME_TYPE_PREFERENCE = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];

export function pickRecordingMimeType(isSupported: (mimeType: string) => boolean): string {
  const mimeType = MIME_TYPE_PREFERENCE.find(isSupported);
  if (mimeType === undefined) throw new Error("This browser cannot record audio (no supported MediaRecorder format)");
  return mimeType;
}

let sharedContext: AudioContext | null = null;

/**
 * The app's AudioContext. iOS only lets audio start inside a user tap,
 * so call this from a tap handler.
 */
export async function audioContextFromTap(): Promise<AudioContext> {
  if (sharedContext === null) sharedContext = new AudioContext();
  if (sharedContext.state !== "running") await sharedContext.resume();
  return sharedContext;
}

export interface MicSession {
  analyser: AnalyserNode;
  mimeType: string;
  /** Stops the mic and resolves with the recorded audio. */
  stop(): Promise<Blob>;
}

export async function startMicSession(context: AudioContext, analyserSize: number): Promise<MicSession> {
  if (!window.isSecureContext) throw new Error("The microphone only works over HTTPS");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });

  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = analyserSize;
  analyser.smoothingTimeConstant = 0;
  // Safari only runs nodes that lead to the speakers, so feed the analyser into a muted gain.
  const mute = context.createGain();
  mute.gain.value = 0;
  source.connect(analyser).connect(mute).connect(context.destination);

  const mimeType = pickRecordingMimeType((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 256_000 });
  const chunks: Blob[] = [];
  recorder.addEventListener("dataavailable", (event) => chunks.push(event.data));
  recorder.start();

  return {
    analyser,
    mimeType,
    stop: () =>
      new Promise<Blob>((resolve) => {
        recorder.addEventListener("stop", () => {
          stream.getTracks().forEach((track) => track.stop());
          source.disconnect();
          mute.disconnect();
          resolve(new Blob(chunks, { type: mimeType }));
        });
        recorder.stop();
      }),
  };
}
