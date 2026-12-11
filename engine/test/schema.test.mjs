// Schema validation: every IR the repo ships (fixtures) and every IR the tooling
// generates (init output) must validate against schemas/timeline.schema.json.
// This is the guard that would have caught init shipping contract:'seek' for
// hyperframes projects - schema/code drift dies here, not in a render.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'timeline.schema.json'), 'utf8'));
const ajv = new Ajv2020({ allErrors: true });
const validate = ajv.compile(schema);

const init = (slug, dir, args = []) => spawnSync(process.execPath,
  [path.join(ROOT, 'engine', 'init.mjs'), slug, '--dir', dir, ...args], { encoding: 'utf8' });

test('schema compiles (draft 2020-12) and accepts the shipped fixture IRs', () => {
  for (const f of ['examples/fixture/plan/json/timeline.json', 'examples/fixture-hf/plan/json/timeline.json']) {
    const ir = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    assert.deepEqual(validate(ir), true, `${f}: ${JSON.stringify(validate.errors)}`);
  }
});

for (const backend of ['seek', 'hyperframes']) {
  test(`init (${backend}) generates a schema-valid v0.4 IR with the right contract`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `vc-schema-${backend}-`));
    const r = init(`smoke-${backend}`, dir, ['--backend', backend, '--duration', '8']);
    assert.equal(r.status, 0, r.stderr);
    const irPath = path.join(dir, `smoke-${backend}`, 'plan/json/timeline.json');
    const ir = JSON.parse(fs.readFileSync(irPath, 'utf8'));
    assert.deepEqual(validate(ir), true, JSON.stringify(validate.errors));
    assert.equal(ir.version, '0.4');
    assert.equal(ir.audio.cues_ref, 'plan/json/cues.json');
    assert.equal(ir.audio.sync.grid, 'beat');
    assert.equal(ir.gates, undefined);          // v0.3: the ledger is external
    assert.equal(ir.source.contract, backend);  // the init contract bug, pinned shut
  });
}

test('schema rejects malformed IRs (version, missing format, bad backend)', () => {
  const base = { project: 'x', format: { width: 1920, height: 1080, fps: 30, duration: 6 }, source: { page: 'index.html' } };
  assert.deepEqual(validate({ ...base, version: '9.9' }), false);                      // unknown version
  assert.deepEqual(validate({ ...base, version: '0.5' }), false);                      // unknown future version
  assert.deepEqual(validate({ version: '0.3', project: 'x', source: { page: 'i.html' } }), false); // format missing
  assert.deepEqual(validate({ ...base, version: '0.3', format: { width: 1 }, source: { page: 'i.html' } }), false); // format incomplete
  assert.deepEqual(validate({ ...base, version: '0.3', format: { width: 1, height: 1, fps: 30, duration: 1 }, source: { page: 'i.html' }, backend: 'vegas' }), false);
  assert.deepEqual(validate({ ...base, version: '0.3', format: { width: 1, height: 1, fps: 30, duration: 1 }, source: { page: 'i.html' }, backend: 'seek' }), true);
});

/* ---- S3: IR v0.4 additive diff (§6.1) ---- */

test('v0.3 IRs still validate (schema is additive); shipped fixture IRs are v0.4 and validate', () => {
  const v03 = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/fixture-baseline-v03.json'), 'utf8'));
  assert.deepEqual(validate(v03), true, JSON.stringify(validate.errors));
  for (const f of ['examples/fixture/plan/json/timeline.json', 'examples/fixture-hf/plan/json/timeline.json']) {
    const ir = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    assert.equal(ir.version, '0.4');
    assert.deepEqual(validate(ir), true, `${f}: ${JSON.stringify(validate.errors)}`);
  }
  const v4 = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/fixture-cues/plan/json/timeline.json'), 'utf8'));
  assert.equal(v4.version, '0.4');
  assert.deepEqual(validate(v4), true, JSON.stringify(validate.errors));
  assert.equal(v4.audio.sync.grid, 'beat');
  assert.equal(v4.audio.cues_ref, 'plan/json/cues.json');
});

test('audio.sync requires bpm iff grid=beat; cues_ref and scenes[].transition are typed', () => {
  const ir = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/fixture-cues/plan/json/timeline.json'), 'utf8'));
  assert.deepEqual(validate({ ...ir, audio: { ...ir.audio, sync: { grid: 'beat', tolerance_frames: 2 } } }), false);
  assert.deepEqual(validate({ ...ir, audio: { ...ir.audio, sync: { grid: 'word', tolerance_frames: 2 } } }), true);
  assert.deepEqual(validate({ ...ir, audio: { ...ir.audio, sync: { grid: 'speech', bpm: 120, tolerance_frames: -1 } } }), false);
  assert.deepEqual(validate({ ...ir, audio: { ...ir.audio, sync: { grid: 'none', bpm: 120 } } }), true);
  assert.deepEqual(validate({ ...ir, audio: { ...ir.audio, cues_ref: 42 } }), false);
  assert.deepEqual(validate({ ...ir, scenes: [{ id: 's1', reason: 'hook', transition: { type: 'dissolve', frames: 6 } }] }), true);
  assert.deepEqual(validate({ ...ir, scenes: [{ id: 's1', transition: { type: 'wipe' } }] }), false);
});

test('init --genre sets the declared sync substrate (promo beat 120 / explainer word)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-schema-genre-'));
  const r1 = init('promo-smoke', dir, ['--backend', 'hyperframes', '--genre', 'promo', '--duration', '8']);
  assert.equal(r1.status, 0, r1.stderr);
  const promo = JSON.parse(fs.readFileSync(path.join(dir, 'promo-smoke', 'plan/json/timeline.json'), 'utf8'));
  assert.deepEqual(promo.audio.sync, { grid: 'beat', bpm: 120, tolerance_frames: 2 });
  assert.deepEqual(validate(promo), true);
  const r2 = init('explainer-smoke', dir, ['--backend', 'seek', '--genre', 'explainer', '--duration', '8']);
  assert.equal(r2.status, 0, r2.stderr);
  const explainer = JSON.parse(fs.readFileSync(path.join(dir, 'explainer-smoke', 'plan/json/timeline.json'), 'utf8'));
  assert.deepEqual(explainer.audio.sync, { grid: 'word', tolerance_frames: 2 });
  assert.deepEqual(validate(explainer), true);
  // the sound-sheet stub exists but its DELETE ME rows are not imported as cues
  assert.ok(fs.existsSync(path.join(dir, 'promo-smoke', 'plan/json/cues.json')));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'promo-smoke', 'plan/json/cues.json'), 'utf8')).cues, []);
});
