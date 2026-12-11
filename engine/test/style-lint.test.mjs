// S7 style pack: rule matrix (both directions), waivers, ASK-ME from init,
// schema validation, no-exec security, and the dispatcher front door.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import * as XLSXns from 'xlsx';
import { assertEnvelope, hasCode, codesOf, ROOT_DIR } from './helpers.mjs';
const ensureLayout = d => { for (const sub of ['plan', 'plan/json', 'plan/style', 'plan/packets', 'finish', 'finish/json', 'bin', 'scenes']) fs.mkdirSync(path.join(d, sub), { recursive: true }); return d; };

const XLSX = XLSXns.default ?? XLSXns;
const BIN = path.join(ROOT_DIR, 'bin', 'astalene.mjs');
const ENGINE = path.join(ROOT_DIR, 'engine');
const FIXTURE = path.join(ROOT_DIR, 'examples', 'fixture-style');
const HOUSE = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'house-rules.json'), 'utf8'));
const SEV = Object.fromEntries(HOUSE.rules.map(r => [r.code, r.severity]));
const tmp = () => ensureLayout(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-style-')));
const fresh = (src = FIXTURE) => { const d = tmp(); fs.cpSync(src, d, { recursive: true }); return d; };
const run = (args, opts = {}) => spawnSync(process.execPath, [BIN, ...args],
  { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...opts });
const lint = (d, extra = []) => run(['style', d, 'lint', '--json', ...extra]);
const json = (d, f) => { const p = path.join(d, f); return JSON.parse(fs.readFileSync(p, 'utf8')); };
const put = (d, f, doc) => fs.writeFileSync(path.join(d, f), JSON.stringify(doc, null, 2) + '\n');
const edit = (d, f, fn) => fs.writeFileSync(path.join(d, f), fn(fs.readFileSync(path.join(d, f), 'utf8')));

// one seeded violation per rule; muting it must remove exactly that code
const MUTES = {
  'style.ask-me-open': d => { const b = json(d, 'plan/style/brand.json'); b.palette.bg.usage = 'background'; b.voice = ['calm', 'precise', 'warm']; put(d, 'plan/style/brand.json', b); },
  'style.tone-unknown-key': d => { const m = json(d, 'plan/style/MOTION.json'); m.tone_overrides = { stagger_rhythm_ms: 50 }; put(d, 'plan/style/MOTION.json', m); },
  'style.weight-contrast': d => { const b = json(d, 'plan/style/brand.json'); b.type.display_weight = 300; b.type.data_weight = 900; put(d, 'plan/style/brand.json', b); },
  'style.enter-linear': d => edit(d, 'scenes/index.html', s => s.replace("ease: 'none'", "ease: 'power2.out'")),
  'style.display-none-vis': d => edit(d, 'scenes/index.html', s => s.replace('#ghost { display: none; }', '#ghost { opacity: 0; }')),
  'style.easing-families': d => edit(d, 'scenes/index.html', s => s.replace("'back.out(2)'", "'expo.out'")),
  'style.left-top-text': d => edit(d, 'scenes/index.html', s => s.replace('{ left: 100, duration', '{ y: 8, duration')),
  'style.banned-default': d => edit(d, 'scenes/index.html', s => s
    .replace('Inter, sans-serif', 'DejaVu Sans, sans-serif')
    .replace('background:#000', 'background:#101014')
    .replace('#35c9d8', '#8a7cf6')),
  'style.hold-budget': d => {
    const b = json(d, 'plan/json/board.json'); b.sections[0].intent = 'hold: long opening'; put(d, 'plan/json/board.json', b);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['id', 'in', 'out', 'text', 'intent'],
      ['s1', 0, 7, 'a long opening line for the style fixture', 'hold: long opening'],
      ['s2', 7, 12, 'closing card text', 'hold: end card'],
    ]), 'board');
    XLSX.writeFile(wb, path.join(d, 'plan/board.xlsx'));
  },
};
const RULES = Object.keys(MUTES);

test('rule matrix: every seeded violation fires at its documented severity', () => {
  const r = lint(FIXTURE);
  assert.equal(r.status, 1, r.stderr + r.stdout); // errors present
  const env = assertEnvelope(r.stdout, 'fixture-style full matrix');
  assert.equal(env.tool, 'style');
  assert.equal(env.project, 'fixture-style');
  assert.equal(env.tone, 'premium');
  assert.deepEqual(env.files.sort(), ['scenes/clean/index.html', 'scenes/index.html']);
  for (const code of RULES) assert.equal(hasCode(env, code, SEV[code]), true, `${code} (${SEV[code]}) missing: ${codesOf(env)}`);
  // no unseeded codes appear in the fixture
  assert.deepEqual([...new Set(codesOf(env))].sort(), RULES.sort());
});

test('rule matrix: muting one violation removes exactly that rule (both directions)', () => {
  for (const code of RULES) {
    const d = fresh();
    MUTES[code](d);
    const r = lint(d);
    const env = assertEnvelope(r.stdout, `muted ${code}`);
    assert.equal(hasCode(env, code, SEV[code]), false, `${code} still fires after its seed was removed`);
    assert.ok(codesOf(env).some(c => c !== code && RULES.includes(c)), `${code}: the other seeds must still be linted`);
  }
});

test('clean counterpart: all seeds muted => zero findings, clean scene page produces nothing', () => {
  const d = fresh();
  for (const code of RULES) MUTES[code](d);
  const r = lint(d);
  const env = assertEnvelope(r.stdout, 'clean variant');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.deepEqual(env.findings, []);
});

test('waivers: bad reason is an error; a real reason silences and is surfaced with waived_by', () => {
  const d = fresh();
  const m = json(d, 'plan/style/MOTION.json');
  m.waivers = [{ rule: 'style.banned-default', reason: 'abc' }];
  put(d, 'plan/style/MOTION.json', m);
  const bad = assertEnvelope(lint(d).stdout, 'bad waiver');
  assert.equal(hasCode(bad, 'style.waiver-bad-reason', 'error'), true);
  assert.equal(hasCode(bad, 'style.schema', 'error'), false, 'waiver reason length must not be reported twice');

  m.waivers = [{ rule: 'style.banned-default', reason: 'CTA accent approved by the brand lead' }];
  put(d, 'plan/style/MOTION.json', m);
  const env = assertEnvelope(lint(d).stdout, 'valid waiver');
  assert.equal(hasCode(env, 'style.waiver-bad-reason'), false);
  assert.equal(env.findings.filter(f => f.code === 'style.banned-default' && f.severity !== 'info').length, 0);
  assert.ok(env.findings.filter(f => f.code === 'style.banned-default').every(f => f.evidence.waived_by === 'CTA accent approved by the brand lead'));
  assert.equal(env.waivers_applied.length, 1);
  assert.equal(env.waivers_applied[0].waived_by.length, 3); // one banned-default finding per token rule
  assert.equal(hasCode(env, 'style.waiver', 'info'), true);
  // a token-level waiver silences only that token
  m.waivers = [{ rule: 'style.cyan-dark', reason: 'brand accent is intentionally cyan on dark' }];
  put(d, 'plan/style/MOTION.json', m);
  const token = assertEnvelope(lint(d).stdout, 'token waiver');
  assert.equal(token.findings.filter(f => f.code === 'style.banned-default' && f.severity === 'warn').length, 2);
  assert.equal(token.waivers_applied[0].waived_by.length, 1);
});

test('ASK-ME: an init scaffold blocks until filled, then is clean', () => {
  const d = tmp();
  const init = spawnSync(process.execPath, [path.join(ENGINE, 'init.mjs'), 'askme', '--dir', d, '--backend', 'seek'], { encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  const p = path.join(d, 'askme');
  const first = lint(p);
  assert.equal(first.status, 1);
  const env = assertEnvelope(first.stdout, 'init ASK ME');
  assert.ok(env.findings.filter(f => f.code === 'style.ask-me-open' && f.severity === 'error').length >= 4);
  const m = json(p, 'plan/style/MOTION.json');
  Object.assign(m, { tone: 'premium', easing_family: ['power', 'expo'], enter_policy: 'ease-out-only',
    transition_family: 'hard-cut', hold_discipline: 'no-freeze>1s' });
  put(p, 'plan/style/MOTION.json', m);
  const b = json(p, 'plan/style/brand.json');
  for (const v of Object.values(b.palette)) v.usage = 'brand surface';
  Object.assign(b.type, { display: 'DejaVu Sans', data: 'DejaVu Sans Mono', display_weight: 300, data_weight: 900 });
  b.voice = ['calm', 'precise', 'warm'];
  put(p, 'plan/style/brand.json', b);
  const second = lint(p);
  assert.equal(second.status, 0, second.stdout);
  assert.deepEqual(assertEnvelope(second.stdout, 'filled init').findings, []);
});

test('schemas validate the fixture and init style files; tone cells are well formed', () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  for (const [file, doc] of [['motion-language.schema.json', json(FIXTURE, 'plan/style/MOTION.json')],
    ['brand.schema.json', json(FIXTURE, 'plan/style/brand.json')]]) {
    const validate = ajv.compile(JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'schemas', file), 'utf8')));
    assert.equal(validate(doc), true, `${file}: ${JSON.stringify(validate.errors)}`);
  }
  const cells = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'tone-cells.json'), 'utf8'));
  assert.deepEqual(Object.keys(cells.cells), ['playful', 'premium', 'corporate', 'energetic', 'custom']);
  assert.equal(cells.cells.custom, null);
  for (const [name, c] of Object.entries(cells.cells)) {
    if (!c) continue;
    assert.ok(c.base_unit_ms >= 60 && c.base_unit_ms <= 400, name);
    assert.ok(c.easing_family.length <= 2, name);
  }
});

test('security: no project code execution, and a while(true) page cannot hang the linter', () => {
  const src = fs.readFileSync(path.join(ENGINE, 'style-lint.mjs'), 'utf8');
  assert.doesNotMatch(src, /\brequire\s*\(|\bimport\s*\(|\beval\s*\(|new Function\s*\(/);
  const d = fresh();
  for (const code of RULES) MUTES[code](d);
  edit(d, 'scenes/index.html', s => s.replace("'use strict';", "'use strict';\nwhile(true){}"));
  const r = run(['style', d, 'lint', '--json'], { timeout: 10000 });
  assert.equal(r.status, 0, `linter must not execute the page: ${r.stderr}`);
  assert.deepEqual(assertEnvelope(r.stdout, 'no-exec').findings, []);
});

test('dispatcher: style usage errors, --help precision policy, and legacy adoption gap', () => {
  assert.equal(run(['style']).status, 2);
  const bogus = run(['style', FIXTURE, 'bogus']);
  assert.equal(bogus.status, 2);
  assert.match(bogus.stderr, /lint\|render/);
  const help = run(['style', FIXTURE, 'lint', '--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Precision policy/);
  assert.match(help.stdout, /never executes project code/);
  const legacy = lint(path.join(ROOT_DIR, 'examples', 'fixture'));
  assert.equal(legacy.status, 0, legacy.stderr + legacy.stdout);
  assert.equal(hasCode(assertEnvelope(legacy.stdout, 'legacy project'), 'style.adoption-missing', 'info'), true);
});
