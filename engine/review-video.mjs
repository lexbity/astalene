#!/usr/bin/env node
// Reference-video review: visuals + audio + the sync metric.
//   node engine/review-video.mjs <video.mp4> [outdir]
// Produces: probe summary, cut timestamps (scene detection), audio onsets,
// loudness (integrated + LRA), CUT-TO-ONSET ALIGNMENT (% of cuts within 150ms of an
// audio onset - the measurable "edit to the music" principle), motion density, sheets.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('review-video: usage: review-video.mjs <video> [outdir]'); process.exit(2); }
const outDir = path.resolve(process.argv[3] ?? path.join(path.dirname(path.resolve(file)), 'review'));
fs.mkdirSync(outDir, { recursive: true });
const sh = (c, args) => { const r = spawnSync(c, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }; };

// ---- probe
const pj = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' }).stdout);
const v = pj.streams.find(s => s.codec_type === 'video'), a = pj.streams.find(s => s.codec_type === 'audio');
const dur = +pj.format.duration;
console.log(`review: ${path.basename(file)} — ${dur.toFixed(1)}s, ${v?.width}x${v?.height}@${v?.avg_frame_rate}, audio: ${a ? a.codec_name : 'NONE'}`);

// ---- cuts (scene detection)
const cuts = [];
{
  const r = sh('ffmpeg', ['-nostats', '-i', file, '-vf', "select='gt(scene,0.3)',showinfo", '-f', 'null', '-']);
  for (const m of r.out.matchAll(/pts_time:([0-9.]+)/g)) cuts.push(+m[1]);
  cuts.sort((x, y) => x - y);
  const asl = cuts.length ? dur / (cuts.length + 1) : dur;
  console.log(`cuts: ${cuts.length} (avg shot length ${asl.toFixed(2)}s)`);
  console.log(`cut times: ${cuts.slice(0, 40).map(t => t.toFixed(2)).join(' ')}${cuts.length > 40 ? ' …' : ''}`);
}

// ---- audio onsets + loudness (in-process python call)
let onsets = [], lufs = null, lra = null;
if (a) {
  const wav = path.join(outDir, 'audio.wav');
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vn', '-ac', '2', '-ar', '48000', wav]);
  const py = sh('python3', [path.join(path.dirname(new URL(import.meta.url).pathname), 'onsets.py'), wav, '--top', '40', '--min-gap', '0.25']);
  const m = py.out.match(/onsets: ([0-9. ]+)\(/);
  if (m) onsets = m[1].trim().split(/\s+/).map(Number);
  const eb = sh('ffmpeg', ['-nostats', '-i', file, '-af', 'ebur128=metadata=1', '-f', 'null', '-']);
  const I = [...eb.out.matchAll(/I:\s*(-?[\d.]+)\s*LUFS/g)].map(x => +x[1]);
  const L = [...eb.out.matchAll(/LRA:\s*(-?[\d.]+)\s*LU/g)].map(x => +x[1]);
  if (I.length) lufs = I.at(-1);
  if (L.length) lra = L.at(-1);
  console.log(`loudness: ${lufs} LUFS, LRA ${lra} | onsets: ${onsets.length} (strongest ${onsets.length ? onsets.slice(0, 12).map(t => t.toFixed(2)).join(' ') : ''})`);
}

// ---- CUT-TO-ONSET ALIGNMENT (the sync metric)
if (onsets.length && cuts.length) {
  const TOL = 0.15;
  let hit = 0;
  const misses = [];
  for (const c of cuts) {
    const nearest = Math.min(...onsets.map(o => Math.abs(o - c)));
    if (nearest <= TOL) hit++;
    else misses.push({ c, nearest: +nearest.toFixed(2) });
  }
  const pct = Math.round((hit / cuts.length) * 100);
  console.log(`sync: ${hit}/${cuts.length} cuts within ${TOL * 1000}ms of an audio onset (${pct}%)`);
  if (misses.length) console.log(`off-beat cuts: ${misses.slice(0, 12).map(m => `${m.c.toFixed(2)}(off ${m.nearest})`).join(' ')}${misses.length > 12 ? ' …' : ''}`);
} else console.log('sync: n/a (need both cuts and onsets)');

// ---- motion density + sheets
const qm = sh('node', [path.join(path.dirname(new URL(import.meta.url).pathname), 'qc-motion.mjs'), file, '--windows', '10']);
console.log(qm.out.split('\n').filter(l => l.includes('median') || l.includes('WARNING') || l.includes('LOW')).join('\n') || 'qc-motion: (no output)');
const sheet = path.join(outDir, 'sheet.jpg');
sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', "select='not(mod(n\\,120))',scale=270:-1,tile=5x4", '-frames:v', '1', '-q:v', '4', sheet]);
console.log(`sheet: ${sheet}`);
// audio waveform strip for visual reference
if (a) {
  const wf = path.join(outDir, 'waveform.png');
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-filter_complex', 'showwavespic=s=1600:300:colors=#3bc9db', '-frames:v', '1', wf]);
  console.log(`waveform: ${wf}`);
}
