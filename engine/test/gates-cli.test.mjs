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
const GATES = path.join(ENGINE, '..', 'gates.mjs');
const IMPORT = path.join(ENGINE, '..', 'board-import.mjs');
const run = (dir, ...args) => spawnSync(process.execPath, [GATES, dir, ...args], { encoding: 'utf8' });

// a minimal but *real* v0.3 project: filled brief, two concepts, matched board pair
function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-gates-cli-'));
  const tl = {
    version: '0.3', project: 't', backend: 'seek',
    format: { width: 1920, height: 1080, fps: 30, duration: 16, aspect: '16:9' },
    color: { working: 'srgb', output: 'bt709', loudness: { target: -14, tp: -1.5, lra: 11 } },
    source: { page: 'index.html', contract: 'seek' },
    audio: {}, outputs: [{ kind: 'mp4', path: 'finish/video.mp4' }],
  };
  fs.mkdirSync(path.join(dir, 'finish'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'plan/json'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'scenes'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'plan/json/timeline.json'), JSON.stringify(tl, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'plan/brief.md'), `# Brief: t
- **Subject**: the harness
- **Audience**: devs
- **Goal**: show the gates
- **Duration**: 16 s · 1920x1080 @ 30 fps · 16:9
- **CTA**: try it
- **Proof points**: determinism, gates
`);
  fs.writeFileSync(path.join(dir, 'plan/concepts.md'), `# Concepts
## A — Terminal
term mechanism
## B — Blueprint
blueprint mechanism
`);
  fs.writeFileSync(path.join(dir, 'scenes', 'index.html'), '<html>t</html>\n');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['id', 'in', 'out', 'text', 'intent'],
    ['s1', 0, 3, 'hook line', 'cold open'],
    ['s2', 3, 6, 'second beat', 'hold'],
  ]), 'board');
  XLSX.writeFile(wb, path.join(dir, 'plan/board.xlsx'));
  spawnSync(process.execPath, [IMPORT, path.join(dir, 'plan/board.xlsx'), dir], { encoding: 'utf8' });
  return dir;
}

test('legacy status points at migrate; gates migrate converts v1 gates[] to the event log', () => {
  const dir = makeProject();
  // dress it as a v1 project (v1 carried gates[] inside the IR)
  const tlPath = path.join(dir, 'plan/json/timeline.json');
  const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
  tl.gates = [{ stage: 'brief', status: 'approved', artifact: 'plan/brief.md', hash: 'fixture' }];
  fs.writeFileSync(tlPath, JSON.stringify(tl, null, 2) + '\n');

  const s1 = run(dir, 'status');
  assert.equal(s1.status, 0);
  assert.match(s1.stdout, /LEGACY/);
  assert.match(s1.stdout, /migrate/);

  const m = run(dir, 'migrate');
  assert.equal(m.status, 0, m.stderr);
  assert.ok(fs.existsSync(path.join(dir, 'plan/json/gates.log.jsonl')));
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
  const pj = JSON.parse(fs.readFileSync(path.join(dir, 'plan/packets', 'brief-001', 'packet.json'), 'utf8'));
  assert.equal(pj.stage, 'brief');
  assert.ok(pj.pins.some(p => p.path === 'plan/brief.md' && /^[0-9a-f]{64}$/.test(p.hash)));
  assert.ok(pj.checklist.length > 0);
  // the teach primer rides the packet (hash-verified artifact) and the relay block
  assert.match(r.stdout, /what you are deciding/);
  const primerEntry = (pj.contents ?? []).find(c => c.role === 'primer');
  assert.ok(primerEntry, 'brief packet stages a primer artifact');
  assert.equal(G.sha256File(path.join(dir, primerEntry.path)), primerEntry.hash);
  const log = fs.readFileSync(path.join(dir, 'plan/json/gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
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
  const logAfterRefusal = fs.readFileSync(path.join(dir, 'plan/json/gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(logAfterRefusal.map(e => e.event), ['request']);

  const r2 = run(dir, 'approve', 'brief', '--attest', 'human said yes in chat');
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stdout, /agent-attested/);
  const log = fs.readFileSync(path.join(dir, 'plan/json/gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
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
  const log = fs.readFileSync(path.join(dir, 'plan/json/gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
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
  const bj = JSON.parse(fs.readFileSync(path.join(dir, 'plan/json/board.json'), 'utf8'));
  bj.sections[0].text = 'hand-edited plan';
  fs.writeFileSync(path.join(dir, 'plan/json/board.json'), JSON.stringify(bj, null, 2) + '\n');
  const r = run(dir, 'request', 'board');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /STALE|check failed/);
  // restore by re-importing, then the gate stages fine
  spawnSync(process.execPath, [IMPORT, path.join(dir, 'plan/board.xlsx'), dir], { encoding: 'utf8' });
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
  fs.writeFileSync(path.join(dir, 'finish', 'draft.mp4'), 'not a real mp4 - QC findings fail soft');
  const r = run(dir, 'request', 'look');
  assert.equal(r.status, 0, r.stderr); // qc-motion/contact-sheet failures become findings, not blockers
  const pj = JSON.parse(fs.readFileSync(path.join(dir, 'plan/packets', 'look-001', 'packet.json'), 'utf8'));
  const roles = pj.pins.map(p => p.role);
  assert.ok(roles.includes('composition')); // the binding fix: page is pinned with the pixels
  const a = run(dir, 'approve', 'look', '--attest', 'draft looks right');
  assert.equal(a.status, 0, a.stderr);
  assert.equal(run(dir, 'require', 'look').status, 0);

  fs.writeFileSync(path.join(dir, 'scenes', 'index.html'), '<html>changed after approval</html>\n');
  const q = run(dir, 'require', 'look');
  assert.notEqual(q.status, 0);
  assert.match(q.stderr, /pins drifted/);
  assert.match(q.stderr, /composition/);

  // re-request stages a re-gate (numbered packet), approve restores the chain
  assert.equal(run(dir, 'request', 'look').status, 0);
  assert.ok(fs.existsSync(path.join(dir, 'plan/packets', 'look-002', 'packet.json')));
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
  fs.writeFileSync(path.join(dir, 'plan/brief.md'), '# Brief: t\n- **Subject**: revised\n- **Goal**: same\n- **CTA**: same\n- **Duration**: 16 s · 1920x1080 @ 30 fps · 16:9\n');
  assert.equal(run(dir, 'request', 'brief').status, 0); // now there is something new
});

test('packet integrity: tampering with staged artifacts or packet.json refuses approval', () => {
  const dir = makeProject();
  assert.equal(run(dir, 'request', 'brief').status, 0);
  fs.writeFileSync(path.join(dir, 'plan/brief.md'), 'edited after staging\n');
  const r = run(dir, 'approve', 'brief', '--attest', 'human said yes');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /changed since staging/);

  const dir2 = makeProject();
  assert.equal(run(dir2, 'request', 'brief').status, 0);
  const pjPath = path.join(dir2, 'plan/packets', 'brief-001', 'packet.json');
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

/* ---- S2: approve coupling, lock, durability ---- */

// a project ready for `request look`, with fresh critic evidence but no packet yet
const ledger = d => fs.readFileSync(path.join(d, 'plan/json/gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);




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
  assert.equal(fs.existsSync(path.join(d, 'plan/packets', 'brief-001')), false); // nothing staged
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
  const lines = fs.readFileSync(path.join(d, 'plan/json/gates.log.jsonl'), 'utf8').trim().split('\n');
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

test('NFR-4: an approval survives kill -9 immediately after the CLI replies', () => {
  const d = makeProject();
  assert.equal(run(d, 'request', 'brief').status, 0);
  // The wrapper runs the real CLI to completion, then SIGKILLs its own process
  // before the parent can read a reply. Only a write->fsync->reply append is
  // readable afterwards; no graceful shutdown, no buffered stdout to flush.
  const wrapper = spawnSync(process.execPath, ['-e', `
    const { spawnSync } = require('node:child_process');
    const r = spawnSync(process.execPath, [${JSON.stringify(GATES)}, ${JSON.stringify(d)},
      'approve', 'brief', '--packet', 'brief-001', '--attest', 'human said yes'], { encoding: 'utf8' });
    if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(3); }
    process.kill(process.pid, 'SIGKILL');
  `], { encoding: 'utf8' });
  assert.equal(wrapper.signal, 'SIGKILL', wrapper.stderr);
  const events = ledger(d).filter(e => e.event === 'approve');
  assert.equal(events.length, 1, 'the crashed session must leave exactly one approval');
  assert.equal(events[0].packet, 'brief-001');
  assert.equal(events[0].packet_hash, G.sha256File(path.join(d, 'plan/packets', 'brief-001', 'packet.json')));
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







/* ---- manager channel: --via manager + AST_MANAGER_TOKEN (origin "manager") ---- */
test('manager channel: matching token records origin manager; mismatch/absent refused', () => {
  const dir = makeProject();
  const xdg = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-mgr-cfg-'));
  fs.mkdirSync(path.join(xdg, 'astalene-manager'), { recursive: true });
  fs.writeFileSync(path.join(xdg, 'astalene-manager', 'session-token.json'),
    JSON.stringify({ token: 'sess-tok-abc', started: 'now' }));
  const runEnv = (token, ...args) => spawnSync(process.execPath, [GATES, dir, ...args], {
    encoding: 'utf8',
    env: { ...process.env, XDG_CONFIG_HOME: xdg, ...(token !== undefined ? { AST_MANAGER_TOKEN: token } : {}) },
  });
  assert.equal(runEnv(undefined, 'request', 'brief').status, 0);
  // absent/mismatched token is refused - the dishonest path does not exist
  const noToken = runEnv(undefined, 'approve', 'brief', '--via', 'manager');
  assert.notEqual(noToken.status, 0);
  assert.match(noToken.stderr, /manager channel refused/);
  const badToken = runEnv('wrong', 'approve', 'brief', '--via', 'manager');
  assert.notEqual(badToken.status, 0);
  assert.match(badToken.stderr, /manager channel refused/);
  // unknown --via origins are refused outright
  assert.match(runEnv('sess-tok-abc', 'approve', 'brief', '--via', 'cloud').stderr, /unknown --via origin/);
  // matching token approves: origin "manager", by "human", note rides the event
  const ok = runEnv('sess-tok-abc', 'approve', 'brief', '--packet', 'brief-001', '--via', 'manager', '--note', 'clicked approve in the manager');
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /\[manager\]/);
  const log = fs.readFileSync(path.join(dir, 'plan/json/gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const approve = log.find(e => e.event === 'approve');
  assert.equal(approve.origin, 'manager');
  assert.equal(approve.by, 'human');
  assert.equal(approve.note, 'clicked approve in the manager');
  // reject through the channel too (note still required; the staged packet resolves)
  const rej = runEnv('sess-tok-abc', 'reject', 'brief', '--packet', 'brief-001', '--via', 'manager', '--note', 'hook is weak');
  assert.equal(rej.status, 0, rej.stderr);
  const log2 = fs.readFileSync(path.join(dir, 'plan/json/gates.log.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(log2.find(e => e.event === 'reject').origin, 'manager');
});
