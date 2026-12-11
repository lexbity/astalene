// check.mjs determinism prover: --json findings envelope (check.* codes) while
// the human 5-order prover text stays byte-compatible in format (S1/FR-1).
// Browser cases need chromium; skip-guarded so the pure lane stays green.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertEnvelope, hasCode, ROOT_DIR } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHECK = path.join(HERE, '..', 'check.mjs');
const fixture = path.join(ROOT_DIR, 'examples/fixture/scenes/index.html');
const chrome = [process.env.AST_CHROME, '/usr/sbin/chromium', '/usr/bin/chromium'].find(p => p && fs.existsSync(p));
const run = args => spawnSync(process.execPath, [CHECK, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

test('check --json on the fixture: no errors, check.order info, valid envelope', t => {
  if (!chrome) return t.skip('chromium not available');
  const r = run([fixture, '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'check --json');
  assert.equal(env.tool, 'check');
  assert.equal(hasCode(env, 'check.order', 'info'), true);
  assert.equal(env.findings.some(f => f.severity === 'error'), false);
  assert.match(env.findings.find(f => f.code === 'check.order').message, /identical across 5 render orders/);
});

test('check --json catches a wall-clock call as check.source-nondeterministic', t => {
  if (!chrome) return t.skip('chromium not available');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-check-json-'));
  fs.mkdirSync(path.join(dir, 'scenes'), { recursive: true });
  const page = path.join(dir, 'scenes', 'index.html');
  fs.writeFileSync(page, `<!doctype html><html><body><div id="stage"></div><script>
window.DURATION = 1; window.FPS = 30;
window.seek = t => { document.getElementById('stage').textContent = String(Math.random()); };
</script></body></html>`);
  const r = run([page, '--json']);
  assert.equal(r.status, 1);
  assert.equal(hasCode(assertEnvelope(r.stdout, 'check wallclock'), 'check.source-nondeterministic', 'error'), true);
});

test('check human text still prints the prover OK / order lines', t => {
  if (!chrome) return t.skip('chromium not available');
  const r = run([fixture]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /check examples\/fixture\/scenes\/index\.html \(seed 7\)/);
  assert.match(r.stdout, /probes identical across 5 render orders/);
  assert.match(r.stdout, /deterministic: pure seek\(t\)/);
  assert.match(r.stdout, /^OK$/m);
  assert.doesNotMatch(r.stdout, /"findings": \[/);
});
