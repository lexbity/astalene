// Doctor contract: --json is the machine shape consumed by setup, CI and the
// desktop manager - so test the SHAPE, not this machine's environment (rows may
// legitimately be warn/miss/fail on any given box). Human mode stays parseable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const DOCTOR = path.join(ROOT, 'config', 'env-doctor.mjs');
const run = (...args) => spawnSync(process.execPath, [DOCTOR, ...args], { encoding: 'utf8' });

const REQUIRED_IDS = ['node', 'npm', 'ffmpeg', 'ffmpeg-features', 'ffprobe', 'chromium', 'playwright-core',
  'hyperframes', 'fonts', 'python', 'numpy', 'comfy', 'freevideo', 'filmcraft'];
const STATUSES = ['ok', 'warn', 'miss', 'fail', 'skip'];

test('--json is a pure JSON contract: every required id present, statuses in enum', () => {
  const r = run('--json');
  assert.equal(r.status === 0 || r.status === 1, true, `exit must be 0 (ready) or 1 (gaps), got ${r.status}: ${r.stderr}`);
  const doc = JSON.parse(r.stdout); // throws if anything else leaked to stdout
  assert.equal(typeof doc.ok, 'boolean');
  assert.equal(typeof doc.summary.required_gaps, 'number');
  assert.equal(typeof doc.summary.warnings, 'number');
  const ids = doc.checks.map(c => c.id);
  for (const id of REQUIRED_IDS) assert.ok(ids.includes(id), `missing check id: ${id}`);
  for (const c of doc.checks) {
    assert.ok(STATUSES.includes(c.status), `bad status for ${c.id}: ${c.status}`);
    assert.equal(typeof c.required, 'boolean', `${c.id} needs a required flag`);
    assert.equal(typeof c.detail, 'string');
    if (c.status === 'miss' || c.status === 'fail') {
      assert.ok(c.fix, `${c.id} is ${c.status} but has no fix hint`);
      assert.ok(['system', 'node', 'python', 'manual'].includes(c.fix.layer), `${c.id} fix layer: ${c.fix.layer}`);
      assert.ok(Array.isArray(c.fix.commands) && c.fix.commands.length, `${c.id} fix commands`);
    }
  }
  const gaps = doc.checks.filter(c => c.required && ['miss', 'fail'].includes(c.status)).length;
  assert.equal(doc.summary.required_gaps, gaps, 'summary.required_gaps must count required miss/fail rows');
  assert.equal(doc.ok, gaps === 0, 'ok must mean zero required gaps');
});

test('required system checks carry a per-distro command; node/python layers are marked as such', () => {
  const doc = JSON.parse(run('--json').stdout);
  const node = doc.checks.find(c => c.id === 'node');
  if (node.status === 'fail') {
    assert.equal(node.fix.layer, 'system');
    assert.match(node.fix.commands[0], /pacman|apt|dnf|zypper|apk|brew|winget/);
  }
  const np = doc.checks.find(c => c.id === 'numpy');
  if (np.status === 'miss') {
    assert.ok(['python', 'system'].includes(np.fix.layer));
    assert.ok(np.fix.alternatives?.length, 'numpy miss must offer the system-package alternative');
  }
});

test('human mode: header, one row per check, exit reflects readiness', () => {
  const r = run();
  assert.match(r.stdout, /astalene env-doctor/);
  const doc = JSON.parse(run('--json').stdout);
  assert.equal(r.status, doc.ok ? 0 : 1, 'exit code must agree with the contract');
  for (const c of doc.checks) assert.match(r.stdout, new RegExp(`^\\s+(ok|warn|MISS|FAIL|skip)\\s+${c.id}\\b`, 'm'), `row for ${c.id}`);
});

test('--comfy override lands in the check detail', () => {
  const doc = JSON.parse(run('--json', '--comfy', 'http://127.0.0.1:59999').stdout);
  const comfy = doc.checks.find(c => c.id === 'comfy');
  assert.match(comfy.detail, /127\.0\.0\.1:59999/);
});
