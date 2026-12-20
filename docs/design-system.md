# Spectrogram design system

## Design language
Dark, quiet chrome so the spectrogram is the brightest thing on screen. One accent colour
(cyan) for focus and selection, one action colour (coral red) for recording. Rounded cards,
soft borders, no heavy shadows. The spectrogram palette (magma: black → purple → orange →
pale yellow) sets the tone; UI colours are taken from the same family.

## Colour tokens (all text pairs meet WCAG AA on their background)
| Token | Value | Use |
|---|---|---|
| `--color-bg` | #0B0B12 | page |
| `--color-surface` | #15151F | cards, sheet |
| `--color-surface-raised` | #1F1F2D | buttons, inputs |
| `--color-border` | rgba(255,255,255,0.08) | hairlines |
| `--color-text` | #EDEDF5 | primary text (16:1) |
| `--color-text-muted` | #A3A3BC | secondary text (7.4:1) |
| `--color-primary` | #5EE7FF | focus ring, selection, playhead, slider fill |
| `--color-secondary` | #F7A35C | preset highlight, secondary emphasis |
| `--color-record` | #FF4D5E | record action |
| `--color-success` | #4ADE80 | "Saved" feedback |
| `--color-sound` | #5EEAD4 | Sounds named by the classifier (event bars, "Sounds found", live label) |
| `--color-danger` | #FF6B7A | errors, delete |

## Typography
System stack (SF Pro on iPhone). Scale: 12 / 13 / 15 / 17 / 22 / 28 px.
Weights 400 body, 500 labels, 600 titles and buttons. Numbers use tabular figures so
timers and readouts do not jitter.

## Spacing and shape
4 px grid: 4, 8, 12, 16, 24, 32. Card padding 16. Radii: 10 (inputs), 14 (buttons),
20 (cards, sheet), full (record button, chips). Touch targets at least 44 × 44 px.

## Motion
Fast 120 ms, base 200 ms, sheet 280 ms, easing `cubic-bezier(0.2, 0.8, 0.2, 1)`.
All motion is off under `prefers-reduced-motion`.

## Component states
- **Buttons:** hover lightens surface; pressed scales to 0.96; focus-visible shows a 2 px
  cyan ring; disabled at 40 % opacity with no pointer events.
- **Record button:** idle = coral circle with a dot; recording = white circle with a coral
  square and a soft pulsing ring; working (saving) = spinner, disabled.
- **Spectrogram card:** empty hint; "Analyzing…" overlay with a spinner while a recording
  is re-analysed; playhead line while playing.
- **Toasts:** short bottom message for "Saved" (success) and errors (danger), announced
  through an `aria-live` region, auto-hide after 3 s (errors stay until dismissed).
- **Sliders and selects:** live value readout next to the label; changes apply instantly.
- **Recording rows:** selected row has a cyan outline; delete asks for confirmation.
- **Frequency range chips:** Full / 0–8k / 0–4k / 0–1k under the spectrogram; the chip that
  matches the current view is highlighted cyan, none when the view was zoomed by hand.
- **Zoom gestures:** pinch (two fingers, vertical) zooms around the fingers; one-finger drag
  moves up and down; double-tap returns to the full range; mouse wheel and drag on desktop.
  The axis labels re-space themselves as you zoom. When the zoom is finer than the analysis
  can resolve, an amber tip suggests Sharp pitch or a lower sample rate.
- **Time scrolling (saved recordings):** recordings open at the live view's time scale
  (50 columns a second), never squeezed to the screen width. Drag sideways to scroll,
  pinch sideways (or Ctrl/trackpad-pinch on desktop) to zoom in time. Time labels run
  along the bottom, a thin cyan bar shows which part of the recording is on screen, the
  line under the readout says "2s to 10s of 42s", and the view follows the playhead.
- **Settings panel:** opens docked under the spectrogram (not over it); the spectrogram
  card stays pinned at the top while the panel scrolls, so every change is seen live.

## User journey
1. Open the app → spectrogram card, big Record button in the bottom bar (thumb reach).
2. Tap Record → live scrolling spectrogram, timer in the status chip.
3. Tap Stop → "Saved" toast, the whole recording is drawn, Play becomes available.
4. Tap a range chip, pinch or drag to zoom into the frequencies that matter.
5. Tap Settings → panel under the spectrogram: pick a preset (Sharp pitch / Balanced /
   Sharp timing) or fine-tune while watching the spectrogram redraw; Done closes it.
6. Scroll to "Saved on this phone" → tap a recording to view and play it.

## Accessibility
Semantic HTML first (`button`, `dialog`, `label`, `input type=range`, `select`).
Every control has a visible label; status changes go to an `aria-live="polite"` region;
the spectrogram canvas has a text description that updates with the current view;
visible focus everywhere.
