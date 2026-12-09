// review-video: ff.mjs-backed review emits a findings envelope on --json,
// cut listing is capped at 40 info findings, human text anchors survive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertEnvelope, hasCode } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REVIEW = path.join(HERE, '..', 'review-video.mjs');
const hasFF = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0
  && spawnSync('ffprobe', ['-version'], { encoding: 'utf8' }).status === 0;
const hasPy = spawnSync('python3', ['-c', 'import numpy'], { encoding: 'utf8' }).status === 0;
const dir = hasFF ? fs.mkdtempSync(path.join(os.tmpdir(), 'vc-review-')) : null;
const clip = hasFF ? path.join(dir, 'clip.mp4') : null;
if (hasFF) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=128x96:rate=30:d=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-t', '2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
    '-movflags', '+faststart', clip], { encoding: 'utf8' });
  assert.equal(r.status, 0, `fixture generation failed: ${r.stderr}`);
}
const run = args => spawnSync(process.execPath, [REVIEW, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

test('review-video --json: findings envelope with sync.* info findings and a 40-cut cap', t => {
  if (!hasFF || !hasPy) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const outDir = path.join(dir, 'review-json');
  const r = run([clip, outDir, '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'review-video --json');
  assert.equal(env.tool, 'review-video');
  assert.equal(hasCode(env, 'sync.loudness', 'info'), true);
  const cuts = env.findings.filter(f => f.code === 'sync.cut');
  assert.ok(cuts.length <= 40, `cut listing cap broken: ${cuts.length}`);
  assert.ok(cuts.every(f => f.severity === 'info'));
  assert.ok(fs.existsSync(path.join(outDir, 'sheet.jpg')));
  assert.ok(fs.existsSync(path.join(outDir, 'audio.wav')));
  // no stray human text on stdout in --json mode
  assert.match(r.stdout, /^\{/);
});

test('review-video human text keeps its probe/cuts/loudness/sync anchors', t => {
  if (!hasFF || !hasPy) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const outDir = path.join(dir, 'review-text');
  const r = run([clip, outDir]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /^review: clip\.mp4 —/m);
  assert.match(r.stdout, /^cuts: /m);
  assert.match(r.stdout, /^cut times: /m);
  assert.match(r.stdout, /^loudness: /m);
  assert.match(r.stdout, /^sync: /m);
  assert.match(r.stdout, /^sheet: /m);
  assert.match(r.stdout, /^waveform: /m);
  assert.doesNotMatch(r.stdout, /"findings": \[/); // not an envelope in human mode
});

test('review-video usage error is honest (exit 2)', () => {
  const r = run([]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/);
});
