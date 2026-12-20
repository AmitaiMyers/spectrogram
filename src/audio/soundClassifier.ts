/**
 * Names sounds with YAMNet (Google's AudioSet model, 521 everyday sound classes) running on the
 * phone through MediaPipe's WebAssembly runtime. Both the runtime and the model are served by
 * this app and cached after the first use, so identification also works offline.
 */
import type { AudioClassifier, AudioClassifierResult } from "@mediapipe/tasks-audio";
import type { ClassifiedChunk } from "../analysis/soundEvents";

/** YAMNet looks at 0.975 s of audio at a time. */
export const CLASSIFIER_WINDOW_SEC = 0.975;
/** Labels kept per window; enough to show runners-up later without much cost. */
const LABELS_PER_WINDOW = 3;
/** Windows classified per call on a recording, so the screen can update between calls. */
const WINDOWS_PER_BLOCK = 8;

export class SoundClassifier {
  private constructor(private readonly classifier: AudioClassifier) {}

  /** Downloads (first time) and starts the classifier. `baseUrl` is where the app is served from. */
  static async load(baseUrl: string): Promise<SoundClassifier> {
    const { AudioClassifier, FilesetResolver } = await import("@mediapipe/tasks-audio");
    const runtime = await FilesetResolver.forAudioTasks(`${baseUrl}sound-model/runtime`);
    const classifier = await AudioClassifier.createFromOptions(runtime, {
      baseOptions: { modelAssetPath: `${baseUrl}sound-model/yamnet.tflite` },
      maxResults: LABELS_PER_WINDOW,
    });
    return new SoundClassifier(classifier);
  }

  /** Labels for each window of `samples`, with times counted from `offsetSec`. */
  classify(samples: Float32Array, sampleRate: number, offsetSec = 0): ClassifiedChunk[] {
    return toChunks(this.classifier.classify(samples, sampleRate), samples.length / sampleRate, offsetSec);
  }

  /**
   * Classifies a whole recording a few seconds at a time, reporting progress (0..1) and waiting
   * on `yieldToScreen` between blocks so the app stays responsive on long recordings.
   */
  async classifyRecording(
    samples: Float32Array,
    sampleRate: number,
    onProgress: (share: number) => void,
    yieldToScreen: () => Promise<void>,
  ): Promise<ClassifiedChunk[]> {
    const blockLength = Math.round(WINDOWS_PER_BLOCK * CLASSIFIER_WINDOW_SEC * sampleRate);
    const chunks: ClassifiedChunk[] = [];
    for (let start = 0; start < samples.length; start += blockLength) {
      const block = samples.subarray(start, Math.min(start + blockLength, samples.length));
      chunks.push(...this.classify(block, sampleRate, start / sampleRate));
      onProgress(Math.min(1, (start + block.length) / samples.length));
      await yieldToScreen();
    }
    return chunks;
  }
}

/**
 * Turns the classifier's results into timed chunks. The classifier can add a result that starts
 * exactly where the audio ends (a padded, empty window); it holds no sound and is dropped.
 */
export function toChunks(results: AudioClassifierResult[], durationSec: number, offsetSec: number): ClassifiedChunk[] {
  const chunks: ClassifiedChunk[] = [];
  for (const result of results) {
    if (result.timestampMs === undefined) throw new Error("The classifier gave a result without a time");
    const startSec = result.timestampMs / 1000;
    if (startSec >= durationSec) continue;
    const head = result.classifications[0];
    if (head === undefined) throw new Error("The classifier gave a result without labels");
    chunks.push({
      startSec: offsetSec + startSec,
      endSec: offsetSec + Math.min(startSec + CLASSIFIER_WINDOW_SEC, durationSec),
      labels: head.categories.map((category) => ({ label: category.categoryName, score: category.score })),
    });
  }
  return chunks;
}
