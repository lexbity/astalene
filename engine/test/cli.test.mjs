// Dispatcher smoke: bin/videocrafter.mjs wiring - usage errors, the gates passthrough,
// and `new` producing a real project dir (the init fix, through the front door).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertEnvelope, hasCode } from './helpers.mjs';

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

/* ---- S1: status v1 (gates ladder + machine-collected findings) ---- */

test('status prints the gates ladder and exits 0 on the fixture', () => {
  const r = run('status', 'examples/fixture');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /status: fixture/);
  assert.match(r.stdout, /brief/);
  assert.match(r.stdout, /✓ concept/);
  assert.match(r.stdout, /· final/);
});

test('status --json emits a schema-valid envelope with status.gate info findings', () => {
  const r = run('status', 'examples/fixture', '--json');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'status --json');
  assert.equal(env.tool, 'status');
  assert.equal(env.project, 'fixture');
  assert.equal(env.findings.filter(f => f.code === 'status.gate').length, 5);
  assert.equal(hasCode(env, 'status.gate', 'info'), true);
});

test('status.invalid-envelope: a doctored fake tool on PATH is refused, never silent', () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-fake-tool-'));
  const fake = path.join(bin, 'vc-probe');
  fs.writeFileSync(fake, '#!/usr/bin/env node\nconsole.log(JSON.stringify({tool:"probe",findings:[{code:"BAD",severity:"error",message:"m",fix:""}]}));\n');
  fs.chmodSync(fake, 0o755);
  const r = spawnSync(process.execPath,
    [BIN, 'status', 'examples/fixture', '--json'],
    { encoding: 'utf8', env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /status\.invalid-envelope/);
  assert.match(r.stderr, /probe/);
});
