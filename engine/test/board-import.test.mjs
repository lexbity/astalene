// Doctrine tests for engine/board-import.mjs: overlap errors, gap / reading-budget /
// 5s-ceiling warnings, and the --check staleness flag that `gates require board` and
// look packets rely on. The board import IS the enforcement behind GATE 2 - these
// tests keep it honest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSXns from 'xlsx';
import { assertEnvelope, hasCode, codesOf } from './helpers.mjs';
import { canonicalJson } from '../findings.mjs';
const ensureLayout = d => { for (const sub of ['plan', 'plan/json', 'plan/style', 'plan/packets', 'finish', 'finish/json', 'bin', 'scenes']) fs.mkdirSync(path.join(d, sub), { recursive: true }); return d; };

const XLSX = XLSXns.default ?? XLSXns;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const IMPORT = path.join(HERE, '..', 'board-import.mjs');

const tmp = () => ensureLayout(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-board-')));
const writeBoard = (dir, rows, name = 'plan/board.xlsx') => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['id', 'in', 'out', 'text', 'intent'], ...rows]), 'board');
  const p = path.join(dir, name);
  XLSX.writeFile(wb, p);
  return p;
};
const importBoard = (file, dir, extra = []) =>
  spawnSync(process.execPath, [IMPORT, file, dir, ...extra], { encoding: 'utf8' });

test('valid board imports; board.json is generated with sections', () => {
  const dir = tmp();
  const f = writeBoard(dir, [
    ['s1', 0, 3, 'hook', 'cold open'],
    ['s2', 3, 6, 'beat two', 'hold'],
  ]);
  const r = importBoard(f, dir);
  assert.equal(r.status, 0, r.stderr);
  const bj = JSON.parse(fs.readFileSync(path.join(dir, 'plan/json/board.json'), 'utf8'));
  assert.equal(bj.sections.length, 2);
  assert.equal(bj.sections[1].out, 6);
  assert.match(bj.note, /GENERATED/);
  assert.deepEqual(bj.sections[1].motion, []); // empty motion -> empty list
});

test('overlapping windows are a hard error (doctrine: overlaps = error)', () => {
  const dir = tmp();
  const f = writeBoard(dir, [['s1', 0, 4, 'a', ''], ['s2', 3, 6, 'b', '']]);
  const r = importBoard(f, dir);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /overlap/);
});

test('bad in/out and missing required columns are hard errors', () => {
  const dir = tmp();
  assert.match(importBoard(writeBoard(dir, [['s1', 5, 2, 'backwards', '']]), dir).stderr, /bad in\/out/);
  const dir2 = tmp();
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['id', 'in', 'out'], ['s1', 0, 3]]), 'board');
  const f2 = path.join(dir2, 'b.xlsx');
  XLSX.writeFile(wb, f2);
  assert.match(importBoard(f2, dir2).stderr, /missing 'text'/);
});

test('reading budgets and gaps warn; the 5s ceiling needs a named reason', () => {
  const dir = tmp();
  // 10 words in 1s -> budget suggests >=3s; 0->2 to 3->6 gap; 7s section without reason
  const f = writeBoard(dir, [
    ['s1', 0, 1, 'one two three four five six seven eight nine ten', ''],
    ['s2', 3, 10, 'hold this', ''],
  ]);
  const r = importBoard(f, dir);
  assert.equal(r.status, 0); // warnings do not block
  assert.match(r.stdout, /budget suggests/);
  assert.match(r.stdout, /gap/);
  assert.match(r.stdout, /5s ceiling|> 5s|hold/);
});

test("a named 'hold' intent silences the ceiling warning", () => {
  const dir = tmp();
  const f = writeBoard(dir, [['s1', 0, 7, 'breathe', 'hold: end-card rest']]);
  const r = importBoard(f, dir);
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout, /ceiling/);
});

test('--check: clean when board.json matches, STALE after spreadsheet or plan drift', () => {
  const dir = tmp();
  const f = writeBoard(dir, [['s1', 0, 3, 'hook', '']]);
  assert.equal(importBoard(f, dir).status, 0);
  const c1 = importBoard(f, dir, ['--check']);
  assert.equal(c1.status, 0, c1.stderr);
  assert.match(c1.stdout, /check OK/);

  // spreadsheet edited after import -> plan is stale (edited copy under a new name)
  const f2 = writeBoard(dir, [['s1', 0, 4, 'hook edited', '']], 'board-edited.xlsx');
  const c2 = importBoard(f2, dir, ['--check']);
  assert.equal(c2.status, 1);
  assert.match(c2.stderr, /STALE/);

  // --check never writes: the original pair still matches afterwards
  assert.match(importBoard(f, dir, ['--check']).stdout, /check OK/);

  // hand-edited board.json (the thing doctrine forbids) -> stale
  const bj = JSON.parse(fs.readFileSync(path.join(dir, 'plan/json/board.json'), 'utf8'));
  bj.sections[0].text = 'doctored';
  fs.writeFileSync(path.join(dir, 'plan/json/board.json'), JSON.stringify(bj, null, 2) + '\n');
  const c3 = importBoard(f, dir, ['--check']);
  assert.equal(c3.status, 1);
  assert.match(c3.stderr, /STALE/);
});

test('--check with no board.json at all is stale (import must run first)', () => {
  const dir = tmp();
  const f = writeBoard(dir, [['s1', 0, 3, 'hook', '']]);
  const r = importBoard(f, dir, ['--check']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /STALE/);
});

test('--check still surfaces doctrine warnings without writing', () => {
  const dir = tmp();
  const f = writeBoard(dir, [['s1', 0, 7, 'breathe', '']]);
  const r = importBoard(f, dir, ['--check']);
  assert.equal(r.status, 1); // stale (no board.json yet) ...
  assert.match(r.stdout, /ceiling/); // ... but warnings still print for the packet checklist
});

/* ---- S1: findings envelope + canonical staleness (D8) ---- */

test('--json: clean import emits a schema-valid board-import envelope', () => {
  const dir = tmp();
  const f = writeBoard(dir, [['s1', 0, 3, 'hook', '']]);
  const r = importBoard(f, dir, ['--json']);
  assert.equal(r.status, 0, r.stderr);
  const env = assertEnvelope(r.stdout, 'board-import --json');
  assert.equal(env.tool, 'board-import');
  assert.deepEqual(env.findings, []);
  const bj = JSON.parse(fs.readFileSync(path.join(dir, 'plan/json/board.json'), 'utf8'));
  assert.equal(bj.sections.length, 1);
});

test('--json: doctrine errors and warnings carry named board.* codes', () => {
  const bad = tmp();
  const f = writeBoard(bad, [['s1', 0, 4, 'a', ''], ['s2', 3, 6, 'b', '']]);
  const r = importBoard(f, bad, ['--json']);
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'board overlap');
  assert.equal(hasCode(env, 'board.overlap', 'error'), true);
  assert.ok(env.findings.find(x => x.code === 'board.overlap').fix.trim());

  const missing = tmp();
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['id', 'in', 'out'], ['s1', 0, 3]]), 'board');
  const f2 = path.join(missing, 'b.xlsx');
  XLSX.writeFile(wb, f2);
  const r2 = importBoard(f2, missing, ['--json']);
  assert.equal(r2.status, 1);
  assert.equal(hasCode(assertEnvelope(r2.stdout, 'missing column'), 'board.missing-column', 'error'), true);

  const badWindow = tmp();
  const r3 = importBoard(writeBoard(badWindow, [['s1', 5, 2, 'backwards', '']]), badWindow, ['--json']);
  assert.equal(hasCode(assertEnvelope(r3.stdout, 'bad window'), 'board.bad-window', 'error'), true);

  const warns = tmp();
  const r4 = importBoard(writeBoard(warns, [
    ['s1', 0, 1, 'one two three four five six seven eight nine ten', ''],
    ['s2', 3, 10, 'breathe', ''],
  ]), warns, ['--json']);
  assert.equal(r4.status, 0); // warnings never block
  const env4 = assertEnvelope(r4.stdout, 'board warnings');
  for (const code of ['board.budget', 'board.gap', 'board.ceiling'])
    assert.equal(hasCode(env4, code, 'warn'), true, `${code} missing from ${JSON.stringify(codesOf(env4))}`);
});

test('--check --json: stale board.json is a board.stale error, not silent', () => {
  const dir = tmp();
  const f = writeBoard(dir, [['s1', 0, 3, 'hook', '']]);
  importBoard(f, dir);
  const bj = JSON.parse(fs.readFileSync(path.join(dir, 'plan/json/board.json'), 'utf8'));
  bj.sections[0].text = 'doctored';
  fs.writeFileSync(path.join(dir, 'plan/json/board.json'), JSON.stringify(bj, null, 2) + '\n');
  const r = importBoard(f, dir, ['--check', '--json']);
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'board --check --json stale');
  assert.equal(hasCode(env, 'board.stale', 'error'), true);
  assert.equal(importBoard(f, dir).status, 0); // re-import restores the generated plan
  const clean = importBoard(f, dir, ['--check', '--json']);
  assert.equal(clean.status, 0, clean.stderr + clean.stdout);
});

test('canonical staleness: reordered JSON keys are NOT drift (D8)', () => {
  const dir = tmp();
  const f = writeBoard(dir, [['s1', 0, 3, 'hook', ''], ['s2', 3, 6, 'beat two', 'hold']]);
  assert.equal(importBoard(f, dir).status, 0);
  const p = path.join(dir, 'plan/json/board.json');
  const bj = JSON.parse(fs.readFileSync(p, 'utf8'));
  const reverse = o => Object.fromEntries(Object.entries(o).reverse());
  const shuffled = reverse(bj);
  shuffled.sections = bj.sections.map(reverse);
  assert.notEqual(JSON.stringify(shuffled), JSON.stringify(bj)); // prove the keys really moved
  fs.writeFileSync(p, JSON.stringify(shuffled, null, 2) + '\n');
  const c = importBoard(f, dir, ['--check']);
  assert.equal(c.status, 0, c.stderr + c.stdout);
  assert.match(c.stdout, /check OK/);
  // canonicalJson is the mechanism, not luck
  assert.equal(canonicalJson(shuffled.sections), canonicalJson(bj.sections));
  const cj = importBoard(f, dir, ['--check', '--json']);
  assert.equal(cj.status, 0);
  assert.deepEqual(codesOf(assertEnvelope(cj.stdout, 'canonical --json')), []);
});

test('human warnings keep their format and gain [code] tags', () => {
  const dir = tmp();
  const f = writeBoard(dir, [['s1', 0, 7, 'breathe', ''], ['s2', 9, 12, 'more', '']]);
  const r = importBoard(f, dir);
  assert.equal(r.status, 0);
  assert.match(r.stdout, / {2}warn {2}.*ceiling.*\[board\.ceiling\]/);
  assert.match(r.stdout, / {2}warn {2}.*gap.*\[board\.gap\]/);
});

/* ---- S3: sound sheet -> cues.json intent (single source, not board.json) ---- */

function writeSoundBoard(dir, rows, extra = {}) {
  const p = writeBoard(dir, rows);
  const wb = XLSX.readFile(p);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['t', 'kind', 'event', 'spec', 'sync_to', 'anchor', 'ref', 'near_t', 'delta_frames', 'search_ms', 'index', 'regex', 'asset'],
    [0, 'music', 'bed starts', 'pad', 'film start', 'absolute', '', '', '', '', '', '', ''],
    [1, 'sfx', 'beat hit', 'click', 'beat 2', 'beat', '', '', 0, '', '', '', ''],
    ['', '', '', '', '', '', '', '', '', '', '', '', ''],
  ]), 'sound');
  XLSX.writeFile(wb, p);
  if (extra.ir) fs.writeFileSync(path.join(dir, 'plan/json/timeline.json'), JSON.stringify(extra.ir) + '\n');
  return p;
}

test('sound-sheet import writes cues.json intent; board.json has no audio_cues', () => {
  const dir = tmp();
  const f = writeSoundBoard(dir, [['s1', 0, 4, 'hook', '']]);
  const r = importBoard(f, dir, ['--json']);
  assert.equal(r.status, 0, r.stderr);
  const env = assertEnvelope(r.stdout, 'sound-sheet import');
  assert.equal(hasCode(env, 'board.overlap'), false);
  const cp = path.join(dir, 'plan/json/cues.json');
  assert.ok(fs.existsSync(cp));
  const doc = JSON.parse(fs.readFileSync(cp, 'utf8'));
  assert.equal(doc.version, '1.0');
  assert.equal(doc.grid.kind, 'beat');
  assert.deepEqual(doc.cues.map(c => c.id), ['c1', 'c2']);
  assert.equal(doc.cues[1].anchor.type, 'beat');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'plan/json/board.json'), 'utf8')).audio_cues, undefined);
  assert.match(r.stdout, /"tool": "board-import"/);
});

test('--check covers cues intent staleness via checkCues (no duplicated grammar)', () => {
  const dir = tmp();
  const f = writeSoundBoard(dir, [['s1', 0, 4, 'hook', '']]);
  assert.equal(importBoard(f, dir).status, 0);
  const c1 = importBoard(f, dir, ['--check', '--json']);
  assert.equal(c1.status, 0, c1.stderr);
  assert.equal(hasCode(assertEnvelope(c1.stdout, 'clean cues check'), 'cues.stale'), false);

  // edit the sound sheet without re-importing -> cues.json intent is stale
  const wb = XLSX.readFile(f);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets.sound);
  rows.find(r => r.event === 'beat hit').t = 1.4;
  wb.Sheets.sound = XLSX.utils.json_to_sheet(rows);
  XLSX.writeFile(wb, f);
  const c2 = importBoard(f, dir, ['--check', '--json']);
  assert.equal(c2.status, 1);
  assert.equal(hasCode(assertEnvelope(c2.stdout, 'stale cues check'), 'cues.stale', 'error'), true);
});


test('pacing: mechanical rhythm (>=6 near-identical durations) warns board.pacing-flat', () => {
  const dir = tmp();
  const rows = Array.from({ length: 7 }, (_, i) => [`s${i + 1}`, i * 3, i * 3 + 3, `beat ${i + 1}`, '']);
  const f = writeBoard(dir, rows);
  const r = importBoard(f, dir, ['--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(hasCode(assertEnvelope(r.stdout, 'flat rhythm'), 'board.pacing-flat', 'warn'), true);
  const text = importBoard(f, dir);
  assert.match(text.stdout, /mechanical rhythm/);
});

test('pacing: declared IR band violation warns board.asl; in-band stays quiet', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan/json/timeline.json'), JSON.stringify({
    version: '0.4', project: 'pacing', backend: 'seek', pacing: { asl_min: 1, asl_max: 2 },
    format: { width: 320, height: 180, fps: 30, duration: 9 }, source: { page: 'index.html', contract: 'seek' }, audio: {}, outputs: [],
  }));
  const rows = [['s1', 0, 3, 'hook', ''], ['s2', 3, 6, 'beat', ''], ['s3', 6, 9, 'payoff', '']];
  const f = writeBoard(dir, rows);
  const r = importBoard(f, dir, ['--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(hasCode(assertEnvelope(r.stdout, 'asl outside band'), 'board.asl', 'warn'), true);

  // widen the band to cover the 3s ASL -> no board.asl
  const tl = JSON.parse(fs.readFileSync(path.join(dir, 'plan/json/timeline.json'), 'utf8'));
  tl.pacing = { asl_min: 2, asl_max: 4 };
  fs.writeFileSync(path.join(dir, 'plan/json/timeline.json'), JSON.stringify(tl));
  const r2 = importBoard(f, dir, ['--json']);
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(hasCode(assertEnvelope(r2.stdout, 'asl inside band'), 'board.asl'), false);
});
