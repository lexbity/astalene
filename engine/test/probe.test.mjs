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
import { parseExpect } from '../probe.mjs';
import { assertEnvelope, hasCode } from './helpers.mjs';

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
    '-c:v', extra.codec ?? 'libx264', '-pix_fmt', extra.pixfmt ?? 'yuv420p',
    ...(extra.flags ?? ['-movflags', '+faststart']),
    ...(extra.mapAudio ? ['-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-shortest'] : []),
    file], { encoding: 'utf8' });
  assert.equal(r.status, 0, `fixture generation failed: ${r.stderr}`);
  return file;
};
const probe = (file, expect) => spawnSync(process.execPath, [PROBE, file, ...(expect ? ['--expect', expect] : [])], { encoding: 'utf8' });
const probeJson = (file, expect) => spawnSync(process.execPath, [PROBE, file, ...(expect ? ['--expect', expect] : []), '--json'], { encoding: 'utf8' });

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

/* ---- S1: findings envelope + formalized expectation grammar ---- */

test('parseExpect: num, num±tol, bool, text, unknown and bad operands', () => {
  const specs = parseExpect('width:1920,height:1080 fps:30 dur:6±0.1 lufs:-14+/-1 audio:yes faststart:no codec:hevc');
  assert.deepEqual(specs.map(s => [s.key, s.op, s.value, s.tol]), [
    ['width', 'num', 1920, null], ['height', 'num', 1080, null], ['fps', 'num', 30, null],
    ['dur', 'num', 6, 0.1], ['lufs', 'num', -14, 1], ['audio', 'bool', true, null],
    ['faststart', 'bool', false, null], ['codec', 'text', 'hevc', null],
  ]);
  assert.equal(parseExpect('widht:1920')[0].op, 'unknown');
  assert.equal(parseExpect('width:abc')[0].op, 'bad');
  assert.equal(parseExpect('nothing-here')[0].op, 'bad');
  assert.equal(parseExpect('audio:maybe')[0].op, 'bad');
  assert.equal(parseExpect('width:1±2')[0].tol, 2);
});

test('probe --json: green master emits a schema-valid envelope with zero errors', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const good = gen('green.master.mp4', { mapAudio: true, input: ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1'] });
  const r = probeJson(good, 'width:128,height:96,fps:30,dur:1,faststart:yes,audio:yes');
  assert.equal(r.status, 0, r.stderr);
  const env = assertEnvelope(r.stdout, 'probe --json green');
  assert.equal(env.tool, 'probe');
  assert.equal(env.findings.length, 0);
  assert.equal(env.report.codec, 'h264');
  assert.equal(env.report.audio, true);
  assert.equal(typeof env.report.lufs, 'number');
});

test('probe --json negative matrix: one mutated expect per key yields its named code', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const good = gen('matrix.mp4', {});
  const silent = gen('matrix-silent.mp4', {});
  const unfast = gen('matrix-unfast.mp4', { flags: [] });
  const withAudio = gen('matrix-audio.mp4', { mapAudio: true, input: ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1'] });
  const cases = [
    ['width:1920', good, 'probe.width'],
    ['height:1080', good, 'probe.height'],
    ['fps:60', good, 'probe.fps'],
    ['dur:5', good, 'probe.duration'],
    ['audio:yes', silent, 'probe.audio'],
    ['lufs:-40±1', withAudio, 'probe.loudness'],
    ['faststart:yes', unfast, 'probe.faststart'],
    ['widht:1920', good, 'probe.unknown-expect'],
    ['width:abc', good, 'probe.bad-expect'],
    ['codec:hevc', good, 'probe.codec'],
  ];
  for (const [expect, file, code] of cases) {
    const r = probeJson(file, expect);
    assert.equal(r.status, 1, `${code}: expected exit 1 (${r.stderr})`);
    const env = assertEnvelope(r.stdout, `probe --json ${code}`);
    assert.equal(hasCode(env, code, 'error'), true, `${code} missing from ${JSON.stringify(env.findings.map(f => f.code))}`);
    const f = env.findings.find(x => x.code === code);
    assert.ok(f.fix.trim().length > 0, `${code}: fix hint required`);
  }
  // delivery floors fire with their own codes when no explicit codec/pix_fmt is expected
  const mpeg4 = gen('floor-codec.mp4', { codec: 'mpeg4' });
  const f1 = assertEnvelope(probeJson(mpeg4).stdout, 'floor-h264');
  assert.equal(hasCode(f1, 'probe.floor-h264', 'error'), true);
  const yuv422 = gen('floor-pixfmt.mp4', { pixfmt: 'yuv422p' });
  const f2 = assertEnvelope(probeJson(yuv422).stdout, 'floor-yuv420p');
  assert.equal(hasCode(f2, 'probe.floor-yuv420p', 'error'), true);
});

test('probe --json: ± tolerance, space-separated and repeated --expect forms', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const good = gen('forms.mp4', {});
  const r1 = probeJson(good, 'dur:1±0.1,fps:30±0.02');
  assert.equal(r1.status, 0, r1.stderr + r1.stdout);
  assert.equal(assertEnvelope(r1.stdout, 'forms ±').findings.length, 0);

  const r2 = spawnSync(process.execPath, [PROBE, good, '--expect', 'width:128', '--expect', 'height:96', '--json'], { encoding: 'utf8' });
  assert.equal(r2.status, 0, r2.stderr + r2.stdout);
  assert.equal(assertEnvelope(r2.stdout, 'repeated --expect').findings.length, 0);

  const r3 = spawnSync(process.execPath, [PROBE, good, '--expect', 'width:128 height:96 fps:30', '--json'], { encoding: 'utf8' });
  assert.equal(r3.status, 0, r3.stderr + r3.stdout);
  assert.equal(assertEnvelope(r3.stdout, 'space form').findings.length, 0);
});

test('probe human text keeps the historical moov / probe OK anchors', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const unfast = gen('anchor-unfast.mp4', { flags: [] });
  const r = probe(unfast, 'faststart:yes');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /faststart: moov not before mdat/);
  assert.match(r.stderr, /\[probe\.faststart\]/); // [code] tag appended, format preserved
  assert.match(r.stdout, /"faststart": false/); // historical JSON report still printed
  const ok = probe(gen('anchor-good.mp4', {}));
  assert.match(ok.stdout, /probe OK/);
});

/* ---- defect #8: unmeasurable expectations must fail loud, never silently pass ---- */
test('lufs expectation on an audio-less master is an error (never a silent pass)', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const mute = gen('mute.mp4', {}); // no audio stream at all
  const r = probeJson(mute, 'lufs:-14±1');
  assert.equal(r.status, 1, r.stdout);
  const env = assertEnvelope(r.stdout, 'mute lufs');
  assert.equal(hasCode(env, 'probe.loudness', 'error'), true);
  assert.match(env.findings.find(f => f.code === 'probe.loudness').message, /no audio stream/);
});

test('faststart:no is enforced in both directions', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const nofs = gen('nofs.mp4', { flags: [] }); // moov at end
  const okR = probe(nofs, 'faststart:no');
  assert.equal(okR.status, 0, okR.stdout + okR.stderr);
  const good = gen('fs.mp4', {}); // -movflags +faststart (default)
  const r = probeJson(good, 'faststart:no');
  assert.equal(r.status, 1, r.stdout);
  assert.equal(hasCode(assertEnvelope(r.stdout, 'faststart no'), 'probe.faststart', 'error'), true);
});
