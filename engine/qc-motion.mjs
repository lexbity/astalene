#!/usr/bin/env node
// Motion-density QC ("slideshow risk"): measures how much actually moves, per window.
//   node engine/qc-motion.mjs <video.mp4> [--windows 8] [--fps 4]
// Method: downsampled frame-difference (tblend difference -> signalstats YDIF avg,
// 0-255 scale) bucketed into windows. Windows far below the film's median are flagged
// as slideshow-risk - a static scene is a JPEG with a progress bar. Pattern inspired
// by OpenMontage's slideshow-risk scoring (AGPL - reimplemented, no code).
import { spawnSync } from 'node:child_process';

const file = process.argv[2];
if (!file) { console.error('qc-motion: usage: qc-motion.mjs <video> [--windows 8] [--fps 4]'); process.exit(2); }
const opt = (n, d) => { const i = process.argv.indexOf('--' + n); return i >= 0 ? +process.argv[i + 1] : d; };
const W = opt('windows', 8), FPS = opt('fps', 4);

const r = spawnSync('ffmpeg', ['-nostats', '-i', file, '-vf',
  `fps=${FPS},tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YDIF:file=-`,
  '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const samples = [...r.stdout.matchAll(/pts_time:([0-9.]+)\nlavfi\.signalstats\.YDIF=([0-9.]+)/g)]
  .map(m => ({ t: +m[1], dif: +m[2] }));
if (samples.length < W) { console.error('qc-motion: not enough samples (bad file?)'); process.exit(1); }

const dur = samples.at(-1).t + 1 / FPS;
const winLen = dur / W;
const windows = Array.from({ length: W }, (_, i) => {
  const lo = i * winLen, hi = lo + winLen;
  const vals = samples.filter(s => s.t >= lo && s.t < hi).map(s => s.dif);
  return { t: +lo.toFixed(2), mean: vals.reduce((a, c) => a + c, 0) / (vals.length || 1) };
});
const median = [...windows.map(w => w.mean)].sort((a, b) => a - b)[Math.floor(W / 2)];
const threshold = median * 0.25;

console.log(`qc-motion: ${file} (${dur.toFixed(1)}s, ${W} windows, median motion ${median.toFixed(2)})`);
let flagged = 0;
for (const w of windows) {
  const risk = w.mean < threshold;
  if (risk) flagged++;
  console.log(`  ${risk ? 'LOW ' : 'ok  '} t=${w.t.toFixed(1).padStart(5)}s  motion ${w.mean.toFixed(2)}${risk ? '  <- slideshow risk (near-static window)' : ''}`);
}
if (flagged > W / 3) console.log(`qc-motion: WARNING ${flagged}/${W} windows near-static - the film reads as a slideshow`);
else console.log('qc-motion: motion density OK');
