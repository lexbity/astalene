#!/usr/bin/env node
// Reference-video review: visuals + audio + the sync metric.
//   node engine/review-video.mjs <video.mp4> [outdir] [--json]
// Produces: probe summary, cut timestamps (scene detection), audio onsets,
// loudness (integrated + LRA), CUT-TO-ONSET ALIGNMENT (% of cuts within 150ms of an
// audio onset - the measurable "edit to the music" principle), motion density, sheets.
// Findings envelope on --json: sync.cut (cut listing, cap 40), sync.cut-onset,
// sync.loudness. Shelling + ffprobe/ebur128 live in ff.mjs (D5, single source).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ebur128, ffprobeJSON, sh } from './ff.mjs';
import { emit, exitCode, finding, projectFromPath } from './findings.mjs';

const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const json = argv.includes('--json');
const pos = argv.filter(a => !a.startsWith('--'));
const say = s => { if (!json) console.log(s); };
const file = pos[0];
if (!file || !fs.existsSync(file)) { console.error('review-video: usage: review-video.mjs <video> [outdir] [--json]'); process.exitCode = 2; }
else {
  const outDir = path.resolve(pos[1] ?? path.join(path.dirname(path.resolve(file)), 'review'));
  fs.mkdirSync(outDir, { recursive: true });
  const findings = [];
  const info = (code, message, fix, extra = {}) => findings.push(finding(code, 'info', message, fix, extra));

  // ---- probe
  const pj = ffprobeJSON(file);
  const v = pj.streams?.find(s => s.codec_type === 'video'), a = pj.streams?.find(s => s.codec_type === 'audio');
  const dur = +pj.format?.duration;
  say(`review: ${path.basename(file)} — ${dur.toFixed(1)}s, ${v?.width}x${v?.height}@${v?.avg_frame_rate}, audio: ${a ? a.codec_name : 'NONE'}`);

  // ---- cuts (scene detection)
  const cuts = [];
  {
    const r = sh('ffmpeg', ['-nostats', '-i', file, '-vf', "select='gt(scene,0.3)',showinfo", '-f', 'null', '-']);
    for (const m of r.out.matchAll(/pts_time:([0-9.]+)/g)) cuts.push(+m[1]);
    cuts.sort((x, y) => x - y);
    const asl = cuts.length ? dur / (cuts.length + 1) : dur;
    say(`cuts: ${cuts.length} (avg shot length ${asl.toFixed(2)}s)`);
    say(`cut times: ${cuts.slice(0, 40).map(t => t.toFixed(2)).join(' ')}${cuts.length > 40 ? ' …' : ''}`);
    for (const t of cuts.slice(0, 40)) info('sync.cut', `cut at ${t.toFixed(2)}s`,
      'check this cut against the board and the declared sync substrate',
      { at: t.toFixed(2), evidence: { t, asl: +asl.toFixed(3) } });
  }

  // ---- audio onsets + loudness (in-process python call)
  let onsets = [], lufs = null, lra = null;
  if (a) {
    const wav = path.join(outDir, 'audio.wav');
    sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vn', '-ac', '2', '-ar', '48000', wav]);
    const py = sh('python3', [path.join(ENGINE, 'onsets.py'), wav, '--top', '40', '--min-gap', '0.25']);
    const m = py.out.match(/onsets: ([0-9. ]+)\(/);
    if (m) onsets = m[1].trim().split(/\s+/).map(Number);
    const loud = ebur128(file);
    lufs = loud.i; lra = loud.lra;
    say(`loudness: ${lufs} LUFS, LRA ${lra} | onsets: ${onsets.length} (strongest ${onsets.length ? onsets.slice(0, 12).map(t => t.toFixed(2)).join(' ') : ''})`);
    info('sync.loudness', `loudness: ${lufs} LUFS, LRA ${lra} | onsets: ${onsets.length}`,
      're-master with mix-audio.py two-pass loudnorm if LUFS is off target',
      { evidence: { i: lufs, lra, onsets: onsets.slice(0, 40) } });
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
    say(`sync: ${hit}/${cuts.length} cuts within ${TOL * 1000}ms of an audio onset (${pct}%)`);
    if (misses.length) say(`off-beat cuts: ${misses.slice(0, 12).map(m => `${m.c.toFixed(2)}(off ${m.nearest})`).join(' ')}${misses.length > 12 ? ' …' : ''}`);
    info('sync.cut-onset', `sync: ${hit}/${cuts.length} cuts within ${TOL * 1000}ms of an audio onset (${pct}%)`,
      'move the off-beat cuts to the nearest onset or declare a word/speech substrate (Q16)',
      { evidence: { hit, cuts: cuts.length, pct, tol_ms: TOL * 1000, misses: misses.slice(0, 40) } });
  } else say('sync: n/a (need both cuts and onsets)');

  // ---- motion density + sheets
  const qm = sh('node', [path.join(ENGINE, 'qc-motion.mjs'), file, '--windows', '10']);
  say(qm.out.split('\n').filter(l => l.includes('median') || l.includes('WARNING') || l.includes('LOW')).join('\n') || 'qc-motion: (no output)');
  const sheet = path.join(outDir, 'sheet.jpg');
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', "select='not(mod(n\\,120))',scale=270:-1,tile=5x4", '-frames:v', '1', '-q:v', '4', sheet]);
  say(`sheet: ${sheet}`);
  // audio waveform strip for visual reference
  if (a) {
    const wf = path.join(outDir, 'waveform.png');
    sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-filter_complex', 'showwavespic=s=1600:300:colors=#3bc9db', '-frames:v', '1', wf]);
    say(`waveform: ${wf}`);
  }

  if (json) emit('review-video', projectFromPath(file), findings, { json: true });
  process.exitCode = exitCode(findings);
}
