#!/usr/bin/env node
/**
 * Rasterize images/ZenGiraffe2.png → public web icon set.
 * Uses the transparent user-provided brand image as the source of truth.
 *
 * Run: node scripts/sync-web-icons.mjs
 * Requires: sharp
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = fileURLToPath(new URL('..', import.meta.url));
const imagesDir = join(root, 'images');
const publicDir = join(root, 'public');
const iconsDir = join(publicDir, 'icons');
const sourcePng = join(imagesDir, 'ZenGiraffe2.png');
const brandPng = join(publicDir, 'giraffe.png');
const brandSvg = join(publicDir, 'giraffe.svg');
const iconSvg = join(publicDir, 'icon.svg');

async function loadSharp() {
  try {
    return (await import('sharp')).default;
  } catch {
    const require = createRequire(import.meta.url);
    try {
      return require('sharp');
    } catch {
      console.error('sharp is required. Install with: npm i -D sharp');
      process.exit(1);
    }
  }
}

const sizes = [32, 64, 128, 192, 256, 512];

async function main() {
  if (!existsSync(sourcePng)) {
    console.error('Missing brand source:', sourcePng);
    process.exit(1);
  }

  mkdirSync(iconsDir, { recursive: true });
  const sharp = await loadSharp();

  // Copy source PNG into public as the canonical brand image
  copyFileSync(sourcePng, brandPng);
  console.log('copied public/giraffe.png ← images/ZenGiraffe2.png');

  // Generate web PNG icon sizes
  for (const size of sizes) {
    const out = join(iconsDir, `icon-${size}.png`);
    await sharp(sourcePng)
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toFile(out);
    console.log('wrote', out.replace(root, '').replace(/^\\/, ''));
  }

  // Apple touch icon (rounded mask handles shape)
  const apple = join(publicDir, 'apple-touch-icon.png');
  await sharp(sourcePng)
    .resize(180, 180, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(apple);
  console.log('wrote public/apple-touch-icon.png');

  // favicon.ico
  const favPng16 = await sharp(sourcePng).resize(16, 16).png().toBuffer();
  const favPng32 = await sharp(sourcePng).resize(32, 32).png().toBuffer();
  writeFileSync(join(publicDir, 'favicon.ico'), encodeIco([
    { size: 16, png: favPng16 },
    { size: 32, png: favPng32 },
  ]));
  console.log('wrote public/favicon.ico');

  // Lightweight SVG wrappers that reference the PNG
  // (UI components / PWA still expect .svg in some places)
  const svgWrapper = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><image href="/giraffe.png" width="512" height="512"/></svg>`;
  writeFileSync(brandSvg, svgWrapper);
  writeFileSync(iconSvg, svgWrapper);
  console.log('wrote public/giraffe.svg + public/icon.svg (PNG wrappers)');

  // Generate 1200x630 Open Graph social card (public/og-image.png)
  const ogBgSvg = Buffer.from(`
    <svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="glow1" cx="15%" cy="10%" r="60%">
          <stop offset="0%" stop-color="#96b8a0" stop-opacity="0.32" />
          <stop offset="100%" stop-color="#f4f6f1" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="glow2" cx="88%" cy="15%" r="55%">
          <stop offset="0%" stop-color="#d8c091" stop-opacity="0.22" />
          <stop offset="100%" stop-color="#f4f6f1" stop-opacity="0" />
        </radialGradient>
      </defs>
      <rect width="1200" height="630" fill="#f4f6f1" />
      <rect width="1200" height="630" fill="url(#glow1)" />
      <rect width="1200" height="630" fill="url(#glow2)" />
      <rect x="48" y="48" width="1104" height="534" rx="32" fill="#ffffff" fill-opacity="0.92" stroke="#dce3da" stroke-width="2" />
      <text x="104" y="138" font-family="Inter, Segoe UI, system-ui, sans-serif" font-size="16" font-weight="700" letter-spacing="3.5" fill="#46755a">ZEN GIRAFFE · ZENGIRAFFE.ME</text>
      <text x="104" y="232" font-family="Inter, Segoe UI, system-ui, sans-serif" font-size="56" font-weight="700" letter-spacing="-1.5" fill="#1d2921">Do focused work without</text>
      <text x="104" y="302" font-family="Inter, Segoe UI, system-ui, sans-serif" font-size="56" font-weight="700" letter-spacing="-1.5" fill="#1d2921">forgetting your body.</text>
      <text x="104" y="376" font-family="Inter, Segoe UI, system-ui, sans-serif" font-size="24" font-weight="400" fill="#687269">Private, on-device posture coach, focus blocks, and eye-care cues.</text>
      <text x="104" y="414" font-family="Inter, Segoe UI, system-ui, sans-serif" font-size="24" font-weight="400" fill="#687269">No cloud. No account. Works offline in browser or desktop tray.</text>
      <rect x="104" y="468" width="196" height="48" rx="24" fill="#edf1eb" stroke="#dce3da" stroke-width="1.5" />
      <text x="202" y="498" text-anchor="middle" font-family="Inter, Segoe UI, system-ui, sans-serif" font-size="17" font-weight="600" fill="#46755a">100% On-Device AI</text>
      <rect x="316" y="468" width="186" height="48" rx="24" fill="#edf1eb" stroke="#dce3da" stroke-width="1.5" />
      <text x="409" y="498" text-anchor="middle" font-family="Inter, Segoe UI, system-ui, sans-serif" font-size="17" font-weight="600" fill="#46755a">Posture &amp; Gaze</text>
      <rect x="518" y="468" width="196" height="48" rx="24" fill="#edf1eb" stroke="#dce3da" stroke-width="1.5" />
      <text x="616" y="498" text-anchor="middle" font-family="Inter, Segoe UI, system-ui, sans-serif" font-size="17" font-weight="600" fill="#46755a">Web PWA &amp; Desktop</text>
    </svg>
  `);
  const giraffeCardIcon = await sharp(sourcePng)
    .resize(260, 260, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  await sharp(ogBgSvg)
    .composite([{ input: giraffeCardIcon, left: 836, top: 185 }])
    .png()
    .toFile(join(publicDir, 'og-image.png'));
  console.log('wrote public/og-image.png (1200x630)');

  console.log('Web icons synced from images/ZenGiraffe2.png');
}

/** Minimal ICO encoder for PNG-compressed images */
function encodeIco(images) {
  const count = images.length;
  const headerSize = 6 + count * 16;
  let offset = headerSize;
  const entries = [];
  const payloads = [];

  for (const img of images) {
    const w = img.size >= 256 ? 0 : img.size;
    const h = img.size >= 256 ? 0 : img.size;
    const entry = Buffer.alloc(16);
    entry.writeUInt8(w, 0);
    entry.writeUInt8(h, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(img.png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    payloads.push(img.png);
    offset += img.png.length;
  }

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  return Buffer.concat([header, ...entries, ...payloads]);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
