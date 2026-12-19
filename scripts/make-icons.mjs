// Draws the app icons (a small spectrogram) as PNG files in public/icons.
// Run with: npm run icons
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT_DIR = new URL("../public/icons/", import.meta.url);
const BACKGROUND = [11, 11, 18];
const PALETTE = [
  [28, 16, 68],
  [79, 18, 123],
  [129, 37, 129],
  [181, 54, 122],
  [229, 80, 100],
  [251, 135, 97],
  [252, 253, 191],
];

function crc32(bytes) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type, data) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])), 0);
  return Buffer.concat([header, data, crc]);
}

function encodePng(size, pixelAt) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) raw.set(pixelAt(x / size, y / size), y * (size * 3 + 1) + 1 + x * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** Vertical bars whose height and colour follow a few "harmonics", inside `margin` of the edge. */
function spectrogramIcon(margin) {
  const bars = 9;
  return (u, v) => {
    const inner = (value) => (value - margin) / (1 - 2 * margin);
    const x = inner(u);
    const y = inner(v);
    if (x < 0 || x >= 1 || y < 0 || y >= 1) return BACKGROUND;
    const bar = Math.floor(x * bars);
    if (x * bars - bar > 0.72) return BACKGROUND;
    const height = 0.35 + 0.6 * Math.abs(Math.sin(bar * 1.3 + 0.6));
    const level = 1 - y;
    if (level > height) return BACKGROUND;
    return PALETTE[Math.min(PALETTE.length - 1, Math.floor((level / height) * PALETTE.length))];
  };
}

mkdirSync(OUT_DIR, { recursive: true });
const icons = [
  ["icon-192.png", 192, 0.12],
  ["icon-512.png", 512, 0.12],
  ["icon-maskable-512.png", 512, 0.22],
  ["apple-touch-icon.png", 180, 0.14],
  ["favicon.png", 48, 0.08],
];
for (const [name, size, margin] of icons) {
  writeFileSync(new URL(name, OUT_DIR), encodePng(size, spectrogramIcon(margin)));
}
console.log(`Wrote ${icons.length} icons`);
