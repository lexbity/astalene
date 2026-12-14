// comfy.mjs queue: the brief-gate check reads the JSONL ledger (one event per line,
// never a whole-file JSON doc) and must refuse generation without a brief approval.
// Regression: the check once JSON.parse'd the whole ledger file, always threw, and
// every queue run saw "brief is not approved" even right after an approval.
// Both cases die before any network call (bad workflow name fails at template load).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const COMFY = path.join(ENGINE, '..', 'comfy.mjs');
const run = dir => spawnSync(process.execPath, [COMFY, 'queue', dir], { encoding: 'utf8' });

function makeProject(ledger) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-comfy-'));
  fs.mkdirSync(path.join(dir, 'plan/json'), { recursive: true });
  const tl = {
    version: '0.4', project: 't', backend: 'hyperframes',
    format: { width: 1920, height: 1080, fps: 30, duration: 20, aspect: '16:9' },
    color: { working: 'srgb', output: 'bt709', loudness: { target: -14, tp: -1.5, lra: 11 } },
    source: { page: 'scenes/index.html', contract: 'hyperframes' },
    audio: {}, outputs: [{ kind: 'mp4', path: 'finish/video.mp4' }],
    generation: { items: [{ id: 'g1', workflow: 'img/does-not-exist', prompt: 'x', seed: 1, status: 'pending' }] },
  };
  fs.writeFileSync(path.join(dir, 'plan/json/timeline.json'), JSON.stringify(tl, null, 2) + '\n');
  if (ledger !== null) fs.writeFileSync(path.join(dir, 'plan/json/gates.log.jsonl'), ledger);
  return dir;
}

const APPROVE_BRIEF = JSON.stringify({
  event: 'approve', stage: 'brief', at: '2026-12-12T00:00:00Z', by: 'human',
  origin: 'tty', packet: 'brief-001', packet_hash: 'sha256:aa', pins: {}, note: 'ok',
}) + '\n';

test('queue refuses generation without a brief approval in the ledger', () => {
  const dir = makeProject(JSON.stringify({ event: 'request', stage: 'brief' }) + '\n');
  const r = run(dir);
  assert.equal(r.status, 1); // die() exits 1 across comfy.mjs (exit 1 iff error)
  assert.match(r.stderr, /brief is not approved/);
});

test('queue passes the brief gate on a JSONL ledger (regression: whole-file JSON.parse)', () => {
  const dir = makeProject(APPROVE_BRIEF);
  const r = run(dir);
  // the gate check passes; the run dies later at template load (offline-safe, no /prompt call)
  assert.match(r.stderr, /no workflow 'img\/does-not-exist'/);
  assert.doesNotMatch(r.stderr, /brief is not approved/);
});

test('queue refuses on a corrupt ledger line instead of silently seeing no brief', () => {
  const dir = makeProject(APPROVE_BRIEF + '{corrupt\n');
  const r = run(dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /ledger unreadable/);
});
