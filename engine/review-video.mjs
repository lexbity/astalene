#!/usr/bin/env node
// Reference-video review: visuals + audio + the sync metric.
//   node engine/review-video.mjs <video.mp4> [outdir] [--json]
// Produces: probe summary, cut timestamps (scene detection), audio onsets,
// loudness (integrated + LRA), CUT-TO-ONSET ALIGNMENT (% of cuts within 150ms of an
// audio onset - the measurable "edit to the music" principle), motion density, sheets.
// Q16: cut-to-onset alignment is measured against the DECLARED substrate
// (IR audio.sync.grid): beat -> beat grid from bpm; word/speech -> word timings;
// none -> skipped with an info finding. Legacy films without a declared grid keep
// the acoustic-onset fallback, explicitly marked (this is the exploratory surface).
// Findings envelope on --json: sync.cut (cap 40), sync.cut-onset, sync.loudness,
// sync.silence (true digital-silence holes - designed silence is filled, see
// skills/create/sound-design), sync.words-missing / sync.bpm-missing /
// sync.skipped / sync.substrate-default.
// Shelling + ffprobe/ebur128 live in ff.mjs (D5, single source).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { argpos, ebur128, ffprobeJSON, py, sh } from './ff.mjs';
import { emit, exitCode, finding, projectFromPath } from './findings.mjs';

const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const json = argv.includes('--json');
const pos = argpos(argv, { boolFlags: ['--json'] });
const say = s => { if (!json) console.log(s); };
const file = pos[0];
if (!file || !fs.existsSync(file)) { console.error('review-video: usage: review-video.mjs <video> [outdir] [--json]'); process.exitCode = 2; }
else {
  const outDir = path.resolve(pos[1] ?? path.join(path.dirname(path.resolve(file)), 'review'));
  fs.mkdirSync(outDir, { recursive: true });
  const findings = [];
  const info = (code, message, fix, extra = {}) => findings.push(finding(code, 'info', message, fix, extra));
  const err = (code, message, fix, extra = {}) => {
    findings.push(finding(code, 'error', message, fix, extra));
    if (!json) console.error(`  ERROR  ${message} [${code}] → ${fix}`);
  };
  // nearest timeline.json above the reviewed file = declared sync substrate
  const findIR = () => {
    let d = path.dirname(path.resolve(file));
    for (;;) {
      const p = path.join(d, 'plan/json/timeline.json');
      if (fs.existsSync(p)) { try { return { tl: JSON.parse(fs.readFileSync(p, 'utf8')), dir: d }; } catch { return { tl: null, dir: d }; } }
      const up = path.dirname(d);
      if (up === d) return { tl: null, dir: null };
      d = up;
    }
  };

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
    const onsetRes = py([path.join(ENGINE, 'onsets.py'), wav, '--top', '40', '--min-gap', '0.25']);
    const m = onsetRes.out.match(/onsets: ([0-9. ]+)\(/);
    if (m) onsets = m[1].trim().split(/\s+/).map(Number);
    const loud = ebur128(file);
    lufs = loud.i; lra = loud.lra;
    say(`loudness: ${lufs} LUFS, LRA ${lra} | onsets: ${onsets.length} (strongest ${onsets.length ? onsets.slice(0, 12).map(t => t.toFixed(2)).join(' ') : ''})`);
    info('sync.loudness', `loudness: ${lufs} LUFS, LRA ${lra} | onsets: ${onsets.length}`,
      're-master with mix-audio.py two-pass loudnorm if LUFS is off target',
      { evidence: { i: lufs, lra, onsets: onsets.slice(0, 40) } });
    // designed silence (S11 sound-design): true digital silence reads as broken -
    // real rooms never stop sounding. -50dB threshold so room tone passes.
    const sil = sh('ffmpeg', ['-nostats', '-i', file, '-af', 'silencedetect=noise=-50dB:d=1.5', '-f', 'null', '-']);
    const starts = [...sil.out.matchAll(/silence_start: (-?[0-9.]+)/g)].map(m => +m[1]);
    const holes = [...sil.out.matchAll(/silence_end: ([0-9.]+) \| silence_duration: ([0-9.]+)/g)]
      .map((m, i) => ({ start: starts[i] ?? +m[1] - +m[2], end: +m[1], dur: +m[2] }));
    if (holes.length) say(`silence: ${holes.length} digital-silence hole(s) ≥1.5s`);
    for (const h of holes.slice(0, 10))
      findings.push(finding('sync.silence', 'warn',
        `true digital silence ${h.start.toFixed(2)}–${h.end.toFixed(2)}s (${h.dur.toFixed(2)}s)`,
        'fill designed-silence holes: room tone, ambience bed or reverb tail (skills/create/sound-design)',
        { at: h.start.toFixed(2), evidence: h }));
  }

  // ---- CUT-TO-ONSET ALIGNMENT against the DECLARED substrate (Q16) ----
  const { tl, dir: irDir } = findIR();
  const grid = tl?.audio?.sync?.grid ?? null;
  let substrate = grid ?? 'acoustic (undeclared)';
  let syncOnsets = onsets; // legacy fallback: measured acoustic onsets
  if (grid === 'beat') {
    const bpm = tl.audio.sync.bpm;
    if (!bpm) err('sync.bpm-missing', 'declared beat substrate but audio.sync.bpm is missing',
      'set audio.sync.bpm (astalene migrate) before reviewing');
    else syncOnsets = Array.from({ length: Math.ceil(dur * bpm / 60) + 1 }, (_, i) => +(i * 60 / bpm).toFixed(4));
  } else if (grid === 'word' || grid === 'speech') {
    const ad = irDir ? path.join(irDir, 'audio') : null;
    const files = ad && fs.existsSync(ad) ? fs.readdirSync(ad).filter(f => f.endsWith('.words.json')).sort() : [];
    if (!files.length) {
      syncOnsets = []; // NO silent fallback to acoustic onsets (Q16)
      err('sync.words-missing', `declared ${grid} substrate but no audio/*.words.json transcripts exist`,
        'transcribe the VO to audio/<scene>.words.json (word-level {words:[{text,start,end}]})');
    } else syncOnsets = files.flatMap(f => (JSON.parse(fs.readFileSync(path.join(ad, f), 'utf8')).words ?? []).map(w => +w.start));
    syncOnsets = syncOnsets.filter(Number.isFinite);
  } else if (grid === 'none') {
    syncOnsets = [];
    info('sync.skipped', 'sync checks skipped: IR audio.sync.grid is "none"',
      'declare a substrate in the IR if cut alignment should be measured');
  } else {
    info('sync.substrate-default', 'no declared audio.sync.grid - measuring acoustic onsets (legacy/exploratory)',
      'declare audio.sync (astalene migrate) for substrate-correct sync numbers');
  }
  if (grid === 'none') say('sync: n/a (declared substrate: none)');
  else if (syncOnsets.length && cuts.length) {
    const TOL = 0.15;
    let hit = 0;
    const misses = [];
    for (const c of cuts) {
      const nearest = Math.min(...syncOnsets.map(o => Math.abs(o - c)));
      if (nearest <= TOL) hit++;
      else misses.push({ c, nearest: +nearest.toFixed(2) });
    }
    const pct = Math.round((hit / cuts.length) * 100);
    say(`sync: ${hit}/${cuts.length} cuts within ${TOL * 1000}ms of an audio onset (${pct}%)`);
    if (misses.length) say(`off-beat cuts: ${misses.slice(0, 12).map(m => `${m.c.toFixed(2)}(off ${m.nearest})`).join(' ')}${misses.length > 12 ? ' …' : ''}`);
    info('sync.cut-onset', `sync: ${hit}/${cuts.length} cuts within ${TOL * 1000}ms of a ${substrate} onset (${pct}%)`,
      'move off-substrate cuts to the nearest declared onset, or declare another substrate (Q16)',
      { evidence: { hit, cuts: cuts.length, pct, tol_ms: TOL * 1000, substrate, misses: misses.slice(0, 40) } });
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
