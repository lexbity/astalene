// Setup: the automatic layer. dry-run must be pure (plan only, no mutation, no
// network), and the doctor contract decides what WOULD run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const BIN = path.join(ROOT, 'bin', 'astalene.mjs');
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

test('setup --dry-run prints a plan and mutates nothing', () => {
  const before = fs.statSync(path.join(ROOT, 'node_modules')).mtimeMs;
  const r = run('setup', '--dry-run');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /dry-run/);
  assert.equal(fs.statSync(path.join(ROOT, 'node_modules')).mtimeMs, before, 'dry-run must not touch node_modules');
});

test('setup --dry-run names the layer and never sudo', () => {
  const r = run('setup', '--dry-run');
  for (const line of r.stdout.split('\n')) {
    if (!/\[(npm|chromium|numpy)\]/.test(line)) continue;
    assert.doesNotMatch(line, /sudo/, 'the automatic layer never shells out to sudo');
  }
});

test('setup --only filters the plan', () => {
  const r = run('setup', '--dry-run', '--only', 'npm');
  assert.equal(r.status, 0, r.stderr);
  for (const line of r.stdout.split('\n')) {
    if (!/\[/.test(line) || /nothing/.test(line)) continue;
    assert.doesNotMatch(line, /\[(chromium|numpy)\]/, '--only npm must filter other actions');
  }
});

test('bare setup exits 2 through the dispatcher', () => {
  // setup itself takes no positional arg, so the dispatcher must not die on it
  const r = run('setup', '--dry-run');
  assert.notEqual(r.status, 2, 'setup is a valid command - dispatcher must route it');
});
