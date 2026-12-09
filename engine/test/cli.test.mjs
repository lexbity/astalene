// Dispatcher smoke: bin/videocrafter.mjs wiring - usage errors, the gates passthrough,
// and `new` producing a real project dir (the init fix, through the front door).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const BIN = path.join(ROOT, 'bin', 'videocrafter.mjs');
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

test('usage errors exit 2 with guidance', () => {
  const unknown = run('bogus-command');
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown command/);

  for (const bare of [['gates'], ['board'], ['check'], ['master']]) {
    const r = run(...bare);
    assert.equal(r.status, 2, `bare "${bare}" should exit 2`);
    assert.match(r.stderr + r.stdout, /usage|<project-dir>|required/i, `bare "${bare}" should guide`);
  }
});

test('gates passthrough: status on a real fixture exits 0', () => {
  const r = run('gates', 'examples/fixture', 'status');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /gates:/);
});

test('new scaffolds a project through the dispatcher (v0.3, ledger empty)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-cli-'));
  const r = run('new', 'clismoke', '--dir', dir, '--backend', 'seek');
  assert.equal(r.status, 0, r.stderr);
  const project = path.join(dir, 'clismoke');
  const tl = JSON.parse(fs.readFileSync(path.join(project, 'timeline.json'), 'utf8'));
  assert.equal(tl.version, '0.3');
  assert.equal(tl.source.contract, 'seek');
  assert.equal(tl.gates, undefined);
  assert.equal(fs.existsSync(path.join(project, 'gates.log.jsonl')), false); // ledger starts empty
  const status = run('gates', path.join(path.relative(ROOT, dir), 'clismoke'), 'status');
  assert.equal(status.status, 0, status.stderr);
  assert.match(status.stdout, /empty, all pending/);
});
