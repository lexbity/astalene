// Asset library + ingest: cuts are DISCOVERED from material (receipts), items
// register with use/role_hint, motion items get hash pin + git tag, and lib:
// references resolve through edit sheets and scene plans. Fixtures are
// synthetic (ffmpeg) so the suite stays hermetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assertEnvelope, hasCode, ROOT_DIR } from './helpers.mjs';
import * as XLSXns from 'xlsx';
const ensureLayout = d => { for (const sub of ['plan', 'plan/json', 'plan/style', 'plan/packets', 'finish', 'finish/json', 'bin', 'scenes']) fs.mkdirSync(path.join(d, sub), { recursive: true }); return d; };

const XLSX = XLSXns.default ?? XLSXns;

const BIN = path.join(ROOT_DIR, 'bin', 'astalene.mjs');
const hasFF = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0;
const hasGit = spawnSync('git', ['--version'], { encoding: 'utf8' }).status === 0;
const tmp = () => ensureLayout(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-lib-')));
const run = (args, env = {}) => spawnSync(process.execPath, [BIN, ...args],
  { encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });

const threeShots = dir => {
  const f = path.join(dir, 'three-shots.mp4');
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30,trim=duration=2',
    '-f', 'lavfi', '-i', 'color=c=red:s=320x180:rate=30,trim=duration=2',
    '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:rate=30,trim=duration=2',
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return f;
};
const gappedTone = dir => {
  const f = path.join(dir, 'takes.wav');
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
    '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=0.6',
    '-f', 'lavfi', '-i', 'sine=frequency=880:duration=1',
    '-filter_complex', '[0:a][1:a][2:a]concat=n=3:v=0:a=1', '-c:a', 'pcm_s16le', f], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return f;
};
const firstId = ws => JSON.parse(run(['library', 'list', ws, '--json']).stdout).items[0].id;

test('ingest: footage cuts are DISCOVERED (3 shots → 3 cuts, receipt + strips)', t => {
  if (!hasFF) return t.skip('ffmpeg not available');
  const d = tmp();
  const f = threeShots(d);
  const r = run(['library', 'add', path.join(d, 'ws'), f, '--kind', 'footage', '--role-hint', 'a', '--tags', 'flavite']);
  assert.equal(r.status, 0, r.stderr);
  const id = firstId(path.join(d, 'ws'));
  const item = JSON.parse(run(['library', 'show', path.join(d, 'ws'), id]).stdout);
  assert.equal(item.item.use, 'cut');
  assert.equal(item.item.role_hint, 'a');
  assert.equal(item.item.tags.includes('flavite'), true);
  assert.equal(item.receipt.cuts.length, 3, `scene detection should find 3 shots, got ${item.receipt.cuts.length}`);
  assert.ok(fs.existsSync(path.join(item.dir, 'strips', 'cut01.jpg')), 'per-cut thumbnails');
  // boundaries are real shots: cut01 starts at 0, cut03 ends at ~6s
  assert.equal(item.receipt.cuts[0].in, 0);
  assert.ok(Math.abs(item.receipt.cuts.at(-1).out - 6) < 0.2);
});

test('ingest: audio silence segmentation is the COMPLEMENT of silences (2 tones → 2 cuts)', t => {
  if (!hasFF) return t.skip('ffmpeg not available');
  const d = tmp();
  const f = gappedTone(d);
  const r = run(['library', 'add', path.join(d, 'ws'), f, '--kind', 'audio']);
  assert.equal(r.status, 0, r.stderr);
  const id = firstId(path.join(d, 'ws'));
  const item = JSON.parse(run(['library', 'show', path.join(d, 'ws'), id]).stdout);
  assert.equal(item.receipt.cuts.length, 2, 'tone/gap/tone = TWO cuts (the gap is never a cut)');
  assert.equal(item.receipt.cuts[0].in, 0);
  assert.ok(item.receipt.onsets.length >= 2, 'onsets recorded for within-cut anchors');
  assert.ok(fs.existsSync(path.join(item.dir, 'cuts.json')));
});

test('raw designation: whole-use items refuse cut citations', t => {
  if (!hasFF) return t.skip('ffmpeg not available');
  const d = tmp();
  const f = gappedTone(d);
  const ws = path.join(d, 'ws');
  assert.equal(run(['library', 'add', ws, f, '--kind', 'audio', '--use', 'raw']).status, 0);
  const id = firstId(ws);
  const ok = run(['library', 'resolve', ws, `lib:${id}`]);
  assert.equal(ok.status, 0, ok.stderr);
  const refused = run(['library', 'resolve', ws, `lib:${id}#cut01`]);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /library\.raw-cut/);
});

test('reingest: receipt rebuilt, overlay PRESERVED (labels/selects/notes)', t => {
  if (!hasFF) return t.skip('ffmpeg not available');
  const d = tmp();
  const ws = path.join(d, 'ws');
  assert.equal(run(['library', 'add', ws, threeShots(d), '--kind', 'footage']).status, 0);
  const id = firstId(ws);
  const item = JSON.parse(run(['library', 'show', ws, id]).stdout);
  const overlayPath = path.join(item.dir, 'overlay.json');
  const overlay = { version: '1.0', labels: { cut01: 'pour' }, selects: { cut01: true }, notes: { cut02: 'slate clap — trim head' } };
  fs.writeFileSync(overlayPath, JSON.stringify(overlay, null, 2) + '\n');
  const r = run(['library', 'reingest', ws, id]);
  assert.equal(r.status, 0, r.stderr);
  const kept = JSON.parse(fs.readFileSync(overlayPath, 'utf8'));
  assert.deepEqual(kept, overlay, 're-ingest never touches the overlay');
  // label resolution via overlay
  const byLabel = run(['library', 'resolve', ws, `lib:${id}@pour`]);
  assert.equal(byLabel.status, 0, byLabel.stderr);
  assert.equal(JSON.parse(byLabel.stdout).cut, 'cut01');
});

test('motion items: hash pin AND git tag (code-generated compositions)', t => {
  if (!hasGit) return t.skip('git not available');
  const d = tmp();
  const ws = path.join(d, 'ws');
  fs.mkdirSync(path.join(ws, 'library', 'motion', 'lt'), { recursive: true });
  fs.writeFileSync(path.join(ws, 'library', 'motion', 'lt', 'index.html'), '<html></html>');
  execFileSync('git', ['init'], { cwd: ws });
  execFileSync('git', ['-C', ws, 'config', 'user.email', 't@t'], { cwd: ws });
  execFileSync('git', ['-C', ws, 'config', 'user.name', 't'], { cwd: ws });
  execFileSync('git', ['-C', ws, 'add', '.'], { cwd: ws });
  execFileSync('git', ['-C', ws, 'commit', '-m', 'motion item'], { cwd: ws });
  const r = run(['library', 'add', ws, path.join(ws, 'library', 'motion', 'lt'), '--kind', 'motion']);
  assert.equal(r.status, 0, r.stderr);
  const id = firstId(ws);
  const item = JSON.parse(run(['library', 'show', ws, id]).stdout);
  assert.equal(item.item.content_sha256, item.item.source.sha256, 'motion: content hash pin');
  assert.match(item.item.git_tag.name, /^lib\//, 'motion: git tag recorded');
  const tags = spawnSync('git', ['-C', ws, 'tag'], { encoding: 'utf8' }).stdout;
  assert.ok(tags.includes(item.item.git_tag.name), 'tag exists in the repo');
});

test('edit sheet: lib: refs resolve to receipt boundaries, materialized + role carried', t => {
  if (!hasFF) return t.skip('ffmpeg not available');
  const d = tmp();
  const ws = path.join(d, 'ws');
  assert.equal(run(['library', 'add', ws, threeShots(d), '--kind', 'footage', '--role-hint', 'a']).status, 0);
  const id = firstId(ws);
  assert.equal(run(['new', 'film', '--dir', d]).status, 0);
  const project = path.join(d, 'film');
  const tlPath = path.join(project, 'plan/json/timeline.json');
  const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
  tl.library = { root: '../ws/library' };
  fs.writeFileSync(tlPath, JSON.stringify(tl, null, 2) + '\n');
  const xlsxPath = path.join(project, 'plan/board.xlsx');
  const sheet = rows => {
    const wb = XLSX.readFile(xlsxPath);
    if (wb.SheetNames.includes('edit')) { // replace, not append (Excel replaces too)
      wb.SheetNames.splice(wb.SheetNames.indexOf('edit'), 1);
      delete wb.Sheets.edit;
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'edit');
    XLSX.writeFile(wb, xlsxPath);
  };
  // first: a GOOD sheet resolves green. Sheet in/out are WITHIN-CUT trim ranges
  // layered on the receipt boundary; no in/out = the whole receipt cut.
  sheet([
    { id: 'e1', asset: `lib:${id}#cut02`, scene: 's2', in: 0, out: 1, note: 'red shot', role: 'a' },
    { id: 'e2', asset: `lib:${id}#cut03`, scene: 's3', note: 'blue shot whole', role: 'b' },
  ]);
  assert.equal(run(['edit', project, 'resolve']).status, 0);
  const doc = JSON.parse(fs.readFileSync(path.join(project, 'edit-resolved.json'), 'utf8')).rows;
  const e1 = doc.find(x => x.id === 'e1');
  assert.ok(e1, 'good row resolved');
  assert.match(e1.asset, /^assets\/lib\//, 'materialized project-relative');
  assert.equal(e1.role, 'a');
  assert.equal(e1.lib.cut, 'cut02');
  assert.equal(e1.lib.source_sha256.length, 64);
  // cut02 = source seconds 2→4; sheet trims 0→1s WITHIN the cut → source-absolute frames 60→90
  // (frames must be SOURCE-absolute: filmcraft setBoundaries applies to the materialized whole-source clip)
  assert.deepEqual([e1.resolved.in_frame, e1.resolved.out_frame], [60, 90]);
  assert.ok(fs.existsSync(path.join(project, 'assets', 'lib')), 'source materialized into the project');
  const e2 = doc.find(x => x.id === 'e2');
  assert.equal(e2.lib.cut, 'cut03');
  assert.equal(e2.role, 'b', 'role from the sheet lands on the resolved row');
  // no sheet in/out → the WHOLE receipt cut (blue shot = source seconds 4→6 → frames 120→180)
  assert.deepEqual([e2.resolved.in_frame, e2.resolved.out_frame], [120, 180]);

  // then: a BAD label fails the resolve AND leaves the previous doc untouched
  // (no partial write — errors block the file, by design)
  sheet([
    { id: 'e1', asset: `lib:${id}#cut02`, scene: 's2', in: 0, out: 1, note: 'red shot', role: 'a' },
    { id: 'e2', asset: `lib:${id}@nosuch`, scene: 's3', in: 0, out: 1, role: 'b' },
  ]);
  const before = fs.readFileSync(path.join(project, 'edit-resolved.json'), 'utf8');
  const r = run(['edit', project, 'resolve', '--json']);
  assert.equal(r.status, 1, 'bad label must fail the resolve');
  const env = assertEnvelope(r.stdout, 'lib resolve');
  assert.equal(hasCode(env, 'edit.lib-label-unknown', 'error'), true);
  assert.equal(fs.readFileSync(path.join(project, 'edit-resolved.json'), 'utf8'), before, 'no partial write');
});

test('plan: scenes[].lib resolves at plan time (materialized + role), scenes[].role defaults to a', t => {
  if (!hasFF) return t.skip('ffmpeg not available');
  const d = tmp();
  const ws = path.join(d, 'ws');
  assert.equal(run(['library', 'add', ws, threeShots(d), '--kind', 'footage', '--role-hint', 'b']).status, 0);
  const id = firstId(ws);
  assert.equal(run(['new', 'film', '--dir', d]).status, 0);
  const project = path.join(d, 'film');
  const tlPath = path.join(project, 'plan/json/timeline.json');
  const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
  tl.library = { root: '../ws/library' };
  tl.scenes = [{ id: 's-b', asset: `lib:${id}#cut01`, duration: 2 }];
  fs.writeFileSync(tlPath, JSON.stringify(tl, null, 2) + '\n');
  const p = run(['plan', project, '--mode', 'draft', '--json', '--dry-run']);
  assert.equal(p.status, 0, p.stderr);
  const plan = JSON.parse(p.stdout);
  const step = plan.scene_steps.find(s => s.scene === 's-b');
  assert.ok(step, 'lib scene becomes a scene step');
  assert.equal(step.role, 'b', 'role_hint from registration defaults the reference role');
  assert.equal(step.lib.item, id);
  assert.equal(step.lib.cut, 'cut01');
  assert.ok(fs.existsSync(step.copy.from), 'materialized copy path exists');
});
