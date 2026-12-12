// S9 assembly v3: plan v3 shape/relative paths/whitelist, report ⊨ plan green
// and every red path, word-anchored trims + staleness, final-gate integration,
// and the read-only v2 shim. No MCP calls are made anywhere in this suite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import * as XLSXns from 'xlsx';
import { assertEnvelope, hasCode, ROOT_DIR } from './helpers.mjs';
import * as G from '../gates-lib.mjs';
const ensureLayout = d => { for (const sub of ['plan', 'plan/json', 'plan/style', 'plan/packets', 'finish', 'finish/json', 'bin', 'scenes']) fs.mkdirSync(path.join(d, sub), { recursive: true }); return d; };

const XLSX = XLSXns.default ?? XLSXns;
const BIN = path.join(ROOT_DIR, 'bin', 'astalene.mjs');
const FIXTURE = path.join(ROOT_DIR, 'examples', 'fixture-cues');
const ajv = new Ajv2020({ allErrors: true, strict: false });
const planValidate = ajv.compile(JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'schemas', 'assemble-plan.schema.json'), 'utf8')));
const reportValidate = ajv.compile(JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'schemas', 'assemble-report.schema.json'), 'utf8')));
const tmp = () => ensureLayout(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-assemble-')));
const fresh = () => { const d = tmp(); fs.cpSync(FIXTURE, d, { recursive: true }); return d; };
const run = (args, opts = {}) => spawnSync(process.execPath, [BIN, ...args],
  { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...opts });
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const put = (p, doc) => fs.writeFileSync(p, JSON.stringify(doc, null, 2) + '\n');
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// a project with intermediate files so the plan can pin real hashes
function projectWithFiles() {
  const d = fresh();
  for (const id of ['s1', 's2']) {
    fs.mkdirSync(path.join(d, 'scenes', id), { recursive: true });
    fs.writeFileSync(path.join(d, 'scenes', id, 'render.mp4'), `intermediate ${id}\n`);
  }
  fs.writeFileSync(path.join(d, 'finish', 'video.mp4'), 'master placeholder\n');
  fs.writeFileSync(path.join(d, 'finish', 'fixture-cues.fcproj'), 'x'.repeat(2400)); // saveAs floor >= 2000
  assert.equal(run(['board', d]).status, 0, 'board import failed');
  return d;
}
function makePlan(d) {
  const r = run(['assemble', d, 'plan', '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assertEnvelope(r.stdout, 'assemble plan');
  return read(path.join(d, 'finish/json', 'assemble-plan.json'));
}
function greenReport(plan) {
  const seen = [];
  const steps = plan.steps.map(s => {
    let observed;
    switch (s.verify.kind) {
      case 'import_count': observed = plan.steps[0].verify.expect; break;
      case 'sequence_inspect': observed = { ...s.verify.expect, source: 'filmcraft.sequence_inspect' }; break;
      case 'file_exists_nonempty': observed = { path: s.params.path, bytes: 4321, source: 'fs.stat' }; break;
      case 'frames_rendered': observed = { count: s.verify.expect.count, renderer: 'filmcraft.render_preview' }; break;
      default: observed = { codec: 'h264', pix_fmt: 'yuv420p', faststart: true };
    }
    seen.push(observed);
    return { seq: s.seq, ok: true, tool: s.tool, id: s.id,
      verify: { kind: s.verify.kind, observed, ok: true }, at: '2026-12-09T00:00:00Z' };
  });
  return { plan_version: 3, plan_ir_hash: plan.ir_hash, steps,
    previews: plan.review_matrix.frames.map(t => ({ t, ok: true, path: `out/previews/${t}.png` })),
    artifacts: [...plan.intermediates, ...(plan.audio ? [plan.audio] : []), ...(plan.captions ?? [])]
      .filter(a => a.sha256).map(a => ({ path: a.path, sha256: a.sha256 })),
    verdict: 'green' };
}
const writeReport = (d, report) => { fs.mkdirSync(path.join(d, 'finish'), { recursive: true }); put(path.join(d, 'finish/json', 'assemble-report.json'), report); };
const check = (d, flags = ['--json']) => run(['assemble', d, 'check', ...flags]);

test('plan v3: relative paths, verify blocks, whitelist, ir_hash, schemas', () => {
  const d = projectWithFiles();
  const plan = makePlan(d);
  assert.equal(planValidate(plan), true, JSON.stringify(planValidate.errors));
  assert.equal(plan.version, 3);
  assert.equal(plan.tool, 'filmcraft-assemble');
  assert.match(plan.ir_hash, /^[0-9a-f]{64}$/);
  assert.equal(plan.ir_hash, hash(path.join(d, 'plan/json/timeline.json')));
  const paths = [];
  const walk = v => {
    if (typeof v === 'string' && v.includes('/')) paths.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(plan.intermediates); walk(plan.steps.map(s => s.params)); walk(plan.audio ?? {}); walk(plan.captions ?? []);
  assert.ok(paths.length > 0);
  for (const p of paths) assert.doesNotMatch(p, /^\/|:\/\//, `absolute path leaked: ${p}`);
  const tools = new Set(['media_import', 'command_run', 'render_preview']);
  const cmds = new Set(['file.newSequence', 'file.saveAs', 'clip.setBoundaries', 'sequence.applyVideoTransition', 'captions.import']);
  const kinds = new Set(['import_count', 'sequence_inspect', 'file_exists_nonempty', 'frames_rendered', 'media_probe']);
  for (const s of plan.steps) {
    assert.ok(tools.has(s.tool));
    if (s.id) assert.ok(cmds.has(s.id));
    assert.ok(s.verify && kinds.has(s.verify.kind));
    assert.ok(s.verify.expect !== undefined);
  }
  const seq = plan.steps.find(s => s.verify.kind === 'sequence_inspect');
  assert.deepEqual(seq.verify.expect.clip_order, ['s1', 's2']);
  assert.equal(seq.verify.expect.duration_s, 4); // board promise: last out - first in
  assert.deepEqual(plan.review_matrix.boundaries, [2]);
  assert.deepEqual(plan.review_matrix.frames, [1.967, 2]);
});

test('plan --dry-run writes nothing (plan generation is pure until executed)', () => {
  const d = projectWithFiles();
  assert.equal(run(['assemble', d, 'plan', '--dry-run', '--json']).status, 0);
  assert.equal(fs.existsSync(path.join(d, 'finish/json', 'assemble-plan.json')), false);
});

test('edit resolve: word anchors exact, grammar errors, staleness, idempotency', () => {
  const d = fresh();
  const r = run(['edit', d, 'resolve', '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assertEnvelope(r.stdout, 'edit resolve');
  const doc = read(path.join(d, 'edit-resolved.json'));
  assert.equal(doc.version, '1.0');
  assert.match(doc.transcripts.s2.sha256, /^[0-9a-f]{64}$/);
  assert.equal(doc.rows[0].resolved.in_frame, 38); // light 1.2s -> 36 + 2f
  assert.equal(doc.rows[0].resolved.out_frame, 59); // everything 2.1s -> 63 - 4f
  assert.equal(doc.rows[1].resolved.in_frame, 63);
  assert.equal(doc.rows[1].resolved.out_frame, 75); // 2.5s
  const mtime = fs.statSync(path.join(d, 'edit-resolved.json')).mtimeMs;
  assert.equal(run(['edit', d, 'resolve', '--json']).status, 0);
  assert.equal(fs.statSync(path.join(d, 'edit-resolved.json')).mtimeMs, mtime, 'idempotent by content hash');

  const words = path.join(d, 'audio', 's2.words.json');
  const w = read(words); w.words[1].text = 'torch'; put(words, w);
  const stale = assertEnvelope(run(['edit', d, 'check', '--json']).stdout, 'transcript stale');
  assert.equal(hasCode(stale, 'edit.transcript-stale', 'error'), true);

  const bad = fresh();
  const p = path.join(bad, 'plan/board.xlsx');
  const wb = XLSX.readFile(p);
  const rows = XLSX.utils.sheet_to_json(wb.Sheets.edit, { defval: '' });
  rows[0].in = "word:'nope'";
  wb.Sheets.edit = XLSX.utils.json_to_sheet(rows);
  XLSX.writeFile(wb, p);
  const miss = run(['edit', bad, 'resolve', '--json']);
  assert.equal(miss.status, 1);
  assert.equal(hasCode(assertEnvelope(miss.stdout, 'word miss'), 'edit.word-not-found', 'error'), true);
  rows[0].in = 'word:light';
  wb.Sheets.edit = XLSX.utils.json_to_sheet(rows); XLSX.writeFile(wb, p);
  assert.equal(hasCode(assertEnvelope(run(['edit', bad, 'resolve', '--json']).stdout, 'grammar'), 'edit.bad-grammar', 'error'), true);
});

test('assemble check GREEN on a hand-built report (schema-valid, observed != expect)', () => {
  const d = projectWithFiles();
  const plan = makePlan(d);
  const report = greenReport(plan);
  assert.equal(reportValidate(report), true, JSON.stringify(reportValidate.errors));
  writeReport(d, report);
  const r = check(d);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'green check');
  assert.equal(env.verdict, 'green');
  assert.equal(env.findings.filter(f => f.severity === 'error').length, 0);
  assert.equal(hasCode(env, 'assemble.verified', 'info'), true);
  assert.equal(hasCode(env, 'assemble.suspicious-copy'), false);
});

test('assemble check RED paths: missing step, duration, hash, copy, whitelist, IR drift', () => {
  const d = projectWithFiles();
  const plan = makePlan(d);
  const report = greenReport(plan);
  writeReport(d, report);
  assert.equal(check(d).status, 0);

  // 1. missing step
  const r1 = structuredClone(report); r1.steps.shift(); writeReport(d, r1);
  let env = assertEnvelope(check(d).stdout, 'missing step');
  assert.equal(hasCode(env, 'assemble.step-missing', 'error'), true);
  assert.match(env.findings.find(f => f.code === 'assemble.step-missing').message, /step 1/);

  // 2. observed duration off by 0.2s
  const r2 = structuredClone(report);
  for (const s of r2.steps) if (s.verify.kind === 'sequence_inspect') s.verify.observed.duration_s += 0.2;
  writeReport(d, r2);
  env = assertEnvelope(check(d).stdout, 'duration');
  assert.equal(hasCode(env, 'assemble.verify-fail', 'error'), true);

  // 3. tampered artifact hash
  const r3 = structuredClone(report); r3.artifacts[0].sha256 = 'f'.repeat(64); writeReport(d, r3);
  env = assertEnvelope(check(d).stdout, 'hash');
  assert.equal(hasCode(env, 'assemble.hash-mismatch', 'error'), true);

  // 4. suspicious copy: observed verbatim equals expect
  const r4 = structuredClone(report);
  for (const s of r4.steps) if (s.verify.kind === 'sequence_inspect') s.verify.observed = structuredClone(plan.steps.find(x => x.seq === s.seq).verify.expect);
  writeReport(d, r4);
  env = assertEnvelope(check(d).stdout, 'copy');
  assert.equal(hasCode(env, 'assemble.suspicious-copy', 'warn'), true);

  // 5. non-whitelisted step in the report
  const r5 = structuredClone(report);
  r5.steps.push({ seq: 99, ok: true, tool: 'shell_exec', verify: { kind: 'import_count', observed: 1, ok: true } });
  writeReport(d, r5);
  env = assertEnvelope(check(d).stdout, 'whitelist');
  assert.equal(hasCode(env, 'assemble.step-not-whitelisted', 'error'), true);

  // 6. IR changed after planning
  writeReport(d, report);
  const ir = path.join(d, 'plan/json/timeline.json');
  const tl = read(ir); tl.project = 'drifted'; put(ir, tl);
  env = assertEnvelope(check(d).stdout, 'ir drift');
  assert.equal(hasCode(env, 'assemble.ir-hash', 'error'), true);
});

test('final gate: request final promotes assembly evidence into the packet checklist', () => {
  const d = projectWithFiles();
  const plan = makePlan(d);
  // synthetic approved chain (UNPINNED fixture pins, migrated origins)
  for (const s of G.STAGES.slice(0, 4)) G.appendEvent(d, {
    event: 'approve', stage: s, at: '', by: 'unknown', origin: 'migrated', packet: null,
    packet_hash: null, pins: [{ role: 'artifact', path: 'finish/video.mp4', hash: 'fixture' }], note: 'assemble test',
  });

  // red/missing report: derived ERROR checklist item, never a silent clean packet
  const red = run(['gates', d, 'request', 'final']);
  assert.equal(red.status, 0, red.stderr + red.stdout);
  let packet = read(path.join(d, 'plan/packets', 'final-001', 'packet.json'));
  assert.ok(packet.checklist.some(c => c.kind === 'derived' && /assemble\.report-missing/.test(c.item)), JSON.stringify(packet.checklist));

  // green report: derived clean verdict
  writeReport(d, greenReport(plan));
  const green = run(['gates', d, 'request', 'final']);
  assert.equal(green.status, 0, green.stderr + green.stdout);
  packet = read(path.join(d, 'plan/packets', 'final-002', 'packet.json'));
  assert.ok(packet.checklist.some(c => /assemble check: green/.test(c.item)), JSON.stringify(packet.checklist));
});

test('dispatcher usage errors are honest for assemble and edit', () => {
  assert.equal(run(['assemble']).status, 2);
  assert.equal(run(['edit']).status, 2);
  const r = run(['assemble', FIXTURE, 'bogus']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /plan\|check/);
});

test('plan v3 emits captions.import when a sidecar exists (S11), seqs stay ordered', () => {
  const d = projectWithFiles();
  fs.writeFileSync(path.join(d, 'finish', 'captions.srt'), '1\n00:00:00,000 --> 00:00:02,000\nhello\n');
  const plan = makePlan(d);
  assert.ok((plan.captions ?? []).length === 1, 'plan should pin the caption sidecar');
  const cap = plan.steps.find(s => s.id === 'captions.import');
  assert.ok(cap, 'captions.import step missing from plan');
  assert.equal(cap.tool, 'command_run');
  assert.equal(cap.params.path, 'finish/captions.srt');
  assert.equal(cap.verify.kind, 'file_exists_nonempty');
  const seqs = plan.steps.map(s => s.seq);
  assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b), 'step seqs stay ordered');
  const save = plan.steps.find(s => s.id === 'file.saveAs');
  assert.equal(save.seq, cap.seq + 1, 'captions land before saveAs');
  // report ⊨ plan stays green with the extra step
  writeReport(d, greenReport(plan));
  assert.equal(check(d).status, 0, check(d).stderr + check(d).stdout);
});
