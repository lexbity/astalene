// Shared external-tool layer (S1, D5): ONE place that shells out to ffmpeg /
// ffprobe / python for measurements. Instruments import these helpers instead
// of each defining their own sh() and ffprobe wrappers (drift risk).
// Frozen API: sh, ffprobeJSON, ebur128, decodeSeries, atomicWrite (+ py for the
// three in-repo python tools; S3 gate: no direct spawnSync('python3') in cues.mjs).
// S4 adds sceneDetect + decodeWindows for the critic's bounded pops pass.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function sh(cmd, args = [], { maxBuffer = 64 * 1024 * 1024 } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer });
  const stdout = r.stdout ?? '', stderr = r.stderr ?? '';
  return { code: r.status ?? 1, out: stdout + stderr, stdout, stderr, error: r.error ?? null };
}

// python3 tools (onsets.py, synth-music.py, mix-audio.py) all route through here.
export function py(script, args = [], opts = {}) {
  return sh('python3', [script, ...args], opts);
}

/* Positional argv extraction that knows which flags take values. The naive
 * `filter(a => !a.startsWith('--'))` breaks on boolean flags: `--json file.mp4`
 * hides file.mp4 because the previous token is a flag. One implementation here,
 * consumed by qc-motion/review-video/probe, keeps argv handling uniform. */
export function argpos(argv, { valueFlags = [], boolFlags = [] } = {}) {
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (boolFlags.includes(a)) continue;
    if (valueFlags.includes(a)) { i++; continue; } // skip this flag AND its value
    if (a.startsWith('--')) continue; // unknown boolean-ish flag: ignore, don't eat the next token
    pos.push(a);
  }
  return pos;
}

/* Batch infra classification (S5/Q15): render failures are craft by default;
 * they are INFRASTRUCTURE when the renderer could not run at all — OS-level
 * spawn failure, or seek-render's documented infra exit (3 = browser launch). */
export const isInfraFailure = r => !!r?.error || r?.exit === 3
  || /ENOENT|EACCES|command not found/i.test(String(r?.error ?? ''));

export function ffprobeJSON(file, args = []) {
  const r = sh('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', ...args, file]);
  return JSON.parse(r.stdout || '{}');
}

// Integrated loudness / LRA / true peak. ffmpeg prints live per-window lines
// then a Summary; the LAST values are the film-wide measurement.
export function ebur128(file) {
  const r = sh('ffmpeg', ['-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const last = re => { const m = [...r.out.matchAll(re)].map(x => +x[1]); return m.length ? m.at(-1) : null; };
  return {
    i: last(/I:\s*(-?[\d.]+)\s*LUFS/g),
    lra: last(/LRA:\s*(-?[\d.]+)\s*LU/g),
    tp: last(/Peak:\s*(-?[\d.]+)\s*dB(?:TP|FS)/g),
  };
}

// Generic metadata=print parser: pairs of "pts_time:X\n<key>=Y" (any key).
export function parseMetadata(text, key = 'lavfi.signalstats.YDIF') {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`pts_time:([0-9.]+)\\s*\\n${esc}=([0-9.eE+-]+)`, 'g');
  return [...text.matchAll(re)].map(m => ({ t: +m[1], value: +m[2] }));
}

// The tblend=all_mode=difference -> signalstats YDIF pass (moved verbatim from
// qc-motion). Returns [{t, value}] at `fps` samples per second. `filter` is an
// optional leading vf stage; `key` selects another signalstats metadata field.
export function decodeSeries(file, { fps = 4, filter = null, key = 'lavfi.signalstats.YDIF' } = {}) {
  const chain = [filter, `fps=${fps}`, 'tblend=all_mode=difference', 'signalstats',
    `metadata=print:key=${key}:file=-`].filter(Boolean).join(',');
  const r = sh('ffmpeg', ['-nostats', '-i', file, '-vf', chain, '-f', 'null', '-']);
  return parseMetadata(r.stdout, key);
}

// Scene-change cuts (Þ>0.3 by default): showinfo's pts_time lines, sorted.
export function sceneDetect(file, threshold = 0.3) {
  const r = sh('ffmpeg', ['-nostats', '-i', file, '-vf', `select='gt(scene,${threshold})',showinfo`, '-f', 'null', '-']);
  return [...r.out.matchAll(/pts_time:([0-9.]+)/g)].map(m => +m[1]).sort((a, b) => a - b);
}

// Bounded decode windows for the pops collector: ONE short ffmpeg pass per cut,
// decoding [c - half/fpsNative … c + half/fpsNative] and returning the YDIF
// series (tblend difference -> signalstats) for those frames only.
export function decodeWindows(file, times, fpsNative = 30, half = 2) {
  const windows = [];
  for (const c of times) {
    const span = half / fpsNative;
    const lo = Math.max(0, c - span);
    const r = sh('ffmpeg', ['-nostats', '-ss', lo.toFixed(4), '-i', file,
      '-t', (2 * span + 1 / fpsNative).toFixed(4), '-vf',
      'tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YDIF:file=-',
      '-f', 'null', '-']);
    windows.push({ t: c, ydif: parseMetadata(r.stdout).map(s => s.value), ok: r.code === 0 });
  }
  return windows;
}

// Source hash for net-record invalidation (S5): the page + its local includes.
// Reuses check.mjs's walker rules (depth 4; skip hidden/node_modules/out/stills),
// one hash chain so check.mjs and seek-render.mjs cannot diverge.
export function sourceHash(page) {
  const root = path.dirname(path.resolve(page));
  const files = new Set([path.resolve(page)]);
  const walk = (d, depth = 0) => {
    if (depth > 4) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      // net/ holds the record itself: including it would invalidate the page hash
      if (e.name.startsWith('.') || ['node_modules', 'out', 'stills', 'net'].includes(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (/\.(html?|js|mjs|css|json)$/i.test(e.name)) files.add(p);
    }
  };
  walk(root);
  const h = crypto.createHash('sha256');
  for (const f of [...files].sort()) {
    h.update(path.relative(root, f)).update('\n');
    h.update(fs.readFileSync(f));
    h.update('\n');
  }
  return h.digest('hex');
}

// Atomic artifact write: fn writes to <file>.vc-tmp-<pid> (or returns the
// content), then rename replaces the target in one step. Same filesystem,
// so the rename is atomic on local FS; no half-written generated state.
export function atomicWrite(file, fn) {
  const tmp = `${file}.vc-tmp-${process.pid}`;
  try {
    const content = fn(tmp);
    if (content !== undefined) fs.writeFileSync(tmp, content);
    else if (!fs.existsSync(tmp)) throw new Error(`atomicWrite: ${file}: fn wrote no content`);
    fs.renameSync(tmp, file);
    return file;
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}
