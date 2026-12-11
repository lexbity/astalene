// Brand library: init/list/adopt + provenance drift (style.brand-drift).
// All CLI assertions run the real dispatcher; envelopes are schema-validated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertEnvelope, hasCode, ROOT_DIR } from './helpers.mjs';
const ensureLayout = d => { for (const sub of ['plan', 'plan/json', 'plan/style', 'plan/packets', 'finish', 'finish/json', 'bin', 'scenes']) fs.mkdirSync(path.join(d, sub), { recursive: true }); return d; };

const BIN = path.join(ROOT_DIR, 'bin', 'astalene.mjs');
const tmp = () => ensureLayout(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-brand-')));
const run = (args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

// one project per test: new scaffold (timeline.json + ASK ME style stubs)
function makeProject(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const r = run(['new', 'proj', '--dir', dir]);
  assert.equal(r.status, 0, r.stderr);
  return path.join(dir, 'proj');
}
const sha = p => spawnSync('sha256sum', [p], { encoding: 'utf8' }).stdout.split(' ')[0];

test('brand list: platform starter visible and filled (no ASK ME)', () => {
  const r = run(['brand', 'list', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const env = JSON.parse(r.stdout);
  const starter = env.brands.find(b => b.name === 'starter');
  assert.ok(starter, 'starter brand ships');
  assert.equal(starter.source, 'platform');
  assert.equal(starter.filled, true, 'starter must ship filled - it is the adoptable house look');
});

test('brand init: stubs an ASK ME brand; list marks it unfilled; second init refuses', () => {
  const dir = tmp();
  const ws = path.join(dir, 'ws');
  const r = run(['brand', 'init', ws, 'lex']);
  assert.equal(r.status, 0, r.stderr);
  const motion = JSON.parse(fs.readFileSync(path.join(ws, 'brands', 'lex', 'MOTION.json'), 'utf8'));
  assert.equal(motion.tone, 'ASK ME');
  const list = JSON.parse(run(['brand', 'list', '--ws', ws, '--json']).stdout);
  const lex = list.brands.find(b => b.name === 'lex');
  assert.equal(lex.source, 'workspace');
  assert.equal(lex.filled, false);
  const again = run(['brand', 'init', ws, 'lex']);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already exists/);
});

test('style adopt: copies brand into the project, records hashes, lint is drift-clean', () => {
  const dir = tmp();
  const ws = path.join(dir, 'ws');
  assert.equal(run(['brand', 'init', ws, 'lex']).status, 0);
  const project = makeProject(dir);
  const r = run(['style', project, 'adopt', '--brand', 'lex', '--ws', ws]);
  assert.equal(r.status, 0, r.stderr);
  // the copy is real content, not a link
  const adopted = JSON.parse(fs.readFileSync(path.join(project, 'plan/style', 'adopted.json'), 'utf8'));
  assert.equal(adopted.brand, 'lex');
  assert.equal(adopted.source, 'workspace:lex');
  for (const [f, hash] of Object.entries(adopted.files)) {
    assert.equal(sha(path.join(project, 'plan/style', f)), hash, `style/${f} hash recorded correctly`);
  }
  const lint = run(['style', project, 'lint', '--json']);
  const env = assertEnvelope(lint.stdout, 'adopted lint');
  assert.equal(hasCode(env, 'style.brand-drift'), false, 'fresh adoption is drift-clean');
});

test('style adopt: hand-edited style after adoption fires style.brand-drift', () => {
  const dir = tmp();
  const ws = path.join(dir, 'ws');
  assert.equal(run(['brand', 'init', ws, 'lex']).status, 0);
  const project = makeProject(dir);
  assert.equal(run(['style', project, 'adopt', '--brand', 'lex', '--ws', ws]).status, 0);
  const motionPath = path.join(project, 'plan/style', 'MOTION.json');
  fs.writeFileSync(motionPath, fs.readFileSync(motionPath, 'utf8').replace(/"damping_min": [0-9.]+/, '"damping_min": 0.55'));
  const lint = run(['style', project, 'lint', '--json']);
  const env = assertEnvelope(lint.stdout, 'drift lint');
  const drift = env.findings.filter(f => f.code === 'style.brand-drift');
  assert.ok(drift.some(f => f.message.includes('MOTION.json')), 'drift on the edited file is named');
  assert.equal(drift.some(f => f.message.includes('brand.json')), false, 'untouched file does not drift');
});

test('style adopt: unknown brand and non-project both fail with named codes', () => {
  const dir = tmp();
  const project = makeProject(dir);
  const unknown = run(['style', project, 'adopt', '--brand', 'nosuch', '--json']);
  assert.equal(unknown.status, 1);
  assert.equal(hasCode(assertEnvelope(unknown.stdout, 'unknown brand'), 'style.brand-unknown', 'error'), true);
  const notProject = run(['style', path.join(dir, 'ws'), 'adopt', '--brand', 'starter', '--json']);
  assert.equal(notProject.status, 1);
  assert.equal(hasCode(assertEnvelope(notProject.stdout, 'non-project'), 'style.project-required', 'error'), true);
});

test('style adopt: waivers in project style are craft - refused without --force', () => {
  const dir = tmp();
  const project = makeProject(dir);
  // give the project a waiver first (as if crafted in a previous loop)
  const motionPath = path.join(project, 'plan/style', 'MOTION.json');
  const motion = JSON.parse(fs.readFileSync(motionPath, 'utf8'));
  motion.waivers = [{ rule: 'style.easing-families', reason: 'pilot keeps four ease families by design' }];
  fs.writeFileSync(motionPath, JSON.stringify(motion, null, 2) + '\n');
  const refused = run(['style', project, 'adopt', '--brand', 'starter', '--json']);
  assert.equal(refused.status, 1);
  assert.equal(hasCode(assertEnvelope(refused.stdout, 'waiver refusal'), 'style.brand-waivers', 'error'), true);
  const forced = run(['style', project, 'adopt', '--brand', 'starter', '--force', '--json']);
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(hasCode(assertEnvelope(forced.stdout, 'forced adopt'), 'style.brand-waivers', 'error'), false);
});
