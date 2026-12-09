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
  for (const f of ['examples/fixture/timeline.json', 'examples/fixture-hf/timeline.json']) {
    const ir = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    assert.deepEqual(validate(ir), true, `${f}: ${JSON.stringify(validate.errors)}`);
  }
});

for (const backend of ['seek', 'hyperframes']) {
  test(`init (${backend}) generates a schema-valid v0.3 IR with the right contract`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `vc-schema-${backend}-`));
    const r = init(`smoke-${backend}`, dir, ['--backend', backend, '--duration', '8']);
    assert.equal(r.status, 0, r.stderr);
    const irPath = path.join(dir, `smoke-${backend}`, 'timeline.json');
    const ir = JSON.parse(fs.readFileSync(irPath, 'utf8'));
    assert.deepEqual(validate(ir), true, JSON.stringify(validate.errors));
    assert.equal(ir.version, '0.3');
    assert.equal(ir.gates, undefined);          // v0.3: the ledger is external
    assert.equal(ir.source.contract, backend);  // the init contract bug, pinned shut
  });
}

test('schema rejects malformed IRs (version, missing format, bad backend)', () => {
  const base = { project: 'x', format: { width: 1920, height: 1080, fps: 30, duration: 6 }, source: { page: 'index.html' } };
  assert.deepEqual(validate({ ...base, version: '9.9' }), false);                      // unknown version
  assert.deepEqual(validate({ version: '0.3', project: 'x', source: { page: 'i.html' } }), false); // format missing
  assert.deepEqual(validate({ ...base, version: '0.3', format: { width: 1 }, source: { page: 'i.html' } }), false); // format incomplete
  assert.deepEqual(validate({ ...base, version: '0.3', format: { width: 1, height: 1, fps: 30, duration: 1 }, source: { page: 'i.html' }, backend: 'vegas' }), false);
  assert.deepEqual(validate({ ...base, version: '0.3', format: { width: 1, height: 1, fps: 30, duration: 1 }, source: { page: 'i.html' }, backend: 'seek' }), true);
});
