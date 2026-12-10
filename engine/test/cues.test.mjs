// S3 cue contract: fixture-cues (2-scene seek film, sound sheet with 4 anchors,
// seed-pinned synthesized bed) exercises resolve/verify/check/migrate end to end.
// All CLI assertions run the real dispatcher; envelopes are schema-validated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSXns from 'xlsx';
import { resolveCue, loadCues, soundIntent } from '../cues.mjs';
import { assertEnvelope, hasCode, ROOT_DIR } from './helpers.mjs';

const XLSX = XLSXns.default ?? XLSXns;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.resolve(HERE, '..');
const BIN = path.join(ROOT_DIR, 'bin', 'astalene.mjs');
const FIXTURE = path.join(ROOT_DIR, 'examples', 'fixture-cues');
const SYNTH = path.join(ENGINE, 'synth-music.py');
const ONSETS = path.join(ENGINE, 'onsets.py');
const hasFF = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0;
const hasPy = spawnSync('python3', ['-c', 'import numpy'], { encoding: 'utf8' }).status === 0;
const can = hasFF && hasPy;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vc-cues-'));
const sh = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' });
const cue = (dir, sub, ...extra) => sh(process.execPath, [BIN, 'cues', dir, sub, '--json', ...extra]);
const board = (dir, ...extra) => sh(process.execPath, [BIN, 'board', dir, ...extra]);
const cuesDoc = dir => loadCues(dir);
const pj = dir => path.join(dir, 'cues.json');
const onsets = dir => JSON.parse(fs.readFileSync(path.join(dir, 'audio', 'bed.onsets.json'), 'utf8')).onsets;

// one seed-pinned base fixture (no binaries committed): copy per test for isolation
function makeBase() {
  const dir = tmp();
  fs.cpSync(FIXTURE, dir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'audio'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  const bed = path.join(dir, 'audio', 'bed.wav');
  assert.equal(sh('python3', [SYNTH, '--out', bed, '--seed', '7', '--bpm', '120', '--bars', '2',
    '--style', 'pulse', '--sfx', '1.0:pop,3.0:chime']).status, 0, 'synth-music fixture failed');
  const on = sh('python3', [ONSETS, bed, '--json', '--top', '200', '--min-gap', '0.05']);
  assert.equal(on.status, 0, on.stderr);
  fs.writeFileSync(path.join(dir, 'audio', 'bed.onsets.json'), on.stdout);
  fs.writeFileSync(path.join(dir, 'audio', 's2.words.json'), JSON.stringify({ words: [
    { text: 'hook', start: 0.2, end: 0.5 }, { text: 'light', start: 3.0, end: 3.4 },
    { text: 'everything', start: 3.5, end: 3.9 },
  ] }) + '\n');
  assert.equal(board(dir).status, 0, 'board import failed');
  const master = path.join(dir, 'out', 'video.mp4');
  assert.equal(sh('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=30:d=4',
    '-i', bed, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
    '-ar', '48000', '-shortest', '-movflags', '+faststart', master]).status, 0, 'master fixture failed');
  return dir;
}
const BASE = can ? makeBase() : null;
const fresh = () => { const d = tmp(); fs.cpSync(BASE, d, { recursive: true }); return d; };
// edit a sound-sheet row WITHOUT re-importing (used for staleness + injected defects)
function editSound(dir, fn) {
  const p = path.join(dir, 'board.xlsx');
  const wb = XLSX.readFile(p);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets.sound);
  fn(rows);
  wb.Sheets.sound = XLSX.utils.json_to_sheet(rows);
  XLSX.writeFile(wb, p);
}

/* ---- pure resolver (no toolchain needed) ---- */
test('resolveCue: beat/onset/word/absolute anchors and error codes', () => {
  const ctx = { fps: 30, grid: { kind: 'beat', bpm: 120, tolerance_frames: 2 },
    onsets: [{ t: 1.0, strength: 0.9 }, { t: 1.1, strength: 0.4 }],
    words: [{ i: 0, text: 'hook', start: 0.2 }, { i: 1, text: 'light', start: 3.0 }] };
  assert.deepEqual(resolveCue({ id: 'c', t: 1.02, anchor: { type: 'beat' } }, ctx), { frame: 30, t: 1 });
  assert.deepEqual(resolveCue({ id: 'c', t: 9, anchor: { type: 'onset', near_t: 1, search_ms: 250 } }, ctx), { frame: 30, t: 1 });
  assert.deepEqual(resolveCue({ id: 'c', t: 9, anchor: { type: 'word', regex: '^light$' } }, ctx), { frame: 90, t: 3 });
  assert.deepEqual(resolveCue({ id: 'c', t: 3.04 }, ctx), { frame: 91, t: 91 / 30 });
  assert.deepEqual(resolveCue({ id: 'c', t: 1, anchor: { type: 'beat', delta_frames: -7 } }, ctx), { frame: 23, t: 23 / 30 });
  assert.throws(() => resolveCue({ id: 'c', t: 9, anchor: { type: 'onset', near_t: 9, search_ms: 250 } }, ctx),
    e => e.code === 'cues.anchor-unresolved' && /±0\.25s/.test(e.message));
  assert.throws(() => resolveCue({ id: 'c', t: 9, anchor: { type: 'word', regex: 'nope' } }, ctx),
    e => e.code === 'cues.anchor-unresolved');
  assert.throws(() => resolveCue({ id: 'c', t: 1, anchor: { type: 'beat' } }, { ...ctx, grid: { kind: 'beat' } }),
    e => e.code === 'cues.bpm-missing');
});

test('onsets.py --json / --dips and the preserved human text contract', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const wav = path.join(BASE, 'audio', 'bed.wav');
  const j = sh('python3', [ONSETS, wav, '--json', '--top', '8']);
  assert.equal(j.status, 0, j.stderr);
  const doc = JSON.parse(j.stdout);
  assert.ok(Array.isArray(doc.onsets) && doc.onsets.length <= 8);
  assert.ok(doc.onsets.every(o => typeof o.t === 'number' && typeof o.strength === 'number'));
  const dips = sh('python3', [ONSETS, wav, '--dips']);
  const dd = JSON.parse(dips.stdout);
  assert.ok(Array.isArray(dd.dips));
  assert.ok(dd.dips.every(d => typeof d.t === 'number' && typeof d.depth_lu === 'number'));
  const human = sh('python3', [ONSETS, wav, '--top', '8']);
  assert.match(human.stdout, /^onsets: [0-9. ]+ +\(/); // review-video's parser still works
});

/* ---- CLI + artifacts ---- */
test('board import writes cues.json intent; grid derived from IR audio.sync', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  const r = board(d, '--check', '--json');
  assertEnvelope(r.stdout, 'board --check --json');
  const doc = cuesDoc(d);
  assert.equal(doc.version, '1.0');
  assert.equal(doc.generated_from, 'board.xlsx#sound');
  assert.deepEqual(doc.grid, { kind: 'beat', bpm: 120, fps: 30, tolerance_frames: 2 });
  assert.equal(doc.cues.length, 4);
  assert.deepEqual(doc.cues.map(c => c.anchor.type), ['absolute', 'beat', 'onset', 'word']);
  assert.equal(doc.enrichment, undefined); // enrichment is engine-written, never intent
  assert.deepEqual(soundIntent(path.join(d, 'board.xlsx')), doc.cues);
});

test('resolve: beat/onset/word/absolute anchors land on integer frames with input hashes', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  const r = cue(d, 'resolve');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assertEnvelope(r.stdout, 'cues resolve');
  const doc = cuesDoc(d);
  const byId = Object.fromEntries(doc.cues.map(c => [c.id, c]));
  assert.equal(byId.c1.resolved.frame, 0);                 // absolute passthrough
  assert.equal(byId.c2.resolved.frame % 15, 0);            // 120bpm @30fps => beat every 15 frames
  const strong = onsets(d).filter(o => Math.abs(o.t - 1) <= 0.25).sort((a, b) => b.strength - a.strength)[0];
  assert.equal(byId.c3.resolved.frame, Math.round(strong.t * 30)); // strongest onset in window
  assert.equal(byId.c4.resolved.frame, 90);                // 'light' @3.0s from words.json
  assert.ok(doc.cues.every(c => /^[0-9a-f]{64}$/.test(c.resolved.by_input_hash)));
  assert.equal(doc.enrichment.music.bed.onsets_ref, 'audio/bed.onsets.json');
});

test('resolve idempotency: second run writes nothing (mtime preserved)', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  assert.equal(cue(d, 'resolve').status, 0);
  const before = fs.statSync(pj(d)).mtimeMs;
  const second = cue(d, 'resolve');
  assert.equal(second.status, 0);
  assert.equal(fs.statSync(pj(d)).mtimeMs, before);
  assert.equal(hasCode(assertEnvelope(second.stdout, 'resolve 2'), 'cues.resolved', 'info'), true);
});

test('cues resolve --dry-run reports the plan and writes nothing', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  const before = fs.statSync(pj(d)).mtimeMs;
  const r = cue(d, 'resolve', '--dry-run');
  const env = assertEnvelope(r.stdout, 'dry-run');
  assert.equal(hasCode(env, 'cues.dry-run', 'info'), true);
  assert.equal(env.findings.find(f => f.code === 'cues.dry-run').evidence.would_resolve, 4);
  assert.equal(fs.statSync(pj(d)).mtimeMs, before);
  assert.equal(cuesDoc(d).cues.some(c => c.resolved), false);
});

test('negative: unresolvable onset anchor names the search window', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  editSound(d, rows => { rows.find(r => r.event === 'onset hit').near_t = 9; });
  assert.equal(board(d).status, 0);
  const r = cue(d, 'resolve');
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'onset miss');
  assert.equal(hasCode(env, 'cues.anchor-unresolved', 'error'), true);
  const f = env.findings.find(x => x.code === 'cues.anchor-unresolved');
  assert.match(f.message, /±0\.25s of 9/);
  assert.equal(cuesDoc(d).cues.some(c => c.resolved), false); // no partial write
});

test('negative: unresolvable word regex is an error, not a silent fallback', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  editSound(d, rows => { rows.find(r => r.event === 'word cue').regex = '^nomatch$'; });
  assert.equal(board(d).status, 0);
  const r = cue(d, 'resolve');
  assert.equal(r.status, 1);
  assert.match(assertEnvelope(r.stdout, 'word miss').findings.find(f => f.code === 'cues.anchor-unresolved').message,
    /word \^nomatch\$ not found/);
});

test('negative: grid mismatch (IR word vs cues beat) refuses resolve and check', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  const ip = path.join(d, 'timeline.json');
  const tl = JSON.parse(fs.readFileSync(ip, 'utf8'));
  tl.audio.sync = { grid: 'word', tolerance_frames: 2 };
  fs.writeFileSync(ip, JSON.stringify(tl, null, 2) + '\n');
  const c = cue(d, 'check');
  assert.equal(c.status, 1);
  assert.equal(hasCode(assertEnvelope(c.stdout, 'grid mismatch'), 'cues.grid-mismatch', 'error'), true);
  const r = cue(d, 'resolve');
  assert.equal(r.status, 1);
  assert.equal(hasCode(assertEnvelope(r.stdout, 'resolve mismatch'), 'cues.grid-mismatch', 'error'), true);
});

test('negative: asset outside assets/sfx/ without license+source is an error; URLs rejected', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  editSound(d, rows => { rows.find(r => r.event === 'beat hit').asset = 'audio/custom.wav'; });
  assert.equal(board(d).status, 0);
  const c = cue(d, 'check');
  assert.equal(c.status, 1);
  const env = assertEnvelope(c.stdout, 'asset license');
  assert.equal(hasCode(env, 'cues.asset-license', 'error'), true);
  assert.equal(hasCode(env, 'cues.schema', 'error'), true); // schema if/then agrees
  editSound(d, rows => { rows.find(r => r.event === 'beat hit').asset = 'https://example.com/x.ogg'; });
  assert.equal(board(d).status, 0);
  const u = assertEnvelope(cue(d, 'check').stdout, 'asset url');
  assert.equal(hasCode(u, 'cues.asset-license', 'error'), true);
  assert.match(u.findings.find(f => f.code === 'cues.asset-license').message, /is a URL/);
});

test('verify: clean master verifies sfx cues and marks word/absolute as manual', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  assert.equal(cue(d, 'resolve').status, 0);
  const r = cue(d, 'verify');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'cues verify');
  assert.equal(hasCode(env, 'cues.verified', 'info'), true);
  const results = env.results;
  assert.equal(results.length, 4);
  assert.deepEqual(results.filter(x => x.verify === 'manual').map(x => x.id), ['c1', 'c4']);
  assert.ok(results.filter(x => x.verify === 'acoustic').every(x => x.ok === true && x.off_frames === 0));
  const doc = cuesDoc(d);
  assert.equal(doc.enrichment.verify.results.length, 4);
  assert.match(doc.enrichment.verify.master_sha256, /^[0-9a-f]{64}$/);
  assert.equal(env.findings.find(f => f.code === 'cues.verified').evidence.master_sha256, doc.enrichment.verify.master_sha256);
  statusShowsCues(d);
});

function statusShowsCues(d) {
  const s = sh(process.execPath, [BIN, 'status', d]);
  assert.equal(s.status, 0, s.stderr);
  assert.match(s.stdout, /cues: 4 cues · 2 verified · 0 miss/);
}

test('verify: wrong delta_frames (+10f) yields cues.miss with the exact frame correction', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  assert.equal(cue(d, 'resolve').status, 0);
  editSound(d, rows => { rows.find(r => r.event === 'beat hit').delta_frames = 10; });
  assert.equal(board(d).status, 0); // intent changes via the human surface
  assert.equal(cue(d, 'resolve').status, 0);
  assert.equal(cuesDoc(d).cues[1].resolved.frame, 40);
  const r = cue(d, 'verify');
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'cues.miss');
  const miss = env.findings.find(f => f.code === 'cues.miss');
  assert.ok(miss, 'a deliberately misplaced cue must fire cues.miss');
  assert.equal(miss.evidence.id, 'c2');
  assert.match(miss.fix, /shift c2 delta_frames by [+-]\d+f/);
  assert.equal(miss.evidence.off_frames, env.results.find(x => x.id === 'c2').off_frames);
});

test('cues check: spreadsheet t-value drift is stale; reverting clears it', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  const copy = fs.readFileSync(path.join(d, 'board.xlsx'));
  editSound(d, rows => { rows.find(r => r.event === 'beat hit').t = 1.4; });
  const stale = cue(d, 'check');
  assert.equal(stale.status, 1);
  assert.equal(hasCode(assertEnvelope(stale.stdout, 'stale'), 'cues.stale', 'error'), true);
  assert.equal(cue(d, 'resolve').status, 1, 'a stale intent must not resolve');
  fs.writeFileSync(path.join(d, 'board.xlsx'), copy);
  const clean = cue(d, 'check');
  assert.equal(clean.status, 0);
  assert.equal(hasCode(assertEnvelope(clean.stdout, 'clean'), 'cues.stale'), false);
});

test('cues.verify-stale: enrichment bound to a different master counts as absent', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  assert.equal(cue(d, 'resolve').status, 0);
  assert.equal(cue(d, 'verify').status, 0);
  const p = pj(d), doc = JSON.parse(fs.readFileSync(p, 'utf8'));
  doc.enrichment.verify.master_sha256 = 'f'.repeat(64);
  fs.writeFileSync(p, JSON.stringify(doc, null, 2) + '\n');
  const c = cue(d, 'check');
  assert.equal(c.status, 0); // warn, not error
  assert.equal(hasCode(assertEnvelope(c.stdout, 'verify-stale check'), 'cues.verify-stale', 'warn'), true);
  const before = fs.statSync(p).mtimeMs;
  const v = cue(d, 'verify');
  assert.equal(v.status, 0);
  const env = assertEnvelope(v.stdout, 'verify-stale');
  assert.equal(hasCode(env, 'cues.verify-stale', 'warn'), true);
  assert.equal(env.results, null);
  assert.equal(fs.statSync(p).mtimeMs, before, 'no overwrite without --force');
  const forced = cue(d, 'verify', '--force');
  assert.equal(forced.status, 0, forced.stderr + forced.stdout);
  assert.ok(assertEnvelope(forced.stdout, 'forced').results.length === 4);
});

test('migrate: legacy board.json.audio_cues -> cues.json, strip once, second run is a no-op', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = tmp();
  const tl = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'timeline.json'), 'utf8'));
  tl.version = '0.3'; delete tl.audio.sync; delete tl.audio.cues_ref;
  fs.writeFileSync(path.join(d, 'timeline.json'), JSON.stringify(tl, null, 2) + '\n');
  const legacy = [
    { t: 0, kind: 'music', event: 'bed starts', spec: 'pad', sync_to: 'start' },
    { t: 3.04, kind: 'sfx', event: 'act turn', spec: 'wave', sync_to: 'cut' },
  ];
  fs.writeFileSync(path.join(d, 'board.json'), JSON.stringify({ generated_from: 'board.xlsx', sections: [], audio_cues: legacy }, null, 2) + '\n');
  const r = cue(d, 'migrate');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(hasCode(assertEnvelope(r.stdout, 'migrate'), 'cues.migrated', 'info'), true);
  const doc = cuesDoc(d);
  assert.deepEqual(doc.cues.map(c => ({ t: c.t, kind: c.kind, event: c.event, spec: c.spec, sync_to: c.sync_to })), legacy);
  assert.deepEqual(doc.cues.map(c => c.id), ['c1', 'c2']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'board.json'), 'utf8')).audio_cues, undefined);
  const second = cue(d, 'migrate');
  assert.equal(second.status, 0);
  assert.equal(hasCode(assertEnvelope(second.stdout, 'migrate 2'), 'cues.migrate-noop', 'info'), true);
  // a legacy cue sheet that cannot round-trip is refused with a diff, no writes
  const d2 = tmp();
  fs.writeFileSync(path.join(d2, 'timeline.json'), JSON.stringify(tl, null, 2) + '\n');
  fs.writeFileSync(path.join(d2, 'board.json'), JSON.stringify({ audio_cues: [{ t: 1, kind: 'sfx', extra: 'x' }] }) + '\n');
  const bad = cue(d2, 'migrate');
  assert.equal(bad.status, 1);
  assert.equal(hasCode(assertEnvelope(bad.stdout, 'migrate diff'), 'cues.migrate-diff', 'error'), true);
  assert.equal(fs.existsSync(pj(d2)), false);
});

/* ---- defect #5: per-ref onsets (cues may reference different audio files) ---- */
test('per-ref onsets: a cue referencing audio.alt resolves against alt onsets, not the bed', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  // a second bed with its own transients and its own clock
  const alt = path.join(d, 'audio', 'alt.wav');
  assert.equal(sh('python3', [SYNTH, '--out', alt, '--seed', '11', '--bpm', '90', '--bars', '2',
    '--style', 'pulse', '--sfx', '0.5:pop']).status, 0, 'alt bed synth failed');
  const on = sh('python3', [ONSETS, alt, '--json', '--top', '200', '--min-gap', '0.05']);
  assert.equal(on.status, 0, on.stderr);
  const altOnsets = JSON.parse(on.stdout).onsets;
  // pick the strongest alt onset that has NO bed onset within ±0.25s: under the
  // old single-ref bug this cue resolved against (or failed on) the BED's onsets
  const bedOnsets = onsets(d);
  const far = altOnsets.filter(o => !bedOnsets.some(b => Math.abs(b.t - o.t) <= 0.25))
    .sort((a, b) => b.strength - a.strength)[0];
  assert.ok(far, 'no alt onset far from bed onsets - fixture degenerate');
  editSound(d, rows => rows.push({
    t: far.t.toFixed(2), kind: 'sfx', event: 'alt onset hit', spec: 'second ref',
    sync_to: `alt onset ${far.t.toFixed(2)}`, anchor: 'onset', ref: 'audio.alt',
    near_t: far.t.toFixed(2), search_ms: 250, delta_frames: 0,
  }));
  assert.equal(board(d).status, 0);
  const r = cue(d, 'resolve');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const doc = cuesDoc(d);
  const altCue = doc.cues.find(c => c.event === 'alt onset hit');
  assert.ok(altCue?.resolved, 'alt-ref cue must resolve');
  assert.ok(Math.abs(altCue.resolved.t - far.t) <= 0.26,
    `alt cue should land on ITS ref's onset ${far.t}, got ${altCue.resolved.t}`);
  const bedCue = doc.cues.find(c => c.event === 'onset hit');
  assert.ok(bedCue?.resolved, 'bed cue still resolves');
});

/* ---- defect #10a: a word anchor with neither index nor regex ---- */
test('negative: a word anchor with no index and no regex is cues.bad-anchor, never a silent first-word match', t => {
  if (!can) return t.skip('ffmpeg/ffprobe and python3+numpy needed');
  const d = fresh();
  editSound(d, rows => { const r = rows.find(r => r.event === 'word cue'); r.regex = ''; });
  assert.equal(board(d).status, 0);
  const r = cue(d, 'resolve');
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'bad anchor');
  assert.equal(hasCode(env, 'cues.bad-anchor', 'error'), true);
  assert.equal(cuesDoc(d).cues.some(c => c.resolved), false); // no partial write
});
