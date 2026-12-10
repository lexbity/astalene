#!/usr/bin/env node
// Ingest detectors (library): measurement, not authorship. A recording CONTAINS
// its cuts - these detectors measure them and emit the receipt (cuts.json) that
// the library item carries. Humans annotate the receipt (overlay.json); they
// never author cut boundaries. Used by engine/library.mjs add/reingest.
//   video: scene-boundary cuts + per-cut motion + thumbnail strips
//   audio: silence-segmented cuts + per-cut RMS + onsets + waveform
import fs from 'node:fs';
import path from 'node:path';
import { sh, ffprobeJSON, sceneDetect } from './ff.mjs';
import { motionSeries } from './qc-motion.mjs';
import { py } from './ff.mjs';

const ONSETS_PY = path.join(path.dirname(new URL(import.meta.url).pathname), 'onsets.py');

const r2 = n => +n.toFixed(2);

/* ---- video: scene-boundary cuts ---- */
export function ingestVideo(file, { threshold = 0.3, motionFps = 4, stripsDir = null } = {}) {
  const dur = +(ffprobeJSON(file).format?.duration ?? 0);
  const bounds = sceneDetect(file, threshold);
  const series = motionSeries(file, { fps: motionFps });
  const edges = [0, ...bounds, dur].map(t => +t.toFixed(3));
  const cuts = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i], hi = edges[i + 1];
    if (hi - lo < 0.2) continue; // detector noise: not a shot
    const vals = series.filter(s => s.t >= lo && s.t < hi).map(s => s.value);
    const motion = vals.length ? vals.reduce((a, c) => a + c, 0) / vals.length : 0;
    const id = `cut${String(i + 1).padStart(2, '0')}`;
    if (stripsDir) {
      fs.mkdirSync(stripsDir, { recursive: true });
      const mid = ((lo + hi) / 2).toFixed(3);
      sh('ffmpeg', ['-y', '-loglevel', 'error', '-ss', mid, '-i', file,
        '-frames:v', '1', '-vf', 'scale=320:-2', path.join(stripsDir, `${id}.jpg`)]);
    }
    cuts.push({ id, in: lo, out: hi, dur: r2(hi - lo), motion: +motion.toFixed(2),
      strip: stripsDir ? `strips/${id}.jpg` : null });
  }
  return { dur: r2(dur), cuts };
}

/* ---- audio: silence-segmented cuts + onsets + waveform ---- */
function silenceSpans(file, { silenceDb, minSilence }) {
  const r = sh('ffmpeg', ['-nostats', '-i', file, '-af',
    `silencedetect=noise=${silenceDb}dB:d=${minSilence}`, '-f', 'null', '-']);
  const starts = [...r.out.matchAll(/silence_start:\s*(-?[0-9.]+)/g)].map(m => +m[1]);
  const ends = [...r.out.matchAll(/silence_end:\s*(-?[0-9.]+)/g)].map(m => +m[1]);
  const spans = [];
  starts.forEach((s, i) => spans.push([Math.max(0, s), ends[i] ?? null]));
  return spans;
}

export function ingestAudio(file, { silenceDb = -30, minSilence = 0.4, minSeg = 0.25, onsets = true, dir = null } = {}) {
  const dur = +(ffprobeJSON(file).format?.duration ?? 0);
  const silences = silenceSpans(file, { silenceDb, minSilence });
  // cuts are the COMPLEMENT of the silence spans (a raw edge list would count
  // the silent span itself as a "cut" — tone/gap/tone is two cuts, not three)
  const ranges = [];
  let cursor = 0;
  for (const [s, e] of silences) {
    if (s > cursor) ranges.push([cursor, Math.min(s, dur)]);
    if (e == null) { cursor = dur; break; } // trailing silence runs to EOF
    cursor = Math.max(cursor, e);
  }
  if (cursor < dur) ranges.push([cursor, dur]);
  const cuts = [];
  let n = 0;
  for (const [lo, hi] of ranges) {
    if (hi - lo < minSeg) continue;
    const id = `cut${String(++n).padStart(2, '0')}`;
    const vol = sh('ffmpeg', ['-nostats', '-ss', lo.toFixed(3), '-t', (hi - lo).toFixed(3),
      '-i', file, '-af', 'volumedetect', '-f', 'null', '-']);
    const mean = /mean_volume:\s*(-?[0-9.]+)/.exec(vol.out)?.[1];
    const peak = /max_volume:\s*(-?[0-9.]+)/.exec(vol.out)?.[1];
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      sh('ffmpeg', ['-y', '-loglevel', 'error', '-ss', lo.toFixed(3), '-t', (hi - lo).toFixed(3),
        '-i', file, '-filter_complex', `showwavespic=s=480x80:colors=#3bc9db`, '-frames:v', '1',
        path.join(dir, `${id}.wave.png`)]);
    }
    cuts.push({ id, in: lo, out: hi, dur: r2(hi - lo),
      rms_db: mean ? +(+mean).toFixed(1) : null,
      peak_db: peak ? +(+peak).toFixed(1) : null,
      wave: dir ? `strips/${id}.wave.png` : null });
  }
  // onset list (source-absolute) for within-cut onset anchors + cue sync
  let onsetList = [];
  if (onsets) {
    const res = py(ONSETS_PY, [file, '--json', '--top', '200', '--min-gap', '0.15']);
    if (!res.code) onsetList = (JSON.parse(res.stdout).onsets ?? []).map(o => ({ t: +(+o.t).toFixed(3), strength: +(o.strength ?? 0).toFixed(3) }));
  }
  return { dur: r2(dur), cuts, onsets: onsetList };
}
