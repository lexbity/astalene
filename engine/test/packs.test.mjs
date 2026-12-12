// S10/FR-12: genre-pack STATUS.json data, real EVALS rubric parsing into gate
// packets, draft banners, and pack.status-missing in the consolidated status.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { assertEnvelope, hasCode, ROOT_DIR } from './helpers.mjs';
import * as G from '../gates-lib.mjs';
const ensureLayout = d => { for (const sub of ['plan', 'plan/json', 'plan/style', 'plan/packets', 'finish', 'finish/json', 'bin', 'scenes']) fs.mkdirSync(path.join(d, sub), { recursive: true }); return d; };

const BIN = path.join(ROOT_DIR, 'bin', 'astalene.mjs');
const ENGINE = path.join(ROOT_DIR, 'engine');
const PACKS = ['motion-graphics', 'animation-fundamentals', 'dataviz', 'explainer',
  'vertical', 'music-direction', 'filmcraft-editing', 'sound-design', 'attention-pacing',
  'captions', 'color-grading'];
const tmp = () => ensureLayout(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-packs-')));
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const put = (p, doc) => fs.writeFileSync(p, JSON.stringify(doc, null, 2) + '\n');

test('rubricFor parses the REAL explainer/vertical EVALS checkboxes', () => {
  for (const pack of ['explainer', 'vertical']) {
    const items = G.rubricFor(pack);
    assert.ok(items.length >= 4, `${pack}: expected >=4 rubric items, got ${items.length}`);
    assert.deepEqual(items[0], { item: items[0].item, kind: 'rubric', ref: pack });
    assert.equal(items.every(i => i.kind === 'rubric' && i.ref === pack && !/^\[x\]/.test(i.item)), true);
  }
  assert.match(G.rubricFor('explainer').map(i => i.item).join(' '), /2%/);
  assert.match(G.rubricFor('vertical').map(i => i.item).join(' '), /17 cps/);
  assert.deepEqual(G.rubricFor('no-such-pack'), []);
  assert.equal(G.packOf({ backend: 'hyperframes' }), 'motion-graphics');
  assert.equal(G.packOf({ genre: 'explainer', backend: 'seek' }), 'explainer');
});

test('all eleven genre packs carry schema-valid STATUS.json data', () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validate = ajv.compile(read(path.join(ROOT_DIR, 'schemas', 'pack-status.schema.json')));
  const files = fs.readdirSync(path.join(ROOT_DIR, 'skills', 'create'))
    .filter(d => fs.existsSync(path.join(ROOT_DIR, 'skills', 'create', d, 'STATUS.json')));
  assert.equal(files.length, PACKS.length);
  for (const name of PACKS) {
    const doc = read(path.join(ROOT_DIR, 'skills', 'create', name, 'STATUS.json'));
    assert.equal(validate(doc), true, `${name}: ${JSON.stringify(validate.errors)}`);
    assert.equal(doc.name, name);
  }
  assert.equal(G.packStatus('motion-graphics').status, 'proven');
  assert.deepEqual(G.packStatus('motion-graphics').pilots, ['promo-videocraft']);
  assert.equal(G.packStatus('explainer').status, 'draft');
});

test('new --genre on a draft pack warns (non-blocking); proven packs stay quiet', () => {
  const d = tmp();
  const draft = spawnSync(process.execPath, [path.join(ENGINE, 'init.mjs'), 'draftpilot', '--dir', d, '--genre', 'explainer'],
    { encoding: 'utf8' });
  assert.equal(draft.status, 0, draft.stderr);
  assert.match(draft.stdout, /genre pack "explainer" is draft/);
  const d2 = tmp();
  const proven = spawnSync(process.execPath, [path.join(ENGINE, 'init.mjs'), 'provenpilot', '--dir', d2, '--genre', 'motion-graphics'],
    { encoding: 'utf8' });
  assert.equal(proven.status, 0, proven.stderr);
  assert.doesNotMatch(proven.stdout, /is draft/);
});

test('pack.status-missing warns in status without failing the command', () => {
  const d = tmp();
  put(path.join(d, 'plan/json/timeline.json'), { version: '0.4', project: 'nopack', backend: 'seek', genre: 'no-such-pack',
    format: { width: 320, height: 180, fps: 30, duration: 2 }, source: { page: 'index.html', contract: 'seek' }, audio: {}, outputs: [] });
  const r = run('status', d, '--json');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'missing pack');
  assert.equal(hasCode(env, 'pack.status-missing', 'warn'), true);
});

test('packet checklists carry EVALS rubric items (kind=rubric, ref=pack)', () => {
  const d = tmp();
  fs.cpSync(path.join(ROOT_DIR, 'examples', 'fixture'), d, { recursive: true });
  const tp = path.join(d, 'plan/json/timeline.json');
  const tl = read(tp); tl.genre = 'explainer'; put(tp, tl);
  fs.writeFileSync(path.join(d, 'plan/brief.md'), `# Brief: fixture
- **Subject**: the harness
- **Audience**: devs
- **Goal**: show the gates
- **Duration**: 6 s · 1920x1080 · 16:9
- **CTA**: try it
- **Proof points**: determinism, gates
`);
  const r = run('gates', d, 'request', 'brief');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const packet = read(path.join(d, 'plan/packets', 'brief-001', 'packet.json'));
  const rubric = packet.checklist.filter(c => c.kind === 'rubric');
  assert.ok(rubric.length >= 4, JSON.stringify(packet.checklist));
  assert.equal(rubric.every(c => c.ref === 'explainer'), true);
  assert.match(rubric[0].item, /2%/);
});
