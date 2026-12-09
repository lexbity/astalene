#!/usr/bin/env node
// Contact sheet: tile review stills or sample frames from a rendered video into one grid image.
//   node engine/contact-sheet.mjs <stills_dir|video.mp4> [out.jpg] [--cols 4] [--frames 12] [--width 360]
// Agents cannot watch video; this is the primary visual review surface.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const known = ['cols', 'frames', 'width'];
const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1]?.startsWith('--') && known.includes(argv[i - 1].slice(2))));
const src0 = path.resolve(pos[0] ?? 'stills');
const out = path.resolve(pos[1] ?? (fs.existsSync(src0) && fs.statSync(src0).isDirectory() ? path.join(src0, 'sheet.jpg') : src0.replace(/\.[^.]+$/, '.sheet.jpg')));
const cols = +opt('cols', 4), N = +opt('frames', 12), tw = +opt('width', 360);

const run = args => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: ['ignore', 'ignore', 'pipe'] }); if (r.status) { console.error(r.stderr.toString()); process.exit(r.status); } };

if (fs.existsSync(src0) && fs.statSync(src0).isDirectory()) {
  const files = fs.readdirSync(src0).filter(f => /\.(png|jpe?g)$/.test(f) && /^s?\d/.test(f) && !f.includes('sheet')).sort();
  if (!files.length) { console.error('contact-sheet: no stills found'); process.exit(1); }
  const rows = Math.ceil(files.length / cols);
  const list = out + '.txt';
  fs.writeFileSync(list, files.map(f => `file '${path.join(src0, f).replace(/'/g, "'\\''")}'\n`).join(''));
  run(['-f', 'concat', '-safe', '0', '-i', list, '-vf', `scale=${tw}:-1,tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '3', out]);
  fs.unlinkSync(list);
} else {
  if (!fs.existsSync(src0)) { console.error(`contact-sheet: no such input: ${src0}`); process.exit(1); }
  // probe duration -> sample N frames evenly (assumes ~30fps source; step is in frames)
  const pj = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', src0], { encoding: 'utf8' });
  const dur = JSON.parse(pj.stdout).format?.duration;
  const step = Math.max(1, Math.floor((+dur * 30) / N));
  const rows = Math.ceil(N / cols);
  run(['-i', src0, '-vf', `select='not(mod(n\\,${step}))',scale=${tw}:-1,tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '3', out]);
}
console.log(`contact-sheet: ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
