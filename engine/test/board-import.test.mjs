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

const XLSX = XLSXns.default ?? XLSXns;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const IMPORT = path.join(HERE, '..', 'board-import.mjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vc-board-'));
const writeBoard = (dir, rows, name = 'board.xlsx') => {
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
  const bj = JSON.parse(fs.readFileSync(path.join(dir, 'board.json'), 'utf8'));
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
  const bj = JSON.parse(fs.readFileSync(path.join(dir, 'board.json'), 'utf8'));
  bj.sections[0].text = 'doctored';
  fs.writeFileSync(path.join(dir, 'board.json'), JSON.stringify(bj, null, 2) + '\n');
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
