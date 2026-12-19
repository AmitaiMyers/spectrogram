# Spectrogram

A PWA for iPhone that records sound and shows its frequencies as a spectrogram.

Live: https://amitaimyers.github.io/spectrogram/

## What it does (POC)

- **Record** shows a live, scrolling spectrogram while you record.
- When you stop, the whole recording's spectrogram is drawn and the recording is saved on the phone (IndexedDB).
- Saved recordings are listed; open one to see its spectrogram and play it back with a moving playhead.
- 0 to 20 kHz, capped at half the device's sample rate when that is lower (the app says so).
- Linear / log frequency axis toggle (remembered).
- Installable (Share → Add to Home Screen) and works offline.

## Layout

```
src/audio/      audio capture and the feature pipeline
  fft.ts          windowed FFT -> dB spectrum (shared by live and saved views)
  stft.ts         frames of a whole recording
  liveSpectrum.ts live dB frames from the mic, one per screen refresh
  recorder.ts     AudioContext from a tap, mic + MediaRecorder (MP4/AAC on iPhone)
  analyzeRecording.ts decode a saved recording into a spectrogram image
src/render/     drawing only
  webglSpectrogram.ts WebGL2 ring-buffer texture; linear/log mapping in the shader
  levels.ts, scale.ts, colormap.ts, overlay.ts
src/storage/    recordings in IndexedDB
src/main.ts     UI wiring
```

Both the live view and saved recordings produce the same dB spectrum frames, so a
sound detection / identification stage can subscribe to `LiveSpectrum` frames or
`stftFrames()` without touching the renderer.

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
