#!/usr/bin/env node
// Environment doctor for videocrafter: verifies the local toolchain the foundation assumes.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let bad = 0;
const row = (ok, label, detail) => { if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'MISS'} ${label.padEnd(22)} ${detail}`); };
const sh = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return r.status === 0 ? r.stdout : null; };

console.log('videocrafter env-doctor');
row(process.version >= 'v20', 'node', process.version);
const ffv = sh('ffmpeg', ['-version'])?.split('\n')[0];
row(!!ffv, 'ffmpeg', ffv ?? 'not found');
const need = ['libx264', 'libass', 'zoompan', 'xfade', 'loudnorm', 'tmix', 'tile', 'ebur128', 'prores_ks'];
if (ffv) {
  const enc = (sh('ffmpeg', ['-hide_banner', '-encoders']) ?? '') + (sh('ffmpeg', ['-hide_banner', '-filters']) ?? '');
  const missing = need.filter(n => !enc.includes(n));
  row(!missing.length, 'ffmpeg features', missing.length ? `missing: ${missing.join(', ')}` : `all: ${need.join(' ')}`);
}
const chrome = [process.env.VC_CHROME, '/usr/sbin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome-stable'].find(p => p && fs.existsSync(p));
row(!!chrome, 'chromium', chrome ?? 'not found (set VC_CHROME)');
row(fs.existsSync('node_modules/playwright-core'), 'playwright-core', fs.existsSync('node_modules/playwright-core') ? 'installed' : 'run: npm i');
const fonts = sh('fc-list', [':', 'family']);
const nFonts = fonts ? fonts.split('\n').filter(Boolean).length : 0;
row(nFonts > 100, 'fonts', `${nFonts} via fontconfig${nFonts > 0 && fonts.includes('CJK') ? ' (CJK present)' : ''}`);
const ffprobe = sh('ffprobe', ['-version']);
row(!!ffprobe, 'ffprobe', ffprobe?.split('\n')[0] ?? 'not found');
console.log(bad ? `doctor: ${bad} gap${bad > 1 ? 's' : ''} above` : 'doctor: environment ready');
process.exit(bad ? 1 : 0);
