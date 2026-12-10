// S10/FR-13: consolidated status golden order + --json envelope + adoption gaps
// on a legacy project. Everything is read-only against temp copies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertEnvelope, hasCode, ROOT_DIR } from './helpers.mjs';
import * as G from '../gates-lib.mjs';

const BIN = path.join(ROOT_DIR, 'bin', 'astalene.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vc-status-'));
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const put = (p, doc) => fs.writeFileSync(p, JSON.stringify(doc, null, 2) + '\n');

function project() {
  const d = tmp();
  fs.cpSync(path.join(ROOT_DIR, 'examples', 'fixture-cues'), d, { recursive: true });
  const tlPath = path.join(d, 'timeline.json');
  const tl = read(tlPath); tl.genre = 'explainer'; put(tlPath, tl);
  assert.equal(run('board', d).status, 0); // board.json + cues.json intent
  for (const s of ['brief', 'concept', 'board', 'look']) G.appendEvent(d, {
    event: 'approve', stage: s, at: '', by: 'unknown', origin: 'migrated', packet: null,
    packet_hash: null, pins: [{ role: 'artifact', path: 'index.html', hash: 'fixture' }], note: 'status golden',
  });
  // No dummy video: probe/qc-motion must not run on a fake mp4. Evidence pins a
  // missing master honestly (sha256File -> null on both sides), which is fine for
  // the status freshness check.
  fs.mkdirSync(path.join(d, 'out'), { recursive: true });
  for (const stage of ['look', 'final']) {
    const inputs = G.evidenceInputs(d, stage);
    put(path.join(d, 'out', `critic-evidence.${stage}.json`), { tool: 'critic', findings: [], inputs });
  }
  put(path.join(d, 'out', 'assemble-report.json'), { plan_version: 3, plan_ir_hash: 'a'.repeat(64),
    steps: [{ seq: 1, ok: true, verify: { kind: 'import_count', observed: 2, ok: true } }], verdict: 'green' });
  const nd = path.join(d, 'net', 'abcdef');
  fs.mkdirSync(nd, { recursive: true });
  fs.writeFileSync(path.join(nd, 'manifest.json'), '{}\n');
  fs.writeFileSync(path.join(nd, '.incomplete'), '');
  return d;
}

test('golden status: gates -> cues -> critic -> style -> assembly -> net -> packs -> adoption', () => {
  const d = project();
  const r = run('status', d);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const lines = r.stdout.split('\n').filter(l => /^\s{2}(cues|critic|style|assembly|net|pack|adoption):/.test(l));
  const sections = lines.map(l => l.trim().split(':')[0]);
  assert.deepEqual(sections, ['cues', 'critic', 'critic', 'style', 'assembly', 'net', 'pack']);
  assert.match(r.stdout, /status: fixture-cues/);
  assert.match(r.stdout, /✓ concept/);
  assert.match(r.stdout, /cues: \d+ cues · \d+ verified · \d+ miss/);
  assert.match(r.stdout, /critic: look fresh/);
  assert.match(r.stdout, /critic: final fresh/);
  assert.match(r.stdout, /style: \d+ error\(s\), \d+ warn\(s\)/);
  assert.match(r.stdout, /assembly: green \(1 steps\)/);
  assert.match(r.stdout, /net: 1 record\(s\), 1 incomplete/);
  assert.match(r.stdout, /pack: explainer \(draft\), \d+ rubric item\(s\)/);
});

test('status --json: findings envelope with sections and per-section codes', () => {
  const d = project();
  const r = run('status', d, '--json');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'status --json');
  assert.equal(env.tool, 'status');
  assert.equal(env.project, 'fixture-cues');
  for (const code of ['status.gate', 'status.cues', 'status.critic', 'status.style',
    'status.assembly', 'status.net', 'status.pack'])
    assert.equal(hasCode(env, code), true, `${code} missing`);
  assert.equal(env.findings.filter(f => f.code === 'status.gate').length, 5);
  assert.ok(env.sections.critic.every(c => c.state === 'fresh'));
  assert.equal(env.sections.assembly.verdict, 'green');
  assert.deepEqual(env.sections.net, { records: 1, incomplete: 1 });
  assert.equal(env.sections.pack.name, 'explainer');
});

test('legacy project: adoption gaps are info findings and status stays green (FR-15)', () => {
  const d = tmp();
  fs.cpSync(path.join(ROOT_DIR, 'projects', 'dawn-tide'), d, { recursive: true });
  const r = run('status', d, '--json');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'legacy status');
  for (const code of ['status.adoption-ir', 'status.adoption-cues'])
    assert.equal(hasCode(env, code, 'info'), true, `${code} missing`);
  assert.equal(env.findings.filter(f => f.severity === 'error').length, 0);
  assert.match(run('status', d).stdout, /adoption: status\.adoption-ir/);
  // gateway surface still works on the legacy snapshot
  assert.equal(run('gates', d, 'status').status, 0);
});
