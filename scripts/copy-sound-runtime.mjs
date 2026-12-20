// Copies the sound classifier's WebAssembly runtime out of node_modules so the app serves it
// itself (works offline once cached, and needs no third-party CDN). Runs before dev and build.
import { copyFileSync, mkdirSync } from "node:fs";

const SOURCE = "node_modules/@mediapipe/tasks-audio/wasm";
const TARGET = "public/sound-model/runtime";
// The SIMD build, and the build MediaPipe falls back to where SIMD is missing. Version 1.1.1 is
// pinned because later builds need relaxed SIMD, which iPhone Safari cannot run.
export const RUNTIME_FILES = [
  "audio_wasm_internal.js",
  "audio_wasm_internal.wasm",
  "audio_wasm_nosimd_internal.js",
  "audio_wasm_nosimd_internal.wasm",
];

mkdirSync(TARGET, { recursive: true });
for (const file of RUNTIME_FILES) copyFileSync(`${SOURCE}/${file}`, `${TARGET}/${file}`);
console.log(`Copied the sound classifier runtime to ${TARGET}`);
