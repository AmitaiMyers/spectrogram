/**
 * Analysis window shapes. The shape trades how narrow a pure tone looks
 * (main lobe width) against how much energy leaks into nearby frequencies.
 */
export type WindowKind = "hann" | "hamming" | "blackman-harris" | "rectangular";

export const WINDOW_KINDS: readonly WindowKind[] = ["hann", "hamming", "blackman-harris", "rectangular"];

export function windowValues(kind: WindowKind, size: number): Float32Array {
  const values = new Float32Array(size);
  const step = (2 * Math.PI) / (size - 1);
  for (let i = 0; i < size; i++) {
    const x = step * i;
    switch (kind) {
      case "hann":
        values[i] = 0.5 - 0.5 * Math.cos(x);
        break;
      case "hamming":
        values[i] = 0.54 - 0.46 * Math.cos(x);
        break;
      case "blackman-harris":
        values[i] = 0.35875 - 0.48829 * Math.cos(x) + 0.14128 * Math.cos(2 * x) - 0.01168 * Math.cos(3 * x);
        break;
      case "rectangular":
        values[i] = 1;
        break;
    }
  }
  return values;
}
