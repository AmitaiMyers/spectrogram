import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import wabtInit from "wabt";

const RUNTIME = "node_modules/@mediapipe/tasks-audio/wasm";

// iPhone Safari rejects WebAssembly that uses relaxed SIMD ("relaxed simd instructions not
// supported"), so every runtime build the app serves must parse without it.
describe("sound classifier runtime", () => {
  it.each(["audio_wasm_internal.wasm", "audio_wasm_nosimd_internal.wasm"])("%s runs without relaxed SIMD", async (file) => {
    const wabt = await wabtInit();
    const parse = () =>
      wabt
        .readWasm(readFileSync(`${RUNTIME}/${file}`), {
          simd: true,
          relaxed_simd: false,
          exceptions: true,
          bulk_memory: true,
          mutable_globals: true,
          sat_float_to_int: true,
          sign_extension: true,
          multi_value: true,
          reference_types: true,
          tail_call: true,
          threads: true,
        })
        .validate();
    expect(parse).not.toThrow();
  });
});
