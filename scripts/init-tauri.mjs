#!/usr/bin/env node
/**
 * One-time Tauri desktop setup.
 * Generates icons from public/giraffe.png (user's brand asset) and installs Rust deps.
 * Run: node scripts/init-tauri.mjs
 */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tauriDir = join(root, 'src-tauri');

function run(cmd, opts = {}) {
  console.log(`> ${cmd}`);
  execSync(cmd, { stdio: 'inherit', cwd: root, ...opts });
}

if (!existsSync(join(tauriDir, 'icons'))) {
  mkdirSync(join(tauriDir, 'icons'), { recursive: true });
  console.log('Created src-tauri/icons. Run `npx tauri icon public/giraffe.png` after installing CLI.');
}

// Install tauri-cli in the project (optional; can also use global `cargo tauri`)
if (!existsSync(join(root, 'node_modules', '@tauri-apps', 'cli'))) {
  run('npm install -D @tauri-apps/cli@2');
}

if (!existsSync(join(root, 'node_modules', '@tauri-apps', 'api'))) {
  run('npm install @tauri-apps/api@2 @tauri-apps/plugin-notification@2 @tauri-apps/plugin-autostart@2 @tauri-apps/plugin-os@2');
}

// Generate icons from PNG if not already present
const iconDir = join(tauriDir, 'icons');
const hasIcon = existsSync(join(iconDir, 'icon.ico')) || existsSync(join(iconDir, 'icon.icns'));
if (!hasIcon && existsSync(join(root, 'public', 'giraffe.png'))) {
  try {
    run('node scripts/sync-web-icons.mjs');
    run('npx tauri icon public/giraffe.png');
  } catch (e) {
    console.log('Icon generation skipped. Run `npm run icons:desktop` manually.');
  }
}

// Helper script for Windows
const ps1 = `@echo off
:: Tauri build helper for Windows
npm run build
npx tauri build %*
`;
writeFileSync(join(root, 'build-desktop.bat'), ps1);

const sh = `#!/bin/bash
# Tauri build helper for macOS/Linux
npm run build
npx tauri build "$@"
`;
writeFileSync(join(root, 'build-desktop.sh'), sh);

console.log('Tauri scaffold ready.');
console.log('  dev desktop:  npm run dev:desktop');
console.log('  build all:    npm run build:desktop');
console.log('  per platform artifacts in src-tauri/target/release/bundle/');
