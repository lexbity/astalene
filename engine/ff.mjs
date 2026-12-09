// Shared external-tool layer (S1, D5): ONE place that shells out to ffmpeg /
// ffprobe / python for measurements. Instruments import these helpers instead
// of each defining their own sh() and ffprobe wrappers (drift risk).
// Frozen API: sh, ffprobeJSON, ebur128, decodeSeries, atomicWrite (+ py for the
// three in-repo python tools; S3 gate: no direct spawnSync('python3') in cues.mjs).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

export function sh(cmd, args = [], { maxBuffer = 64 * 1024 * 1024 } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer });
  const stdout = r.stdout ?? '', stderr = r.stderr ?? '';
  return { code: r.status ?? 1, out: stdout + stderr, stdout, stderr, error: r.error ?? null };
}

// python3 tools (onsets.py, synth-music.py, mix-audio.py) all route through here.
export function py(script, args = [], opts = {}) {
  return sh('python3', [script, ...args], opts);
}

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
