#!/usr/bin/env node
/**
 * Draws the LiftLog mark and writes every icon asset the app needs.
 *
 * Why a script rather than five PNGs dropped in `assets/`:
 *
 * - The mark is **original** and defined here as geometry, so it can be
 *   re-rendered at any size, recoloured from `src/theme.ts`'s accent, and
 *   reviewed as a diff. A binary blob can be none of those things.
 * - There is no image library on this machine (no PIL, no sharp, no canvas),
 *   and adding a native image dependency to an Expo app for five one-off
 *   files would be a poor trade. Node's own `zlib` is all a PNG needs.
 *
 * The mark is a barbell seen from the front: a bar with two plates on each
 * side, in the app's accent orange on its near-black background. It reads at
 * 60pt on a home screen, which is the only size that really matters, and it
 * is deliberately not a letterform - "LL" at icon size is a smudge.
 *
 * Run with `npm run gen:icons`. The outputs are committed, so a clone builds
 * without running it.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(projectRoot, 'assets', 'images');

/** From src/theme.ts. Kept in sync by hand; there are two values. */
const BG = [0x0b, 0x0c, 0x0e];
const ACCENT = [0xff, 0x5a, 0x36];
const WHITE = [0xff, 0xff, 0xff];

/**
 * The mark, in a unit square. Every rectangle is [x0, y0, x1, y1] with a
 * corner radius, so the whole drawing is five rounded rectangles.
 *
 * `scale` shrinks the mark inside its canvas without touching the geometry -
 * an iOS icon wants the mark nearly full-bleed, while Android's adaptive icon
 * crops to a circle and needs it well inside the safe zone.
 */
const BARBELL = [
  // The bar.
  { rect: [0.09, 0.452, 0.91, 0.548], r: 0.035 },
  // Inner plates, the tall pair.
  { rect: [0.255, 0.25, 0.35, 0.75], r: 0.035 },
  { rect: [0.65, 0.25, 0.745, 0.75], r: 0.035 },
  // Outer plates, shorter - this is what makes it read as loaded rather than
  // as a capital I.
  { rect: [0.135, 0.335, 0.225, 0.665], r: 0.03 },
  { rect: [0.775, 0.335, 0.865, 0.665], r: 0.03 },
];

/** Signed "is this point inside the rounded rect" test. */
function insideRoundedRect(x, y, [x0, y0, x1, y1], r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/**
 * Coverage of the mark at one pixel, 0..1, by 4x4 supersampling.
 *
 * Supersampling rather than an analytic edge: with five axis-aligned shapes
 * the only hard part is the corners, and 16 samples puts the error below what
 * a screen can show. It is also about forty lines shorter than exact circle
 * clipping would be.
 */
function coverage(px, py, size, scale) {
  const samples = 4;
  let hits = 0;
  for (let sy = 0; sy < samples; sy += 1) {
    for (let sx = 0; sx < samples; sx += 1) {
      // Into unit space, then out from the centre by 1/scale.
      const ux = (px + (sx + 0.5) / samples) / size;
      const uy = (py + (sy + 0.5) / samples) / size;
      const x = (ux - 0.5) / scale + 0.5;
      const y = (uy - 0.5) / scale + 0.5;
      if (
        BARBELL.some((shape) => insideRoundedRect(x, y, shape.rect, shape.r))
      ) {
        hits += 1;
      }
    }
  }
  return hits / (samples * samples);
}

/**
 * RGBA pixels for one asset.
 *
 * `background` null means transparent, which is what the splash image and the
 * Android foreground want: the platform paints the colour behind them, and a
 * baked-in background would show as a square inside the circle crop.
 */
function renderRgba({ size, scale, foreground, background }) {
  const data = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const alpha = coverage(x, y, size, scale);
      const offset = (y * size + x) * 4;

      if (background) {
        // Composite the mark over the background, so the result is opaque -
        // iOS rejects an icon with transparency.
        for (let channel = 0; channel < 3; channel += 1) {
          data[offset + channel] = Math.round(
            foreground[channel] * alpha + background[channel] * (1 - alpha),
          );
        }
        data[offset + 3] = 255;
      } else {
        data[offset] = foreground[0];
        data[offset + 1] = foreground[1];
        data[offset + 2] = foreground[2];
        data[offset + 3] = Math.round(alpha * 255);
      }
    }
  }

  return data;
}

/* ------------------------------------------------------------------ PNG */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, payload) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), payload]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

/** A minimal 8-bit RGBA PNG: signature, IHDR, one IDAT, IEND. */
function encodePng(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: truecolour with alpha
  // 10..12 stay zero: deflate, adaptive filtering, no interlace.

  // Each scanline is prefixed with its filter type. 0 means "none", which
  // costs a few kilobytes and keeps this function short; these are flat
  // colours, so deflate removes most of the redundancy anyway.
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    const from = y * size * 4;
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, from, from + size * 4);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* --------------------------------------------------------------- outputs */

const assets = [
  {
    // The home-screen icon. Opaque, nearly full-bleed: iOS applies its own
    // rounded-corner mask.
    file: 'icon.png',
    size: 1024,
    scale: 0.82,
    foreground: ACCENT,
    background: BG,
  },
  {
    // The splash image. Transparent, because expo-splash-screen paints
    // `backgroundColor` behind it, and smaller so it does not fill the
    // screen at `imageWidth: 180`.
    file: 'splash-icon.png',
    size: 512,
    scale: 0.78,
    foreground: ACCENT,
    background: null,
  },
  {
    // Android adaptive icon: the foreground is cropped to a circle, so the
    // mark sits well inside the 66% safe zone.
    file: 'android-icon-foreground.png',
    size: 432,
    scale: 0.58,
    foreground: ACCENT,
    background: null,
  },
  {
    file: 'android-icon-background.png',
    size: 432,
    // Scale 0 would divide by zero; a background is the colour alone, so the
    // mark is drawn off-canvas instead by making it tiny.
    scale: 0.0001,
    foreground: BG,
    background: BG,
  },
  {
    // The monochrome layer for Android's themed icons: shape only, any
    // colour the system likes.
    file: 'android-icon-monochrome.png',
    size: 432,
    scale: 0.58,
    foreground: WHITE,
    background: null,
  },
];

for (const asset of assets) {
  const rgba = renderRgba(asset);
  const png = encodePng(rgba, asset.size);
  writeFileSync(join(outDir, asset.file), png);
  console.log(
    `${asset.file.padEnd(32)} ${asset.size}x${asset.size}  ${(png.length / 1024).toFixed(1)} KB`,
  );
}
