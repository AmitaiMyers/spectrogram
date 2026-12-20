# Spectrogram

A PWA for iPhone that records sound and shows its frequencies as a spectrogram.

Live: https://amitaimyers.github.io/spectrogram/

## What it does (POC)

- **Record** shows a live, scrolling spectrogram while you record.
- When you stop, the whole recording's spectrogram is drawn and the recording is saved on the phone (IndexedDB).
- Saved recordings are listed; open one to see its spectrogram and play it back with a moving playhead.
- 0 to 20 kHz, capped at half the analysis sample rate when that is lower (the app says so).
- Settings sheet (remembered): presets, brightness, contrast, sample rate, window size, window shape, overlap.
- Installable (Share → Add to Home Screen) and works offline.

## Shaping the spectrogram

| Setting | What it changes |
|---|---|
| Window size (FFT size) | The main sharp-vs-wide control. Frequency step = sample rate / size. Bigger windows draw thin, precise frequency lines but blur timing; small windows show exact onsets but wide frequency bands. |
| Sample rate | Divides the device rate in software (low-pass filter, then keep every Nth sample). Lower rate = lower top frequency but finer Hz per step for the same window size. |
| Window shape | Hann is balanced; Blackman-Harris has the least leakage (cleanest lines, slightly wider peak); Rectangular has the narrowest peak but smears energy across the spectrum. |
| Overlap | How much consecutive windows share. More overlap = smoother movement in time; it does not change frequency sharpness. |
| Brightness, contrast | Display only: which loudness is black and how wide the loudness span is. |

Presets: **Sharp pitch** (8192, Blackman-Harris, 87.5 %), **Balanced** (2048, Hann, 75 %),
**Sharp timing** (256, Hann, 75 %).

Recordings are saved as uncompressed WAV, so no codec cuts or smears high frequencies.

Design system: [docs/design-system.md](docs/design-system.md).

## Layout

```
src/audio/      audio capture and the feature pipeline
  micCapture.ts + capture-processor.js  raw mic samples through an AudioWorklet
  decimate.ts     software sample-rate reduction
  windows.ts, fft.ts  window shapes and FFT -> dB spectrum
  stft.ts         StreamingStft: the same frames for live audio and saved recordings
  settings.ts     analysis/display settings, presets, validation
  analyzeRecording.ts, wav.ts  saved recordings -> spectrogram image; WAV files
src/render/     drawing only
  webglSpectrogram.ts WebGL2 ring-buffer texture; brightness/contrast in the shader
  levels.ts, scale.ts, colormap.ts, overlay.ts
src/storage/    recordings in IndexedDB
src/ui/         settings sheet, formatting
src/main.ts     UI wiring
```

Both the live view and saved recordings produce the same dB spectrum frames from `StreamingStft`.

## Identifying sounds

"Identify sounds" (saved recordings) and "Name sounds" (live) run
[YAMNet](https://github.com/tensorflow/models/tree/master/research/audioset/yamnet), Google's
AudioSet classifier with 521 everyday sound classes, on the phone through
[MediaPipe Tasks Audio](https://ai.google.dev/edge/mediapipe/solutions/audio/audio_classifier/web_js).
Both are Apache-2.0 licensed. The model (`public/sound-model/yamnet.tflite`) and the WebAssembly
runtime (copied from `node_modules` by `scripts/copy-sound-runtime.mjs` before dev and build) are
served by this app. They are downloaded on first use only and then cached for offline use.

`src/audio/soundClassifier.ts` labels each 0.975 s window; `src/analysis/soundEvents.ts` joins
neighbouring windows with the same confident label into events shown on the spectrogram.

## Develop

```
npm install
npm run dev       # local dev server
npm test          # unit tests
npm run build
npm run e2e       # browser tests (Chromium, desktop and iPhone sizes, fake microphone)
npm run icons     # regenerate icons in public/icons
```

Pushing to `main` runs the tests and deploys to GitHub Pages (Settings → Pages → Source: GitHub Actions).
