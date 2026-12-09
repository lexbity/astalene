// contact-sheet tests: the pure sampling math (the 60fps coverage fix) + an
// integration smoke on a real clip when ffmpeg is available.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sampleStep, main } from '../contact-sheet.mjs';

const hasFF = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0
  && spawnSync('ffprobe', ['-version'], { encoding: 'utf8' }).status === 0;

test('sampleStep: N picks spread over the whole duration at the SOURCE fps', () => {
  // 16s @ 30fps, 12 picks -> step 40 (frame every ~1.33s) - the historical case
  assert.equal(sampleStep(16, 30, 12), 40);
  // THE BUG: a 60fps source must sample at 60, else N picks cover only the first half
  assert.equal(sampleStep(16, 60, 12), 80);
  assert.equal(sampleStep(16, 60, 12) * 12 >= 16 * 60 - 80, true); // covers the full frame range
  assert.equal(sampleStep(6, 29.97, 12), 14);
  // degenerate inputs stay >= 1 (never pick the same frame N times)
  assert.equal(sampleStep(0.1, 30, 12), 1);
  assert.equal(sampleStep(16, 0, 12), 1);
});

test('integration: sheet tiles a real 60fps clip end to end', t => {
  if (!hasFF) return t.skip('ffmpeg/ffprobe not available');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-sheet-'));
  const clip = path.join(dir, 'clip60.mp4');
  const gen = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi',
    '-i', 'testsrc2=size=128x96:rate=60', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip],
  { encoding: 'utf8' });
  assert.equal(gen.status, 0, gen.stderr);
  const out = path.join(dir, 'sheet.jpg');
  process.argv[1] = new URL(import.meta.url).href; // not the CLI entry; call main directly
  main([clip, out, '--frames', '12']);
  const st = fs.statSync(out);
  assert.ok(st.size > 1000, `sheet suspiciously small: ${st.size} bytes`);
});
