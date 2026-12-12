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
// a clip with a real scene cut at 1.0s (black -> white) - substrate sync needs cuts
const cutClip = hasFF ? path.join(dir, 'cut-clip.mp4') : null;
if (hasFF) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=black:s=128x96:r=30:d=1',
    '-f', 'lavfi', '-i', 'color=c=white:s=128x96:r=30:d=1',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]', '-map', '2:a',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
    '-movflags', '+faststart', cutClip], { encoding: 'utf8' });
  assert.equal(r.status, 0, `cut fixture generation failed: ${r.stderr}`);
}
const clipFixture = cutClip;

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

/* ---- S3/Q16: sync measured against the DECLARED substrate ---- */
function makeProject(grid, words) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-substrate-'));
  fs.mkdirSync(path.join(d, 'plan/json'), { recursive: true });
  const clip = path.join(d, 'review.mp4');
  fs.copyFileSync(clipFixture, clip);
  const sync = grid === 'beat' ? { grid: 'beat', bpm: 120, tolerance_frames: 2 } : { grid, tolerance_frames: 2 };
  fs.writeFileSync(path.join(d, 'plan/json/timeline.json'), JSON.stringify({
    version: '0.4', project: 'substrate', backend: 'seek',
    format: { width: 128, height: 96, fps: 30, duration: 2 }, audio: { sync, cues_ref: 'plan/json/cues.json' },
  }) + '\n');
  if (words) {
    fs.mkdirSync(path.join(d, 'audio'), { recursive: true });
    fs.writeFileSync(path.join(d, 'audio', 's1.words.json'), JSON.stringify({ words }) + '\n');
  }
  return { d, clip };
}

test('Q16: beat grid uses beat onsets; none skips sync checks with an info finding', t => {
  if (!hasFF || !hasPy) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const { d, clip } = makeProject('beat');
  const beat = run([clip, path.join(d, 'review'), '--json']);
  assert.equal(beat.status, 0, beat.stderr + beat.stdout);
  const env = assertEnvelope(beat.stdout, 'beat substrate');
  assert.equal(hasCode(env, 'sync.cut-onset', 'info'), true);
  assert.equal(env.findings.find(f => f.code === 'sync.cut-onset').evidence.substrate, 'beat');

  const none = makeProject('none');
  const r = run([none.clip, path.join(none.d, 'review'), '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const e = assertEnvelope(r.stdout, 'none substrate');
  assert.equal(hasCode(e, 'sync.skipped', 'info'), true);
  assert.equal(hasCode(e, 'sync.cut-onset'), false);
});

test('Q16: word/speech grid with no transcripts is sync.words-missing, not a fallback', t => {
  if (!hasFF || !hasPy) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const { d, clip } = makeProject('word');
  const r = run([clip, path.join(d, 'review'), '--json']);
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'words missing');
  assert.equal(hasCode(env, 'sync.words-missing', 'error'), true);
  assert.equal(hasCode(env, 'sync.cut-onset'), false);
});

test('Q16: word timings become the substrate onsets when a transcript exists', t => {
  if (!hasFF || !hasPy) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const { d, clip } = makeProject('speech', [
    { text: 'hook', start: 0.2, end: 0.5 }, { text: 'light', start: 1.5, end: 1.9 },
  ]);
  const r = run([clip, path.join(d, 'review'), '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'speech substrate');
  const sync = env.findings.find(f => f.code === 'sync.cut-onset');
  assert.ok(sync);
  assert.equal(sync.evidence.substrate, 'speech');
});

/* ---- S11: designed silence - true digital-silence holes are sync.silence warns ---- */
test('sync.silence warns on true digital-silence holes (sound-design doctrine)', t => {
  if (!hasFF || !hasPy) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const silent = path.join(dir, 'silent.mp4');
  const gen = spawnSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=128x96:rate=30:d=4',
    '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=4', '-t', '4',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
    '-movflags', '+faststart', silent], { encoding: 'utf8' });
  assert.equal(gen.status, 0, `silent fixture failed: ${gen.stderr}`);
  const r = run([silent, path.join(dir, 'review-silent'), '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'silent review');
  const holes = env.findings.filter(f => f.code === 'sync.silence');
  assert.ok(holes.length >= 1, 'expected at least one sync.silence warn on a silent master');
  assert.ok(holes.every(f => f.severity === 'warn' && f.fix.length > 0));
  assert.ok(holes[0].evidence.dur >= 1.5);
});
