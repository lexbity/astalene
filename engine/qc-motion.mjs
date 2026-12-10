#!/usr/bin/env node
// Motion-density QC ("slideshow risk"): measures how much actually moves, per window.
//   node engine/qc-motion.mjs <video.mp4> [--windows 8] [--fps 4]
//          [--threshold-factor 0.25] [--min-run 0] [--json]
// Method: downsampled frame-difference (tblend difference -> signalstats YDIF avg,
// 0-255 scale) bucketed into windows. Windows far below the film's median are flagged
// as slideshow-risk - a static scene is a JPEG with a progress bar. Pattern inspired
// by OpenMontage's slideshow-risk scoring (AGPL - reimplemented, no code).
// Findings: motion.low-window (warn), motion.slideshow (warn), motion.no-samples (error).
// motionSeries + windowStats are exported for the S4 critic frozen-run collector.
import { pathToFileURL } from 'node:url';
import { argpos, decodeSeries } from './ff.mjs';
import { emit, exitCode, finding, projectFromPath } from './findings.mjs';

export function motionSeries(file, { fps = 4 } = {}) {
  return decodeSeries(file, { fps }); // [{t, value}] - value = YDIF on 0-255
}

// Pure math over a decoded series: windows, median, threshold, contiguous low runs.
export function windowStats(series, windows = 8, { thresholdFactor = 0.25, fps = 4 } = {}) {
  const samples = series.map(s => ({ t: s.t, dif: s.value }));
  const dur = samples.length ? samples.at(-1).t + 1 / fps : 0;
  const winLen = dur / windows;
  const buckets = Array.from({ length: windows }, (_, i) => {
    const lo = i * winLen, hi = lo + winLen;
    const vals = samples.filter(s => s.t >= lo && s.t < hi);
    return { i, t: +lo.toFixed(2), mean: vals.reduce((a, c) => a + c.dif, 0) / (vals.length || 1), vals };
  });
  const median = [...buckets.map(w => w.mean)].sort((a, b) => a - b)[Math.floor(windows / 2)] ?? 0;
  const threshold = median * thresholdFactor;
  for (const w of buckets) {
    let run = 0, best = 0;
    for (const s of w.vals) { if (s.dif < threshold) { run++; best = Math.max(best, run); } else run = 0; }
    w.low = w.mean < threshold;
    w.run_s = +(best / fps).toFixed(3);
  }
  return { dur, winLen, windows: buckets, median, threshold, fps };
}

function collect(file, opts) {
  const series = motionSeries(file, { fps: opts.fps });
  const stats = windowStats(series, opts.windows, { thresholdFactor: opts.factor, fps: opts.fps });
  const findings = [];
  if (!series.length) {
    findings.push(finding('motion.no-samples', 'error',
      'qc-motion: not enough samples (bad file?)',
      'check the file is a decodable video; re-render with seek-render'));
    return { stats, findings };
  }
  for (const w of stats.windows) {
    if (!w.low || w.run_s < opts.minRun) continue;
    const msg = `LOW  t=${w.t.toFixed(1).padStart(5)}s  motion ${w.mean.toFixed(2)}  <- slideshow risk (near-static window)`;
    findings.push(finding('motion.low-window', 'warn', msg,
      "name this window as 'hold' in the board intent or add motion to it",
      { at: String(w.t), evidence: { mean: +w.mean.toFixed(4), threshold: +stats.threshold.toFixed(4), run_s: w.run_s } }));
  }
  const flagged = findings.filter(f => f.code === 'motion.low-window').length;
  if (flagged > opts.windows / 3) findings.push(finding('motion.slideshow', 'warn',
    `qc-motion: WARNING ${flagged}/${opts.windows} windows near-static - the film reads as a slideshow`,
    'break up the static run: more entrances, parallax or a shorter section',
    { evidence: { flagged, windows: opts.windows } }));
  stats.flagged = flagged;
  return { stats, findings };
}

export function main(argv = process.argv.slice(2), stream = process.stdout) {
  const json = argv.includes('--json');
  const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? +argv[i + 1] : d; };
  // value flags eat their value; boolean flags eat nothing (so `--json f.mp4` finds f.mp4)
  const pos = argpos(argv, { valueFlags: ['--windows', '--fps', '--threshold-factor', '--min-run'], boolFlags: ['--json'] });
  const file = pos[0];
  if (!file) { console.error('qc-motion: usage: qc-motion.mjs <video> [--windows 8] [--fps 4] [--threshold-factor 0.25] [--min-run 0] [--json]'); return 2; }
  const opts = {
    windows: Math.max(1, opt('windows', 8)), fps: Math.max(1, opt('fps', 4)),
    factor: opt('threshold-factor', 0.25), minRun: opt('min-run', 0),
  };
  const { stats, findings } = collect(file, opts);

  if (json) emit('qc-motion', projectFromPath(file), findings, { json: true, stream });
  else {
    console.log(`qc-motion: ${file} (${stats.dur.toFixed(1)}s, ${opts.windows} windows, median motion ${stats.median.toFixed(2)})`);
    const byWindow = new Map(findings.filter(f => f.code === 'motion.low-window').map(f => [f.at, f]));
    for (const w of stats.windows) {
      const f = byWindow.get(String(w.t));
      if (f) console.log(`  ${f.message} [${f.code}]`);
      else console.log(`  ok   t=${w.t.toFixed(1).padStart(5)}s  motion ${w.mean.toFixed(2)}`);
    }
    const slide = findings.find(f => f.code === 'motion.slideshow');
    if (slide) console.log(`${slide.message} [${slide.code}]`);
    else console.log('qc-motion: motion density OK');
    for (const f of findings.filter(f => f.severity === 'error')) console.error(`  FAIL  ${f.message} [${f.code}] → ${f.fix}`);
  }
  return exitCode(findings);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
