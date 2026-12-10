// ff.mjs frozen API (S1, D5): sh, ffprobeJSON, ebur128, decodeSeries,
// atomicWrite + the generic metadata=print parser. Media cases are skip-guarded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sh, ffprobeJSON, ebur128, decodeSeries, parseMetadata, atomicWrite } from '../ff.mjs';
import { ROOT_DIR } from './helpers.mjs';

const hasFF = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0
  && spawnSync('ffprobe', ['-version'], { encoding: 'utf8' }).status === 0;
const fixture = path.join(ROOT_DIR, 'examples/fixture/out/video.mp4');
const fixtureAudio = path.join(ROOT_DIR, 'examples/fixture/out/video-audio.mp4');

test('sh: returns code, combined out, stdout and stderr', () => {
  const r = sh(process.execPath, ['-e', 'process.stdout.write("out"); process.stderr.write("err")']);
  assert.equal(r.code, 0);
  assert.equal(r.stdout, 'out');
  assert.equal(r.stderr, 'err');
  assert.equal(r.out, 'outerr');
  assert.equal(sh(process.execPath, ['-e', 'process.exit(3)']).code, 3);
});

test('parseMetadata: generic pts_time + <key>= pairs', () => {
  const text = 'frame:0 pts_time:0.25\nlavfi.signalstats.YDIF=0\n' +
    'frame:1 pts_time:0.5\nlavfi.signalstats.YDIF=2.15202\n';
  assert.deepEqual(parseMetadata(text), [{ t: 0.25, value: 0 }, { t: 0.5, value: 2.15202 }]);
  const custom = 'frame:0 pts_time:1\ncustom.KEY=3.5\n';
  assert.deepEqual(parseMetadata(custom, 'custom.KEY'), [{ t: 1, value: 3.5 }]);
  assert.deepEqual(parseMetadata(''), []);
});

test('atomicWrite: temp + rename, accepts fn writes and returned content, leaves no temp', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-atomic-'));
  const a = path.join(dir, 'a.txt');
  atomicWrite(a, tmp => fs.writeFileSync(tmp, 'from-fn'));
  assert.equal(fs.readFileSync(a, 'utf8'), 'from-fn');
  atomicWrite(a, () => 'from-return');
  assert.equal(fs.readFileSync(a, 'utf8'), 'from-return');
  assert.equal(fs.readdirSync(dir).length, 1, 'no .vc-tmp leftovers');
  assert.throws(() => atomicWrite(a, () => undefined), /wrote no content/);
  assert.equal(fs.readFileSync(a, 'utf8'), 'from-return', 'failed write did not clobber');
  assert.equal(fs.readdirSync(dir).length, 1);
});

test('ffprobeJSON: streams + format from a real fixture', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const mj = ffprobeJSON(fixture);
  assert.equal(mj.streams.find(s => s.codec_type === 'video').codec_name, 'h264');
  assert.equal(+mj.format.duration, 6);
});

test('ebur128: integrated loudness, LRA and true peak from the last summary', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const loud = ebur128(fixtureAudio);
  assert.equal(typeof loud.i, 'number');
  assert.equal(typeof loud.lra, 'number');
  assert.equal(typeof loud.tp, 'number');
  assert.ok(loud.i < -5 && loud.i > -30, `implausible LUFS: ${loud.i}`);
});

test('decodeSeries: tblend+signalstats YDIF pass returns [{t, value}]', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const series = decodeSeries(fixture, { fps: 4 });
  assert.ok(series.length >= 20, `only ${series.length} samples`);
  assert.equal(typeof series[0].t, 'number');
  assert.equal(typeof series[0].value, 'number');
  assert.ok(series[1].t > series[0].t);
  const faster = decodeSeries(fixture, { fps: 8 });
  assert.ok(faster.length > series.length, 'fps option must change the sampling rate');
});

/* ---- defect #10b: one argv parser for the instruments ---- */
test('argpos: boolean flags do not eat the next positional; value flags do', async () => {
  const { argpos, isInfraFailure } = await import('../ff.mjs');
  assert.deepEqual(argpos(['--json', 'f.mp4'], { boolFlags: ['--json'] }), ['f.mp4']);
  assert.deepEqual(argpos(['--windows', '8', 'f.mp4'], { valueFlags: ['--windows'] }), ['f.mp4']);
  assert.deepEqual(argpos(['f.mp4', '--min-run', '2', 'out.d'], { valueFlags: ['--min-run'] }), ['f.mp4', 'out.d']);
  assert.deepEqual(argpos(['--unknown', 'f.mp4'], {}), ['f.mp4'], 'unknown flags are ignored, not positional');
});
test('isInfraFailure: spawn errors and seek-render infra exit 3 are infra; exit 1 is craft', async () => {
  const { isInfraFailure } = await import('../ff.mjs');
  assert.equal(isInfraFailure({ exit: 1 }), false);
  assert.equal(isInfraFailure({ exit: 3 }), true);
  assert.equal(isInfraFailure({ exit: null, error: 'spawn ENOENT' }), true);
  assert.equal(isInfraFailure({ exit: 1, error: null }), false);
  assert.equal(isInfraFailure(null), false);
});
