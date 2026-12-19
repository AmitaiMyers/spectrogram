/** "Magma"-style palette: black -> purple -> orange -> pale yellow. */
const STOPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.0, 0, 0, 4],
  [0.15, 28, 16, 68],
  [0.3, 79, 18, 123],
  [0.45, 129, 37, 129],
  [0.6, 181, 54, 122],
  [0.75, 229, 80, 100],
  [0.88, 251, 135, 97],
  [1.0, 252, 253, 191],
];

/** 256 RGBA entries, one per level, ready to upload as a 256x1 texture. */
export function buildColormap(): Uint8Array {
  const lut = new Uint8Array(256 * 4);
  for (let level = 0; level < 256; level++) {
    const t = level / 255;
    const upper = STOPS.findIndex(([stop]) => stop >= t);
    const [t1, r1, g1, b1] = STOPS[upper]!;
    const [t0, r0, g0, b0] = STOPS[Math.max(upper - 1, 0)]!;
    const mix = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
    lut.set(
      [Math.round(r0 + (r1 - r0) * mix), Math.round(g0 + (g1 - g0) * mix), Math.round(b0 + (b1 - b0) * mix), 255],
      level * 4,
    );
  }
  return lut;
}
