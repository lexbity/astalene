// S11: look library — list JSON, deterministic .cube builds (header/size/identity),
// adopt pinning IR color.look with matching sha256, and honest failure exits.
// Generation needs python3+numpy: skip-guarded like the other media tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT_DIR } from './helpers.mjs';

const BIN = path.join(ROOT_DIR, 'bin', 'astalene.mjs');
const run = (...args) => spawnSync(process.execPath, [BIN, 'look', ...args], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vc-looks-'));
const hasPy = spawnSync('python3', ['-c', 'import numpy'], { encoding: 'utf8' }).status === 0;

test('look list emits the starter library as JSON', t => {
  if (!hasPy) return t.skip('python3+numpy required');
  const r = run('list', '--json');
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.tool, 'look');
  assert.ok(doc.looks.length >= 8, `expected >=8 starter looks, got ${doc.looks.length}`);
  const names = doc.looks.map(l => l.name);
  assert.equal(new Set(names).size, names.length, 'look names must be unique');
  for (const l of doc.looks) {
    assert.equal(typeof l.description, 'string');
    assert.ok(l.default_intensity > 0 && l.default_intensity <= 1);
    assert.ok(l.protect >= 0 && l.protect <= 1);
  }
});

test('look build is deterministic and writes a well-formed .cube', t => {
  if (!hasPy) return t.skip('python3+numpy required');
  const d = tmp();
  const a = path.join(d, 'a.cube'), b = path.join(d, 'b.cube');
  const r1 = run('build', 'teal-orange', '--out', a);
  const r2 = run('build', 'teal-orange', '--out', b);
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(fs.readFileSync(a, 'utf8'), fs.readFileSync(b, 'utf8'), 'same look + intensity must be byte-identical');
  const lines = fs.readFileSync(a, 'utf8').split('\n').filter(Boolean);
  assert.equal(lines[0], 'TITLE "astalene look teal-orange"');
  assert.equal(lines[1], 'LUT_3D_SIZE 33');
  assert.equal(lines[2], 'DOMAIN_MIN 0.0 0.0 0.0');
  assert.equal(lines[3], 'DOMAIN_MAX 1.0 1.0 1.0');
  const data = lines.slice(4);
  assert.equal(data.length, 33 ** 3, `lattice must carry 33^3 points, got ${data.length}`);
  const first = data[0].split(' ').map(Number), last = data.at(-1).split(' ').map(Number);
  for (const v of [...first, ...last]) assert.ok(v >= 0 && v <= 1, 'lattice values stay in the unit domain');
  for (const v of last) assert.ok(v >= 0.95, `white point survives the look (got ${data.at(-1)})`);
});

test('look build --intensity 0 is the identity cube for every look', t => {
  if (!hasPy) return t.skip('python3+numpy required');
  const d = tmp();
  const a = path.join(d, 'a.cube'), b = path.join(d, 'b.cube');
  assert.equal(run('build', 'teal-orange', '--out', a, '--intensity', '0').status, 0);
  assert.equal(run('build', 'wedding-pastel', '--out', b, '--intensity', '0').status, 0);
  const body = f => fs.readFileSync(f, 'utf8').split('\n').slice(1).join('\n'); // strip TITLE
  assert.equal(body(a), body(b), 'intensity 0 = identity regardless of look');
  const data = fs.readFileSync(a, 'utf8').split('\n').filter(Boolean).slice(4);
  const first = data[0].split(' ').map(Number);
  assert.deepEqual(first, [0, 0, 0]);
});

test('look build failures are honest (unknown look exit 1, usage exit 2)', t => {
  if (!hasPy) return t.skip('python3+numpy required');
  const d = tmp();
  const bad = run('build', 'no-such-look', '--out', path.join(d, 'x.cube'));
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /unknown look/);
  const noargs = run();
  assert.equal(noargs.status, 2);
  assert.match(noargs.stderr, /usage/);
});

test('look adopt pins IR color.look with the cube hash', t => {
  if (!hasPy) return t.skip('python3+numpy required');
  const d = tmp();
  const cube = path.join(d, 'l.cube');
  assert.equal(run('build', 'portrait-warm', '--out', cube).status, 0);
  const proj = path.join(d, 'proj');
  fs.mkdirSync(path.join(proj, 'plan/json'), { recursive: true });
  const ir = path.join(proj, 'plan/json/timeline.json');
  fs.writeFileSync(ir, JSON.stringify({ version: '0.4', project: 'lookproj', backend: 'seek', format: { width: 320, height: 180, fps: 30, duration: 2 }, source: { page: 'index.html', contract: 'seek' }, audio: {}, outputs: [] }));
  const r = run('adopt', proj, 'portrait-warm', '--from', cube);
  assert.equal(r.status, 0, r.stderr);
  const tl = JSON.parse(fs.readFileSync(ir, 'utf8'));
  assert.equal(tl.color.look.name, 'portrait-warm');
  assert.equal(tl.color.look.path, 'assets/looks/portrait-warm.cube');
  const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(proj, 'assets/looks/portrait-warm.cube'))).digest('hex');
  assert.equal(tl.color.look.sha256, sha, 'IR sha256 must match the adopted cube on disk');
});

test('look adopt refuses non-projects', t => {
  if (!hasPy) return t.skip('python3+numpy required');
  const d = tmp();
  const r = run('adopt', d, 'teal-orange');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no plan\/json\/timeline\.json/);
});
