// Dispatcher smoke: bin/astalene.mjs wiring - usage errors, the gates passthrough,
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
const BIN = path.join(ROOT, 'bin', 'astalene.mjs');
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

test('lint on a hyperframes project dir lints its scenes/ composition', () => {
  const r = run('lint', 'examples/fixture-hf');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout + r.stderr, /0 error\(s\)/);
});

test('gates passthrough: status on a real fixture exits 0', () => {
  const r = run('gates', 'examples/fixture', 'status');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /gates:/);
});

test('new scaffolds a project through the dispatcher (v0.4, ledger empty)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-cli-'));
  const r = run('new', 'clismoke', '--dir', dir, '--backend', 'seek');
  assert.equal(r.status, 0, r.stderr);
  const project = path.join(dir, 'clismoke');
  const tl = JSON.parse(fs.readFileSync(path.join(project, 'plan/json/timeline.json'), 'utf8'));
  assert.equal(tl.version, '0.4');
  assert.equal(tl.source.contract, 'seek');
  assert.equal(tl.gates, undefined);
  assert.equal(fs.existsSync(path.join(project, 'plan/json/gates.log.jsonl')), false); // ledger starts empty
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

/* ---- S3: migrate + cues status line ---- */

test('astalene migrate is idempotent (IR 0.3 -> 0.4 additive, + cues migrate)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-migrate-'));
  fs.cpSync(path.join(ROOT, 'examples/fixture-migrate'), dir, { recursive: true });
  const ip = path.join(dir, 'plan/json/timeline.json');
  const before = JSON.parse(fs.readFileSync(ip, 'utf8'));
  before.version = '0.3';
  before.audio = undefined;
  for (const s of before.scenes ?? []) s.transition = undefined;
  fs.writeFileSync(ip, JSON.stringify(before, null, 2) + '\n');
  assert.equal(JSON.parse(fs.readFileSync(ip, 'utf8')).version, '0.3');
  const r = run('migrate', dir, '--json');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const after = JSON.parse(fs.readFileSync(ip, 'utf8'));
  assert.equal(after.version, '0.4');
  assert.equal(after.audio.sync.grid, 'beat');
  assert.equal(after.audio.cues_ref, 'plan/json/cues.json');
  assert.deepEqual(after.format, before.format); // strictly additive: nothing rewritten
  assert.equal(after.backend, before.backend);
  const second = run('migrate', dir, '--json');
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /migrate\.noop/);
  assert.equal(fs.existsSync(path.join(dir, '.astalene-lock')), false);
});

test('status shows a cues: N cues · K verified · M miss line for v0.4 projects', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-status-cues-'));
  assert.equal(run('new', 'cuesstatus', '--dir', dir, '--backend', 'seek').status, 0);
  const project = path.join(dir, 'cuesstatus');
  const r = run('status', project);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /cues: \d+ cues · \d+ verified · \d+ miss/);
  const j = run('status', project, '--json');
  const env = assertEnvelope(j.stdout, 'status cues');
  assert.equal(env.findings.some(f => f.code === 'status.cues'), true);
});

/* ---- S7: style render produces the human MOTION.md (golden snippet) ---- */

test('style render emits MOTION.md with palette, easing vocabulary, banned list and waivers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-style-render-'));
  fs.cpSync(path.join(ROOT, 'examples/fixture-style'), dir, { recursive: true });
  const r = run('style', dir, 'render');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const md = fs.readFileSync(path.join(dir, 'plan', 'style', 'MOTION.md'), 'utf8');
  assert.match(md, /^# MOTION — fixture-style/m);
  assert.match(md, /GENERATED from `plan\/style\/MOTION\.json`/);
  for (const section of ['## Motion language', '## Easing vocabulary', '## Palette', '## Type pair', '## Banned list', '## Waivers'])
    assert.ok(md.includes(section), `missing ${section}`);
  assert.match(md, /\| bg \| `#101014` \| #101014 \|/); // palette swatch row
  assert.match(md, /style\.cyan-dark/); // banned default token
  assert.match(md, /None\. Every house rule holds\./); // waiver section
  // one-way render is deterministic: byte-identical on a second run
  assert.equal(run('style', dir, 'render').status, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'plan', 'style', 'MOTION.md'), 'utf8'), md);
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
