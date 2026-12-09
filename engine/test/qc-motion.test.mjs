// qc-motion: findings envelope, parameterized thresholds, min-run suppression,
// exported motionSeries/windowStats (S4 critic reuse), preserved human anchors.
// Skip-guarded: synthetic media needs ffmpeg/ffprobe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { motionSeries, windowStats } from '../qc-motion.mjs';
import { assertEnvelope, hasCode, codesOf } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const QC = path.join(HERE, '..', 'qc-motion.mjs');
const hasFF = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0
  && spawnSync('ffprobe', ['-version'], { encoding: 'utf8' }).status === 0;
const dir = hasFF ? fs.mkdtempSync(path.join(os.tmpdir(), 'vc-qcmotion-')) : null;
const clip = hasFF ? path.join(dir, 'static-and-moving.mp4') : null;
if (hasFF) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=black:s=128x96:r=30:d=1',
    '-f', 'lavfi', '-i', 'testsrc2=size=128x96:rate=30:d=2',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', clip], { encoding: 'utf8' });
  assert.equal(r.status, 0, `fixture generation failed: ${r.stderr}`);
}
const run = args => spawnSync(process.execPath, [QC, ...args], { encoding: 'utf8' });

test('windowStats: pure window/median/threshold math over a synthetic series', () => {
  const series = Array.from({ length: 12 }, (_, i) => ({ t: i / 4, value: i < 4 ? 0 : 20 }));
  const st = windowStats(series, 3, { thresholdFactor: 0.25, fps: 4 });
  assert.equal(st.windows.length, 3);
  assert.equal(st.median, 20);
  assert.equal(st.threshold, 5);
  assert.equal(st.windows[0].low, true);
  assert.equal(st.windows[0].run_s, 1);
  assert.equal(st.windows[1].low, false);
  assert.equal(windowStats(series, 3, { thresholdFactor: 0, fps: 4 }).windows[0].low, false);
});

test('qc-motion --json: static window yields motion.low-window with numeric evidence', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const r = run([clip, '--windows', '3', '--fps', '4', '--json']);
  assert.equal(r.status, 0, r.stderr); // warn only, never an error
  const env = assertEnvelope(r.stdout, 'qc-motion --json');
  assert.equal(env.tool, 'qc-motion');
  assert.equal(hasCode(env, 'motion.low-window', 'warn'), true);
  const f = env.findings.find(x => x.code === 'motion.low-window');
  assert.ok(f.evidence.mean < f.evidence.threshold, `mean ${f.evidence.mean} should be below ${f.evidence.threshold}`);
  assert.ok(f.evidence.run_s > 0);
  assert.ok(f.fix.trim().length > 0);
});

test('qc-motion --threshold-factor 0 disables all findings; --min-run suppresses short runs', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const off = run([clip, '--windows', '3', '--fps', '4', '--threshold-factor', '0', '--json']);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(codesOf(assertEnvelope(off.stdout, 'factor 0')), []);

  const short = run([clip, '--windows', '3', '--fps', '4', '--min-run', '1', '--json']);
  assert.equal(short.status, 0, short.stderr);
  assert.equal(hasCode(assertEnvelope(short.stdout, 'min-run 1'), 'motion.low-window'), false);
});

test('qc-motion human text keeps "slideshow risk" and appends [code] tags', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const r = run([clip, '--windows', '3', '--fps', '4']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /slideshow risk \(near-static window\)/);
  assert.match(r.stdout, /\[motion\.low-window\]/);
  assert.match(r.stdout, /qc-motion: motion density OK|qc-motion: WARNING/);
  assert.match(r.stdout, /median motion/);
});

test('motionSeries: decodeSeries-based YDIF series returns [{t, value}]', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const series = motionSeries(clip, { fps: 4 });
  assert.ok(series.length >= 10, `only ${series.length} samples`);
  for (const s of series) {
    assert.equal(typeof s.t, 'number');
    assert.equal(typeof s.value, 'number');
  }
  assert.equal(series[0].value, 0); // static opening
});

test('qc-motion on an undecodable file: motion.no-samples is an error, exit 1', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const junk = path.join(dir, 'junk.mp4');
  fs.writeFileSync(junk, 'not a video');
  const r = run([junk, '--json']);
  assert.equal(r.status, 1);
  assert.equal(hasCode(assertEnvelope(r.stdout, 'no-samples'), 'motion.no-samples', 'error'), true);
});
