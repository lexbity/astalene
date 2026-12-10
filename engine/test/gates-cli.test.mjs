// CLI tests for engine/gates.mjs: the request -> approve -> require lifecycle over a
// real temp project, including provenance refusals (non-tty without --attest),
// structured concept picks, board freshness, packet integrity, and pin drift.
// Runs the CLI via spawnSync with piped stdio => stdin is NOT a tty, which is exactly
// the agent situation: every approve here must use --attest (or must be refused).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSXns from 'xlsx';
import * as G from '../gates-lib.mjs';

const XLSX = XLSXns.default ?? XLSXns;
const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(ENGINE, '..', '..');
const GATES = path.join(ENGINE, '..', 'gates.mjs');
const BIN = path.join(ROOT, 'bin', 'astalene.mjs');
const IMPORT = path.join(ENGINE, '..', 'board-import.mjs');
const run = (dir, ...args) => spawnSync(process.execPath, [GATES, dir, ...args], { encoding: 'utf8' });
// verdicts are non-tty in tests: --attest is the honest agent path
const verdict = (dir, s, packet, decision, extra = []) =>
  run(dir, 'verdict', s, '--packet', packet, decision === 'ship' ? '--ship' : '--rework',
    '--attest', 'fresh critic judged the packet', ...extra);

// a minimal but *real* v0.3 project: filled brief, two concepts, matched board pair
function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-gates-cli-'));
  const tl = {
    version: '0.3', project: 't', backend: 'seek',
    format: { width: 1920, height: 1080, fps: 30, duration: 16, aspect: '16:9' },
    color: { working: 'srgb', output: 'bt709', loudness: { target: -14, tp: -1.5, lra: 11 } },
    source: { page: 'index.html', contract: 'seek' },
    audio: {}, outputs: [{ kind: 'mp4', path: 'out/video.mp4' }],
  };
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(tl, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'brief.md'), `# Brief: t
- **Subject**: the harness
- **Audience**: devs
- **Goal**: show the gates
- **Duration**: 16 s · 1920x1080 @ 30 fps · 16:9
- **CTA**: try it
- **Proof points**: determinism, gates
`);
  fs.writeFileSync(path.join(dir, 'concepts.md'), `# Concepts
## A — Terminal
term mechanism
## B — Blueprint
blueprint mechanism
`);
  fs.writeFileSync(path.join(dir, 'index.html'), '<html>t</html>\n');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['id', 'in', 'out', 'text', 'intent'],
    ['s1', 0, 3, 'hook line', 'cold open'],
    ['s2', 3, 6, 'second beat', 'hold'],
  ]), 'board');
  XLSX.writeFile(wb, path.join(dir, 'board.xlsx'));
  spawnSync(process.execPath, [IMPORT, path.join(dir, 'board.xlsx'), dir], { encoding: 'utf8' });
  return dir;
}

test('legacy status points at migrate; migrate writes the event log + v0.3 IR', () => {
  const dir = makeProject();
  // dress it as a v1 project
  const tlPath = path.join(dir, 'timeline.json');
  const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
  tl.gates = [{ stage: 'brief', status: 'approved', artifact: 'brief.md', hash: 'fixture' }];
  fs.writeFileSync(tlPath, JSON.stringify(tl, null, 2) + '\n');

  const s1 = run(dir, 'status');
  assert.equal(s1.status, 0);
  assert.match(s1.stdout, /LEGACY/);
  assert.match(s1.stdout, /migrate/);

  const m = run(dir, 'migrate');
  assert.equal(m.status, 0, m.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'gates.log.jsonl')));
  const tl2 = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
  assert.equal(tl2.gates, undefined);
  assert.equal(tl2.version, '0.3');
  assert.equal(tl2.source.contract, 'seek');

  const m2 = run(dir, 'migrate');
  assert.notEqual(m2.status, 0); // already migrated

  const s2 = run(dir, 'status');
  assert.equal(s2.status, 0);
  assert.match(s2.stdout, /gates\.log\.jsonl/);
  assert.match(s2.stdout, /✓ brief/);
});

test('fresh project: request brief stages a packet with checklist + pins', () => {
  const dir = makeProject();
  const r = run(dir, 'request', 'brief');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /staged brief-001/);
  assert.match(r.stdout, /Forward to the human/);
  assert.match(r.stdout, /Approve in YOUR terminal/);
  const pj = JSON.parse(fs.readFileSync(path.join(dir, 'packets', 'brief-001', 'packet.json'), 'utf8'));
  assert.equal(pj.stage, 'brief');
  assert.ok(pj.pins.some(p => p.path === 'brief.md' && /^[0-9a-f]{64}$/.test(p.hash)));
  assert.ok(pj.checklist.length > 0);
  const log = fs.readFileSync(path.join(dir, 'gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(log[0].event, 'request');
});

test('provenance: non-tty approve is refused without --attest, recorded honestly with it', () => {
  const dir = makeProject();
  assert.equal(run(dir, 'request', 'brief').status, 0);
  const r1 = run(dir, 'approve', 'brief');
  assert.notEqual(r1.status, 0);
  assert.match(r1.stderr, /non-interactive act refused/);
  assert.match(r1.stderr, /--attest/);
  // the request event exists, but the refusal recorded no approval
  const logAfterRefusal = fs.readFileSync(path.join(dir, 'gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(logAfterRefusal.map(e => e.event), ['request']);

  const r2 = run(dir, 'approve', 'brief', '--attest', 'human said yes in chat');
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, /agent-attested/);
  const log = fs.readFileSync(path.join(dir, 'gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(log.at(-1).origin, 'agent-attested');
  assert.equal(log.at(-1).note, 'human said yes in chat');
});

test('concept gate: structured pick is required and validated against concepts.md', () => {
  const dir = makeProject();
  run(dir, 'request', 'brief');
  run(dir, 'approve', 'brief', '--attest', 'yes');
  assert.equal(run(dir, 'request', 'concept').status, 0);

  const r1 = run(dir, 'approve', 'concept', '--attest', 'picked A');
  assert.notEqual(r1.status, 0);
  assert.match(r1.stderr, /structured pick/);

  const r2 = run(dir, 'approve', 'concept', '--attest', 'picked A', '--pick', 'z-bogus');
  assert.notEqual(r2.status, 0);
  assert.match(r2.stderr, /not one of/);

  const r3 = run(dir, 'approve', 'concept', '--attest', 'picked A', '--pick', 'a-terminal');
  assert.equal(r3.status, 0, r3.stderr);
  const log = fs.readFileSync(path.join(dir, 'gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(log.at(-1).pick, 'a-terminal');
  const rq = run(dir, 'require', 'concept');
  assert.equal(rq.status, 0, rq.stderr);
  assert.match(rq.stdout, /pick=a-terminal/);
});

test('ordering: cannot request or approve past an unapproved upstream gate', () => {
  const dir = makeProject();
  const r = run(dir, 'request', 'look');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /upstream gates not approved/);
  const a = run(dir, 'approve', 'look', '--attest', 'yes');
  assert.notEqual(a.status, 0);
  assert.match(a.stderr, /upstream gates pending/);
});

test('board gate: request re-verifies freshness (stale board.json refuses staging)', () => {
  const dir = makeProject();
  run(dir, 'request', 'brief'); run(dir, 'approve', 'brief', '--attest', 'human said yes');
  assert.equal(run(dir, 'request', 'concept').status, 0);
  assert.equal(run(dir, 'approve', 'concept', '--attest', 'human picked B', '--pick', 'b-blueprint').status, 0);
  // drift the generated plan away from the spreadsheet
  const bj = JSON.parse(fs.readFileSync(path.join(dir, 'board.json'), 'utf8'));
  bj.sections[0].text = 'hand-edited plan';
  fs.writeFileSync(path.join(dir, 'board.json'), JSON.stringify(bj, null, 2) + '\n');
  const r = run(dir, 'request', 'board');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /STALE|check failed/);
  // restore by re-importing, then the gate stages fine
  spawnSync(process.execPath, [IMPORT, path.join(dir, 'board.xlsx'), dir], { encoding: 'utf8' });
  assert.equal(run(dir, 'request', 'board').status, 0);
  const a = run(dir, 'approve', 'board', '--attest', 'board approved as-is');
  assert.equal(a.status, 0, a.stderr);
  const q = run(dir, 'require', 'board');
  assert.equal(q.status, 0, q.stderr);
});

test('look gate: pins the draft AND the composition; drift re-gates', () => {
  const dir = makeProject();
  for (const [s, extra] of [['brief', []], ['concept', ['--pick', 'a-terminal']], ['board', []]]) {
    assert.equal(run(dir, 'request', s).status, 0, s);
    assert.equal(run(dir, 'approve', s, '--attest', 'human said yes', ...extra).status, 0, s);
  }
  fs.writeFileSync(path.join(dir, 'out', 'draft.mp4'), 'not a real mp4 - QC findings fail soft');
  writeTestEvidence(dir, 'look'); // S4: fresh critic evidence required before request
  const r = run(dir, 'request', 'look');
  assert.equal(r.status, 0, r.stderr); // qc-motion/contact-sheet failures become findings, not blockers
  const pj = JSON.parse(fs.readFileSync(path.join(dir, 'packets', 'look-001', 'packet.json'), 'utf8'));
  const roles = pj.pins.map(p => p.role);
  assert.ok(roles.includes('composition')); // the binding fix: page is pinned with the pixels
  assert.equal(verdict(dir, 'look', 'look-001', 'ship').status, 0); // S2: post-upgrade packet needs a verdict
  const a = run(dir, 'approve', 'look', '--attest', 'draft looks right');
  assert.equal(a.status, 0, a.stderr);
  assert.equal(run(dir, 'require', 'look').status, 0);

  fs.writeFileSync(path.join(dir, 'index.html'), '<html>changed after approval</html>\n');
  const q = run(dir, 'require', 'look');
  assert.notEqual(q.status, 0);
  assert.match(q.stderr, /pins drifted/);
  assert.match(q.stderr, /composition/);

  // re-request stages a re-gate (numbered packet), approve restores the chain
  writeTestEvidence(dir, 'look'); // index.html changed: evidence must be re-collected
  assert.equal(run(dir, 'request', 'look').status, 0);
  assert.ok(fs.existsSync(path.join(dir, 'packets', 'look-002', 'packet.json')));
  assert.equal(verdict(dir, 'look', 'look-002', 'ship').status, 0);
  assert.equal(run(dir, 'approve', 'look', '--packet', 'look-002', '--attest', 'v2 ok').status, 0);
  assert.equal(run(dir, 'require', 'look').status, 0);
});

test('unchanged approved stage refuses re-request; changed stage re-gates', () => {
  const dir = makeProject();
  assert.equal(run(dir, 'request', 'brief').status, 0);
  assert.equal(run(dir, 'approve', 'brief', '--attest', 'human said yes').status, 0);
  const r = run(dir, 'request', 'brief');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /nothing to review/);
  fs.writeFileSync(path.join(dir, 'brief.md'), '# Brief: t\n- **Subject**: revised\n- **Goal**: same\n- **CTA**: same\n- **Duration**: 16 s · 1920x1080 @ 30 fps · 16:9\n');
  assert.equal(run(dir, 'request', 'brief').status, 0); // now there is something new
});

test('packet integrity: tampering with staged artifacts or packet.json refuses approval', () => {
  const dir = makeProject();
  assert.equal(run(dir, 'request', 'brief').status, 0);
  fs.writeFileSync(path.join(dir, 'brief.md'), 'edited after staging\n');
  const r = run(dir, 'approve', 'brief', '--attest', 'human said yes');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /changed since staging/);

  const dir2 = makeProject();
  assert.equal(run(dir2, 'request', 'brief').status, 0);
  const pjPath = path.join(dir2, 'packets', 'brief-001', 'packet.json');
  const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
  pj.checklist.push({ item: 'smuggled', kind: 'derived' });
  fs.writeFileSync(pjPath, JSON.stringify(pj, null, 2) + '\n');
  const r2 = run(dir2, 'approve', 'brief', '--attest', 'human said yes');
  assert.notEqual(r2.status, 0);
  assert.match(r2.stderr, /modified after staging/);
});

test('reject requires a note; a rejected stage blocks require', () => {
  const dir = makeProject();
  run(dir, 'request', 'brief');
  const r1 = run(dir, 'reject', 'brief');
  assert.notEqual(r1.status, 0);
  assert.match(r1.stderr, /note is REQUIRED/);
  const r2 = run(dir, 'reject', 'brief', '--attest', 'nope', '--note', 'brief is thin');
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, /REJECTED/);
  const q = run(dir, 'require', 'brief');
  assert.notEqual(q.status, 0);
  assert.match(q.stderr, /rejected/);
  const s = run(dir, 'status');
  assert.match(s.stdout, /✗ brief/);
});

test('gen-pick: ComfyUI candidate picks enter the ledger with provenance', () => {
  const dir = makeProject();
  const r1 = run(dir, 'pick', '--batch', 'backdrops-1', '--picked', 'b_00003,b_00007');
  assert.notEqual(r1.status, 0); // non-tty needs attest
  const r2 = run(dir, 'pick', '--batch', 'backdrops-1', '--picked', 'b_00003,b_00007', '--attest', 'human picked from the sheet');
  assert.equal(r2.status, 0, r2.stderr);
  const s = run(dir, 'status');
  assert.match(s.stdout, /gen-pick backdrops-1/);
  assert.match(s.stdout, /b_00003, b_00007/);
});

/* ---- S2: verdict events, approve coupling, override, lock, durability ---- */

// a project ready for `request look`, with fresh critic evidence but no packet yet
function lookInputs() {
  const d = makeProject();
  assert.equal(run(d, 'request', 'brief').status, 0);
  assert.equal(run(d, 'approve', 'brief', '--attest', 'yes').status, 0);
  assert.equal(run(d, 'request', 'concept').status, 0);
  assert.equal(run(d, 'approve', 'concept', '--attest', 'picked A', '--pick', 'a-terminal').status, 0);
  assert.equal(run(d, 'request', 'board').status, 0);
  assert.equal(run(d, 'approve', 'board', '--attest', 'board ok').status, 0);
  fs.writeFileSync(path.join(d, 'out', 'draft.mp4'), 'synthetic draft');
  writeTestEvidence(d, 'look'); // S4: request look needs fresh critic evidence
  return d;
}
function lookReady() {
  const d = lookInputs();
  assert.equal(run(d, 'request', 'look').status, 0);
  return d;
}
// test-side evidence fixture: critic's REAL input computation, clean findings
function writeTestEvidence(d, stage = 'look') {
  const inputs = G.evidenceInputs(d, stage);
  fs.mkdirSync(path.join(d, 'out'), { recursive: true });
  fs.writeFileSync(path.join(d, 'out', `critic-evidence.${stage}.json`), JSON.stringify({
    tool: 'critic', project: 't', findings: [], inputs, collectors: {},
  }, null, 2) + '\n');
}
const ledger = d => fs.readFileSync(path.join(d, 'gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const packet = (d, name) => JSON.parse(fs.readFileSync(path.join(d, 'packets', name, 'packet.json'), 'utf8'));

test('verdict lifecycle: rework -> approve refused -> ship -> approve ok -> duplicate refused -> fix/new packet supersedes', () => {
  const d = lookReady();
  assert.equal(packet(d, 'look-001').verdict_required, true); // bound at request time
  const findingsFile = path.join(d, 'critic-findings.json');
  fs.writeFileSync(findingsFile, JSON.stringify([
    { code: 'critic.frozen-run', severity: 'warn', message: '3s frozen middle scene', fix: 'add motion' },
  ]));
  const r1 = verdict(d, 'look', 'look-001', 'rework', ['--findings', findingsFile]);
  assert.equal(r1.status, 0, r1.stderr);
  const v = ledger(d).find(e => e.event === 'verdict');
  assert.equal(v.decision, 'rework');
  assert.equal(v.packet, 'look-001');
  assert.equal(v.packet_hash, G.sha256File(path.join(d, 'packets', 'look-001', 'packet.json')));
  assert.match(v.by, /^critic:/);
  assert.equal(v.origin, 'agent-attested');
  assert.equal(v.findings[0].code, 'critic.frozen-run');

  const refused = run(d, 'approve', 'look', '--attest', 'looks fine');
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /verdict:rework/);
  assert.match(refused.stderr, /critic\.frozen-run/); // derived findings listed
  assert.match(refused.stderr, /checklist/);
  assert.equal(ledger(d).filter(e => e.event === 'approve' && e.stage === 'look').length, 0);

  assert.equal(verdict(d, 'look', 'look-001', 'ship').status, 0);
  assert.equal(run(d, 'approve', 'look', '--attest', 'ship it').status, 0);
  assert.equal(run(d, 'require', 'look').status, 0);

  const dup = verdict(d, 'look', 'look-001', 'ship');
  assert.notEqual(dup.status, 0);
  assert.match(dup.stderr, /verdict\.duplicate/);
  assert.equal(ledger(d).filter(e => e.event === 'verdict').length, 2);

  // ship after rework already proved a different decision supersedes (approve succeeded)
  const st = G.derive(ledger(d));
  assert.equal(st.look.lastVerdict.decision, 'ship');
  assert.equal(st.look.state, 'approve'); // verdicts never color gate state
  assert.equal(G.latestVerdict(ledger(d), 'look-001').decision, 'ship');
  assert.equal(G.verdictExists(ledger(d), 'look-001', 'rework'), true);
  // going back to rework on the SAME packet is an exact-pair duplicate, refused
  const back = verdict(d, 'look', 'look-001', 'rework');
  assert.match(back.stderr, /verdict\.duplicate/);

  // Q3's real loop: fix -> new packet -> new verdict; a different decision supersedes there
  fs.writeFileSync(path.join(d, 'index.html'), '<html>fixed after critic</html>\n');
  writeTestEvidence(d, 'look'); // S4: changed page => re-collect evidence
  assert.equal(run(d, 'request', 'look').status, 0);
  assert.ok(fs.existsSync(path.join(d, 'packets', 'look-002', 'packet.json')));
  assert.equal(verdict(d, 'look', 'look-002', 'ship').status, 0);
  assert.equal(verdict(d, 'look', 'look-002', 'rework').status, 0);
  assert.equal(G.latestVerdict(ledger(d), 'look-002').decision, 'rework');
  const again = run(d, 'approve', 'look', '--packet', 'look-002', '--attest', 'again');
  assert.equal(again.status, 2);
  assert.match(again.stderr, /verdict:rework/);
  const s = run(d, 'status');
  assert.match(s.stdout, /verdict:rework/);
});

test('verdict: findings envelope form, evidence_hash binding and bad-findings refusal', () => {
  const d = lookReady();
  const envFile = path.join(d, 'critic-evidence-envelope.json');
  fs.writeFileSync(envFile, JSON.stringify({ tool: 'critic', findings: [{ code: 'critic.pop', severity: 'error', message: 'pop at cut', fix: 'check immediateRender' }] }));
  fs.writeFileSync(path.join(d, 'packets', 'look-001', 'evidence.json'), '{"collectors":[]}');
  const r = verdict(d, 'look', 'look-001', 'rework', ['--findings', envFile]);
  assert.equal(r.status, 0, r.stderr);
  const v = ledger(d).find(e => e.event === 'verdict');
  assert.equal(v.findings[0].code, 'critic.pop');
  assert.equal(v.evidence_hash, G.sha256File(path.join(d, 'packets', 'look-001', 'evidence.json')));
  const bad = path.join(d, 'bad-findings.json');
  fs.writeFileSync(bad, JSON.stringify([{ code: 'BAD', severity: 'error', message: 'm' }]));
  const r2 = verdict(d, 'look', 'look-001', 'ship', ['--findings', bad]);
  assert.notEqual(r2.status, 0);
  assert.match(r2.stderr, /--findings violate the findings schema/);
});

test('verdict provenance and validation: non-tty needs --attest; decision/packet/findings validated', () => {
  const d = lookReady();
  const noAttest = run(d, 'verdict', 'look', '--packet', 'look-001', '--ship');
  assert.notEqual(noAttest.status, 0);
  assert.match(noAttest.stderr, /non-interactive act refused/);
  assert.match(noAttest.stderr, /--attest/);
  assert.equal(ledger(d).some(e => e.event === 'verdict'), false);

  const both = run(d, 'verdict', 'look', '--packet', 'look-001', '--ship', '--rework', '--attest', 'x');
  assert.match(both.stderr, /exactly one of --ship or --rework/);
  const noPacket = verdict(d, 'look', 'look-999', 'ship');
  assert.match(noPacket.stderr, /packet look-999 not found/);
  const noFile = verdict(d, 'look', 'look-001', 'rework', ['--findings', path.join(d, 'nope.json')]);
  assert.match(noFile.stderr, /--findings file not found/);
  // a tampered packet cannot receive a verdict
  const pjPath = path.join(d, 'packets', 'look-001', 'packet.json');
  const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
  pj.checklist.push({ item: 'smuggled', kind: 'derived' });
  fs.writeFileSync(pjPath, JSON.stringify(pj, null, 2) + '\n');
  assert.match(verdict(d, 'look', 'look-001', 'ship').stderr, /hash mismatch/);
});

test('override path: rework verdict + --override-verdict --note records honestly and shows in status', () => {
  const d = lookReady();
  verdict(d, 'look', 'look-001', 'rework');
  const a = run(d, 'approve', 'look', '--override-verdict', '--note', 'human accepted in chat', '--attest', 'attested');
  assert.equal(a.status, 0, a.stderr);
  assert.match(a.stdout, /⚠ override/);
  const ev = ledger(d).find(e => e.event === 'approve' && e.verdict_override);
  assert.equal(ev.verdict_override.note, 'human accepted in chat');
  assert.equal(ev.origin, 'agent-attested'); // provenance stays honest
  const s = run(d, 'status');
  assert.match(s.stdout, /override/);
  assert.match(s.stdout, /verdict:rework/);

  // Q4: the NEXT stage's packet carries the override as a derived finding
  fs.writeFileSync(path.join(d, 'critic.md'), '- static middle\n- loudness\n- cta\n');
  fs.writeFileSync(path.join(d, 'out', 'video.mp4'), 'synthetic master');
  writeTestEvidence(d, 'final'); // S4: final packets also require critic evidence
  const rq = run(d, 'request', 'final');
  assert.equal(rq.status, 0, rq.stderr);
  assert.ok(packet(d, 'final-001').checklist.some(c => c.kind === 'derived' && /verdict override/.test(c.item)));

  // an override is never silent
  const d2 = lookReady();
  const silent = run(d2, 'approve', 'look', '--override-verdict', '--attest', 'x');
  assert.notEqual(silent.status, 0);
  assert.match(silent.stderr, /--override-verdict requires --note/);
});

test('pre-upgrade packets (no verdict_required field) keep the old rule', () => {
  const d = lookReady();
  const pjPath = path.join(d, 'packets', 'look-001', 'packet.json');
  const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
  delete pj.verdict_required;
  fs.writeFileSync(pjPath, JSON.stringify(pj, null, 2) + '\n');
  // the ledger request hash recorded the pre-edit packet; restore that record too
  const log = ledger(d);
  const line = log.find(e => e.event === 'request' && e.packet === 'look-001');
  line.packet_hash = G.sha256File(pjPath);
  fs.writeFileSync(path.join(d, 'gates.log.jsonl'), log.map(e => JSON.stringify(e)).join('\n') + '\n');
  const a = run(d, 'approve', 'look', '--attest', 'human said yes in chat');
  assert.equal(a.status, 0, a.stderr);
  assert.equal(ledger(d).some(e => e.event === 'verdict'), false);
});

test('lock.busy: a live holder blocks a mutation and names the pid; release unblocks', () => {
  const d = makeProject();
  const sleeper = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const lock = path.join(d, G.LOCK_DIR);
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: sleeper.pid, cmd: 'sleeper', at: new Date().toISOString() }));
  const r = run(d, 'request', 'brief', '--lock-timeout', '300');
  assert.notEqual(r.status, 0);
  assert.equal(r.status, 1, 'a string CliError code (lock.busy) must map to exit 1, never garbage');
  assert.match(r.stderr, /lock\.busy/);
  assert.match(r.stderr, new RegExp(String(sleeper.pid)));
  assert.equal(fs.existsSync(path.join(d, 'packets', 'brief-001')), false); // nothing staged
  sleeper.kill('SIGKILL');
  fs.rmSync(lock, { recursive: true, force: true });
  assert.equal(run(d, 'request', 'brief').status, 0);
});

test('stale steal: dead pid + old lock is stolen with a warning', () => {
  const d = makeProject();
  const lock = path.join(d, G.LOCK_DIR);
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: 2147483647, cmd: 'dead', at: '2020-01-01T00:00:00Z' }));
  const r = run(d, 'pick', '--batch', 'stale-b', '--picked', 'x', '--attest', 'human picked');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /stealing stale lock/);
  assert.equal(fs.existsSync(lock), false);
  assert.equal(ledger(d).filter(e => e.event === 'gen-pick').length, 1);
});

test('concurrency: two parallel gen-pick writes both survive; JSONL stays intact', async () => {
  const d = makeProject();
  const pick = batch => new Promise(resolve => {
    const c = spawn(process.execPath, [GATES, d, 'pick', '--batch', batch, '--picked', 'x', '--attest', 'human picked'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    c.stdout.on('data', s => { out += s; });
    c.stderr.on('data', s => { err += s; });
    c.on('close', code => resolve({ code, out, err }));
  });
  const [a, b] = await Promise.all([pick('race-a'), pick('race-b')]);
  assert.equal(a.code, 0, a.err);
  assert.equal(b.code, 0, b.err);
  const lines = fs.readFileSync(path.join(d, 'gates.log.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  assert.deepEqual(lines.map(l => JSON.parse(l).batch).sort(), ['race-a', 'race-b']);
  assert.equal(fs.existsSync(path.join(d, G.LOCK_DIR)), false);
});

test('pick.duplicate: identical (batch, picked) refuses the second event', () => {
  const d = makeProject();
  const args = ['pick', '--batch', 'b1', '--picked', 'x,y', '--attest', 'human picked'];
  assert.equal(run(d, ...args).status, 0);
  const r = run(d, ...args);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /pick\.duplicate/);
  assert.equal(ledger(d).length, 1);
  assert.equal(run(d, 'pick', '--batch', 'b2', '--picked', 'x,y', '--attest', 'human picked').status, 0);
});

test('NFR-4: a verdict survives kill -9 immediately after the CLI replies', () => {
  const d = makeProject();
  assert.equal(run(d, 'request', 'brief').status, 0);
  // The wrapper runs the real CLI to completion, then SIGKILLs its own process
  // before the parent can read a reply. Only a write->fsync->reply append is
  // readable afterwards; no graceful shutdown, no buffered stdout to flush.
  const wrapper = spawnSync(process.execPath, ['-e', `
    const { spawnSync } = require('node:child_process');
    const r = spawnSync(process.execPath, [${JSON.stringify(GATES)}, ${JSON.stringify(d)},
      'verdict', 'brief', '--packet', 'brief-001', '--ship', '--attest', 'fresh critic judged the packet'], { encoding: 'utf8' });
    if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(3); }
    process.kill(process.pid, 'SIGKILL');
  `], { encoding: 'utf8' });
  assert.equal(wrapper.signal, 'SIGKILL', wrapper.stderr);
  const events = ledger(d).filter(e => e.event === 'verdict');
  assert.equal(events.length, 1, 'the crashed session must leave exactly one verdict');
  assert.equal(events[0].packet, 'brief-001');
  assert.equal(events[0].decision, 'ship');
  assert.equal(events[0].packet_hash, G.sha256File(path.join(d, 'packets', 'brief-001', 'packet.json')));
});

test('NFR-2: 100 sequential gate CLI ops on a 200-event ledger stay under 30 s', () => {
  const d = makeProject();
  for (let i = 0; i < 200; i++)
    G.appendEvent(d, { event: 'gen-pick', at: '2026-01-01T00:00:00Z', by: 'human', origin: 'tty', batch: 'b' + i, picked: ['x'], note: '' });
  const t0 = Date.now();
  for (let i = 0; i < 100; i++) assert.equal(run(d, 'status').status, 0);
  const ms = Date.now() - t0;
  assert.ok(ms < 30000, `100 gate CLI ops took ${ms} ms`);
});

/* ---- S4: critic evidence is a required, hash-bound packet input ---- */

test('S4: critic -> request -> verdict -> approve binds evidence_hash end to end', () => {
  const d = lookInputs();
  const c = spawnSync(process.execPath, [BIN, 'critic', d, 'look', '--json'], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr + c.stdout);
  assert.equal(run(d, 'request', 'look').status, 0);
  const pj = packet(d, 'look-001');
  assert.ok(pj.evidence);
  assert.match(pj.evidence.sha256, /^[0-9a-f]{64}$/);
  assert.equal(pj.evidence.tool_versions.critic, '1.0');
  assert.ok(pj.contents.some(x => x.role === 'evidence'));
  assert.equal(verdict(d, 'look', 'look-001', 'ship').status, 0);
  const v = ledger(d).find(e => e.event === 'verdict');
  assert.equal(v.evidence_hash, pj.evidence.sha256);
  assert.equal(run(d, 'approve', 'look', '--attest', 'ship it').status, 0);
  assert.equal(run(d, 'require', 'look').status, 0);
});

test('S4: packet manifest binds evidence.sha256; tampering evidence.json refuses approve', () => {
  const d = lookReady();
  const pj = packet(d, 'look-001');
  assert.match(pj.evidence.sha256, /^[0-9a-f]{64}$/);
  const evPath = path.join(d, 'packets', 'look-001', 'evidence.json');
  assert.ok(fs.existsSync(evPath));
  assert.equal(verdict(d, 'look', 'look-001', 'ship').status, 0);
  fs.writeFileSync(evPath, '{}');
  const a = run(d, 'approve', 'look', '--attest', 'ok');
  assert.notEqual(a.status, 0);
  assert.match(a.stderr, /content drifted/);
});

test('S4: evidence checklist gains derived items from warn/error findings', () => {
  const d = lookInputs();
  const ep = path.join(d, 'out', 'critic-evidence.look.json');
  const env = JSON.parse(fs.readFileSync(ep, 'utf8'));
  env.findings = [
    { code: 'critic.frozen-run', severity: 'error', message: '3s static run', fix: 'add motion' },
    { code: 'critic.pop', severity: 'warn', message: 'pop at cut', fix: 'check immediateRender' },
    { code: 'critic.cue-offsets', severity: 'info', message: 'no cues', fix: 'run cues verify' },
  ];
  fs.writeFileSync(ep, JSON.stringify(env, null, 2) + '\n');
  assert.equal(run(d, 'request', 'look').status, 0);
  const cl = packet(d, 'look-001').checklist;
  assert.ok(cl.some(c => c.kind === 'derived' && c.ref === 'critic.frozen-run' && /add motion/.test(c.item)));
  assert.ok(cl.some(c => c.kind === 'derived' && c.ref === 'critic.pop' && /immediateRender/.test(c.item)));
  assert.equal(cl.some(c => c.ref === 'critic.cue-offsets'), false); // info not promoted
});

test('S4: request.evidence-stale names the mismatched hash; re-running critic clears it', () => {
  const d = lookInputs();
  fs.writeFileSync(path.join(d, 'index.html'), '<html>touched after evidence</html>\n');
  const r = run(d, 'request', 'look');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /request\.evidence-stale/);
  assert.match(r.stderr, /pages hashes/);
  assert.equal(fs.existsSync(path.join(d, 'packets', 'look-001')), false); // no packet staged
  const c = spawnSync(process.execPath, [BIN, 'critic', d, 'look', '--json'], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr + c.stdout);
  const ok = run(d, 'request', 'look');
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(packet(d, 'look-001').evidence);
});

test('S4: missing or invalid critic evidence refuses request look', () => {
  const d1 = lookInputs();
  fs.unlinkSync(path.join(d1, 'out', 'critic-evidence.look.json'));
  const r1 = run(d1, 'request', 'look');
  assert.notEqual(r1.status, 0);
  assert.match(r1.stderr, /request\.evidence-missing/);
  const d2 = lookInputs();
  fs.writeFileSync(path.join(d2, 'out', 'critic-evidence.look.json'), '{"findings":[{"code":"BAD"}]}');
  const r2 = run(d2, 'request', 'look');
  assert.notEqual(r2.status, 0);
  assert.match(r2.stderr, /request\.evidence-stale/);
});

test('legacy dawn-tide snapshot still derives identically (golden status --json projection)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-legacy-status-'));
  fs.copyFileSync(path.join(ENGINE, 'fixtures', 'legacy-dawn-tide-gates.log.jsonl'), path.join(d, 'gates.log.jsonl'));
  fs.writeFileSync(path.join(d, 'timeline.json'), JSON.stringify({ version: '0.3', project: 'dawn-tide' }) + '\n');
  const r = spawnSync(process.execPath, [BIN, 'status', d, '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const env = JSON.parse(r.stdout);
  const golden = JSON.parse(fs.readFileSync(path.join(ENGINE, 'fixtures', 'legacy-dawn-tide-status.json'), 'utf8'));
  assert.equal(env.project, golden.project);
  const projection = env.findings.filter(f => f.code === 'status.gate').map(f => ({
    code: f.code, severity: f.severity, message: f.message, at: f.at,
    evidence: { state: f.evidence.state, packet: f.evidence.packet, by: f.evidence.by, origin: f.evidence.origin },
  }));
  assert.deepEqual(projection, golden.gates);
  // verdict/override evidence is additive on gate findings; adoption gaps are info
  assert.ok(env.findings.filter(f => f.code === 'status.gate')
    .every(f => f.evidence.verdict === null && f.evidence.verdict_override === null));
  // S3/FR-15: adoption gaps on a legacy snapshot are info findings, not failures
  assert.ok(env.findings.some(f => f.code === 'status.adoption-ir' && f.severity === 'info'));
});
