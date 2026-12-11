// S8 compiler: scaffold/manifest/IR happy path, idempotency + merge-by-id,
// --verify drift, --dry-run purity, boundary arithmetic, ownership lint, and the
// hash-pinned board -> manifest -> render chain (scene-build refusal).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as XLSXns from 'xlsx';
import { assertEnvelope, hasCode, codesOf, ROOT_DIR } from './helpers.mjs';
const ensureLayout = d => { for (const sub of ['plan', 'plan/json', 'plan/style', 'plan/packets', 'finish', 'finish/json', 'bin', 'scenes']) fs.mkdirSync(path.join(d, sub), { recursive: true }); return d; };

const XLSX = XLSXns.default ?? XLSXns;
const BIN = path.join(ROOT_DIR, 'bin', 'astalene.mjs');
const ENGINE = path.join(ROOT_DIR, 'engine');
const FIXTURE = path.join(ROOT_DIR, 'examples', 'fixture-compile');
const tmp = () => ensureLayout(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-compile-')));
const fresh = () => { const d = tmp(); fs.cpSync(FIXTURE, d, { recursive: true }); return d; };
const run = (d, flags = []) => spawnSync(process.execPath, [BIN, 'compile', d, ...flags],
  { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const put = (p, doc) => fs.writeFileSync(p, JSON.stringify(doc, null, 2) + '\n');
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const snapshot = d => {
  const files = [];
  const walk = x => { for (const e of fs.readdirSync(x, { withFileTypes: true })) {
    const p = path.join(x, e.name);
    if (e.isDirectory()) walk(p); else files.push([path.relative(d, p), hash(p), fs.statSync(p).mtimeMs]);
  } };
  walk(d);
  return files.sort((a, b) => a[0].localeCompare(b[0]));
};
const ROWS = [
  ['id', 'in', 'out', 'text', 'intent', 'motion'],
  ['s1', 0, 3, 'hook line', 'cold open', 'rise+fade'],
  ['s2', 3, 6, 'second beat', 'hold: hero moment', 'highlight sweep'],
  ['s3', 6.5, 10, 'type beat', 'type-on', 'type-on|cursor blink'],
  ['s4', 10, 12, 'closing card', 'hold: end card', 'scale settle'],
];
const writeBoard = (d, rows) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'board');
  XLSX.writeFile(wb, path.join(d, 'plan/board.xlsx'));
  const r = spawnSync(process.execPath, [path.join(ENGINE, 'board-import.mjs'), path.join(d, 'plan/board.xlsx'), d],
    { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};
// overlap boards are refused by board-import (doctrine), so compile's own
// arithmetic is tested against a hand-written board.json fixture.
const writeBoardJson = (d, sections) => put(path.join(d, 'plan/json/board.json'), {
  generated_from: 'plan/board.xlsx', note: 'GENERATED (test fixture)', sections,
});

test('FR-9 happy path: 4 scaffolds + manifest + IR scenes[], board_sha256 pinned', () => {
  const d = fresh();
  const r = run(d, ['--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'compile --json');
  assert.equal(env.tool, 'compile');
  assert.equal(env.project, 'fixture-compile');
  assert.match(env.board_sha256, /^[0-9a-f]{64}$/);
  assert.equal(hasCode(env, 'compile.gap', 'warn'), true); // fixture's intentional gap
  for (const id of ['s1', 's2', 's3', 's4']) {
    assert.ok(fs.existsSync(path.join(d, 'scenes', id, 'index.html')));
    assert.ok(fs.existsSync(path.join(d, 'scenes', id, 'motion-kit.js')));
    const page = fs.readFileSync(path.join(d, 'scenes', id, 'index.html'), 'utf8');
    assert.match(page, new RegExp(`<!-- ${id}: SCAFFOLD`));
    assert.match(page, /window\.DURATION = /);
  }
  const m = read(path.join(d, 'plan/json/sections-manifest.json'));
  assert.equal(m.board_sha256, hash(path.join(d, 'plan/json/board.json')));
  assert.equal(m.fps, 30);
  assert.deepEqual(m.sections.map(s => s.id), ['s1', 's2', 's3', 's4']);
  assert.deepEqual(m.sections[1].motion, ['highlight sweep']); // verbatim from board.json
  const scenes = read(path.join(d, 'plan/json/timeline.json')).scenes;
  assert.deepEqual(scenes.map(s => s.id), ['s1', 's2', 's3', 's4']);
  assert.deepEqual(scenes[1], { id: 's2', page: 'scenes/s2/index.html', duration: 3,
    path: 'scenes/s2/render.mp4', reason: 'hold: hero moment', transition: { type: 'cut' } });
  assert.equal(scenes[2].duration, 3.5);
});

test('idempotency + merge-by-id: recompile writes nothing; sentinel survives unless --force', () => {
  const d = fresh();
  assert.equal(run(d, ['--json']).status, 0);
  const page = path.join(d, 'scenes', 's1', 'index.html');
  const before = snapshot(d);
  const second = assertEnvelope(run(d, ['--json']).stdout, 'second compile');
  assert.equal(codesOf(second).includes('compile.written'), false);
  assert.equal(codesOf(second).includes('compile.ir-written'), false);
  assert.equal(hasCode(second, 'compile.skipped', 'info'), true);
  assert.deepEqual(snapshot(d), before, 'recompile must preserve hashes and mtimes');

  fs.appendFileSync(page, '\n<!-- agent-authored sentinel: keep me -->\n');
  const sentinel = fs.readFileSync(page, 'utf8');
  const third = assertEnvelope(run(d, ['--json']).stdout, 'after authoring');
  assert.equal(hasCode(third, 'compile.page-owned', 'info'), true);
  assert.equal(fs.readFileSync(page, 'utf8'), sentinel, 'merge-by-id must not clobber a scene page');
  assert.equal(run(d, ['--json', '--force']).status, 0);
  assert.doesNotMatch(fs.readFileSync(page, 'utf8'), /sentinel/);
  assert.match(fs.readFileSync(page, 'utf8'), /SCAFFOLD from engine\/compile\.mjs/);
});

test('--verify detects drift; --dry-run writes nothing and prints the planned tree + IR diff', () => {
  const d = fresh();
  assert.equal(run(d, ['--json']).status, 0);
  const before = snapshot(d);
  const dry = run(d, ['--dry-run']);
  assert.equal(dry.status, 0, dry.stderr + dry.stdout);
  const plan = assertEnvelope(dry.stdout, 'compile --dry-run');
  assert.equal(plan.writes, false);
  assert.ok(plan.tree.length >= 9);
  assert.deepEqual(plan.ir_diff.changed, []);
  assert.deepEqual(snapshot(d), before);

  assert.equal(run(d, ['--verify', '--json']).status, 0);
  const mPath = path.join(d, 'plan/json/sections-manifest.json');
  const m = read(mPath); m.sections[0].text = 'DRIFTED TEXT'; put(mPath, m);
  const drifted = run(d, ['--verify', '--json']);
  assert.equal(drifted.status, 1);
  const env = assertEnvelope(drifted.stdout, 'drift');
  assert.equal(hasCode(env, 'compile.drift', 'error'), true);
  assert.match(env.findings.find(f => f.code === 'compile.drift').message, /sections-manifest\.json/);
  assert.notEqual(read(mPath).sections[0].text, 'hook line'); // --verify wrote nothing
});

test('boundary arithmetic: overlap error, gap warn with both ids, bar-neutrality warn', () => {
  const d = fresh();
  const gap = assertEnvelope(run(d, ['--json']).stdout, 'gap');
  assert.match(gap.findings.find(f => f.code === 'compile.gap').message, /s2.*s3/);

  const over = fresh();
  writeBoardJson(over, [
    { id: 's1', in: 0, out: 4, text: 'hook line', intent: 'cold open', motion: ['rise'], refs: [] },
    { id: 's2', in: 3, out: 6, text: 'second beat', intent: 'hold', motion: ['highlight'], refs: [] },
    { id: 's3', in: 6, out: 8, text: 'third', intent: 'type-on', motion: ['type-on'], refs: [] },
  ]);
  const oe = assertEnvelope(run(over, ['--json']).stdout, 'overlap');
  assert.equal(hasCode(oe, 'compile.overlap', 'error'), true);
  assert.equal(run(over, ['--json']).status, 1);

  const bar = fresh();
  writeBoard(bar, [...ROWS, ['s5', 12, 15, 'extra section', 'cold open', 'rise+fade']]);
  const be = assertEnvelope(run(bar, ['--json']).stdout, 'bar neutrality');
  const f = be.findings.find(x => x.code === 'compile.bar-neutrality');
  assert.ok(f, 'adding a 5th section without shrinking others must warn');
  assert.equal(f.severity, 'warn');
  assert.match(f.message, /total grew 2\.5 s/); // 11.5s sections + 3s new = 14.5 vs 12s film
});

test('ownership lint: ../../ escapes and absolute src/href are compile.ownership errors', () => {
  const d = fresh();
  assert.equal(run(d, ['--json']).status, 0);
  const page = path.join(d, 'scenes', 's1', 'index.html');
  fs.appendFileSync(page, '<img src="../../secret.txt">\n<script src="/outside.js"></script>\n');
  const r = run(d, ['--json']);
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'ownership');
  assert.equal(hasCode(env, 'compile.ownership', 'error'), true);
  assert.ok(env.findings.filter(f => f.code === 'compile.ownership').length >= 2);
  // ../vendor/ is explicitly allowed
  const d2 = fresh();
  assert.equal(run(d2, ['--json']).status, 0);
  fs.appendFileSync(path.join(d2, 'scenes', 's1', 'index.html'), '<script src="../vendor/gsap.min.js"></script>\n');
  assert.equal(hasCode(assertEnvelope(run(d2, ['--json']).stdout, 'allowed vendor'), 'compile.ownership'), false);
});

test('stale chain: re-imported board without recompile refuses scene-build with compile.stale-manifest', () => {
  const d = fresh();
  assert.equal(run(d, ['--json']).status, 0);
  const rows = ROWS.map(r => r.map(v => String(v) === 'hook line' ? 'CHANGED HOOK' : v));
  writeBoard(d, rows);
  assert.notEqual(read(path.join(d, 'plan/json/sections-manifest.json')).board_sha256, hash(path.join(d, 'plan/json/board.json')));
  const r = spawnSync(process.execPath, [path.join(ENGINE, 'scene-build.mjs'), d, 'draft', '--json'],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'stale manifest');
  assert.equal(hasCode(env, 'compile.stale-manifest', 'error'), true);
  assert.equal(fs.existsSync(path.join(d, 'finish', 'scenes')), false, 'no render may start on a stale manifest');
});

test('dispatcher usage error is honest', () => {
  const r = spawnSync(process.execPath, [BIN, 'compile'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /compile <project-dir>/);
});
