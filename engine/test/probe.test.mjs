// probe.mjs round-trip against ffmpeg-generated clips: the spec gate must pass good
// masters and fail each violated expectation (width, fps, audio, faststart).
// Skip-guarded: the suite stays green on machines without ffmpeg/ffprobe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROBE = path.join(HERE, '..', 'probe.mjs');
const hasFF = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0
  && spawnSync('ffprobe', ['-version'], { encoding: 'utf8' }).status === 0;

const dir = hasFF ? fs.mkdtempSync(path.join(os.tmpdir(), 'vc-probe-')) : null;
const gen = (name, extra) => {
  const file = path.join(dir, name);
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=128x96:rate=30',
    ...(extra.input ?? []), '-t', '1',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    ...(extra.flags ?? ['-movflags', '+faststart']),
    ...(extra.mapAudio ? ['-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-shortest'] : []),
    file], { encoding: 'utf8' });
  assert.equal(r.status, 0, `fixture generation failed: ${r.stderr}`);
  return file;
};
const probe = (file, expect) => spawnSync(process.execPath, [PROBE, file, ...(expect ? ['--expect', expect] : [])], { encoding: 'utf8' });

test('probe passes a well-formed master and reports spec fields', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const good = gen('good.mp4', { mapAudio: true, input: ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1'] });
  const r = probe(good, 'width:128,height:96,fps:30,dur:1,faststart:yes,audio:yes');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /probe OK/);
  const report = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'), r.stdout.lastIndexOf('}') + 1));
  assert.equal(report.codec, 'h264');
  assert.equal(report.pix_fmt, 'yuv420p');
  assert.equal(report.audio, true);
  assert.equal(typeof report.lufs, 'number'); // loudness measured, not guessed
  assert.equal(typeof report.true_peak, 'number');
});

test('probe fails on each violated expectation', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const good = gen('good.mp4', {});

  const wrongW = probe(good, 'width:1920');
  assert.equal(wrongW.status, 1);
  assert.match(wrongW.stderr, /width: got 128/);

  const wrongFps = probe(good, 'fps:60');
  assert.equal(wrongFps.status, 1);
  assert.match(wrongFps.stderr, /fps: got 30/);

  const silent = gen('silent.mp4', {});
  const wantsAudio = probe(silent, 'audio:yes');
  assert.equal(wantsAudio.status, 1);
  assert.match(wantsAudio.stderr, /audio/);

  // no faststart flag -> moov lands after mdat -> the faststart expectation must fail
  const unfast = gen('unfast.mp4', { flags: [] });
  const fast = probe(unfast, 'faststart:yes');
  assert.equal(fast.status, 1);
  assert.match(fast.stderr, /faststart: moov not before mdat/);
});

test('probe defaults hold the floor: h264/yuv420p even with no --expect', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  // a qtrle/mov fixture would fail codec defaults; here we assert the happy default
  const good = gen('good.mp4', {});
  const r = probe(good);
  assert.equal(r.status, 0, r.stderr);
});
