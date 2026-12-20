// Copies the sound classifier's WebAssembly runtime out of node_modules so the app serves it
// itself (works offline once cached, and needs no third-party CDN). Runs before dev and build.
import { copyFileSync, mkdirSync } from "node:fs";

const SOURCE = "node_modules/@mediapipe/tasks-audio/wasm";
const TARGET = "public/sound-model/runtime";
const FILES = ["audio_wasm_internal.js", "audio_wasm_internal.wasm"];

mkdirSync(TARGET, { recursive: true });
for (const file of FILES) copyFileSync(`${SOURCE}/${file}`, `${TARGET}/${file}`);
console.log(`Copied the sound classifier runtime to ${TARGET}`);
