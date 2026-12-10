// Unit tests for the gate ledger core (engine/gates-lib.mjs): event IO, derived
// state, chain ordering, pins, checklist helpers, legacy migration. Pure fs + logic
// only - the CLI (gates.mjs) is covered by gates-cli.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  sha256File, readLog, appendEvent, derive, chainGaps, prevPacket,
  buildPins, verifyPins, buildChecklist, doctrineFor,
  briefGaps, briefDuration, conceptChoices, migrateLegacy,
  VERDICT_POLICY, verdictExists, latestVerdict, pickDuplicate, pickKey,
  withLock, LOCK_DIR, cliError,
} from '../gates-lib.mjs';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const GATES_CLI = path.join(HERE, '..', 'gates.mjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vc-gates-lib-'));
const write = (dir, name, content) => {
  const p = path.join(dir, name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
};
const ev = (over = {}) => ({ event: 'approve', stage: 'look', at: '2026-01-01T00:00:00Z', by: 'human', origin: 'tty', ...over });

/* ---- hashing ---- */
test('sha256File: hashes files, refuses dirs and missing paths (the v1 EISDIR bug)', () => {
  const dir = tmp();
  const f = write(dir, 'a.txt', 'hello');
  assert.match(sha256File(f), /^[0-9a-f]{64}$/);
  assert.equal(sha256File(dir), null);                      // directory -> null, not a throw
  assert.equal(sha256File(path.join(dir, 'nope')), null);   // missing -> null
});

/* ---- event log ---- */
test('event log: append + read round-trip preserves insertion order', () => {
  const dir = tmp();
  assert.deepEqual(readLog(dir), []);
  appendEvent(dir, ev({ stage: 'brief' }));
  appendEvent(dir, ev({ stage: 'brief', note: 'second' }));
  const log = readLog(dir);
  assert.equal(log.length, 2);
  assert.equal(log[1].note, 'second');
});

/* ---- derived state ---- */
test('derive: latest event per stage wins; gen-pick events are ignored', () => {
  const st = derive([
    ev({ event: 'request', stage: 'look', packet: 'look-001' }),
    ev({ stage: 'brief' }),
    ev({ event: 'reject', stage: 'board', note: 'split scene 2' }),
    ev({ event: 'gen-pick', batch: 'b1', picked: ['x'] }),
  ]);
  assert.equal(st.look.state, 'request');
  assert.equal(st.look.packet, 'look-001');
  assert.equal(st.brief.state, 'approve');
  assert.equal(st.board.state, 'reject');
  assert.equal(st.concept.state, 'pending');
  // a request AFTER an approval means a re-gate is staged (state follows the last event)
  const st2 = derive([ev({ stage: 'look' }), ev({ event: 'request', stage: 'look', packet: 'look-002' })]);
  assert.equal(st2.look.state, 'request');
  // identical timestamps must not break ordering: insertion order decides
  const st3 = derive([
    ev({ stage: 'look', at: '2026-01-01T00:00:00Z' }),
    ev({ event: 'reject', stage: 'look', at: '2026-01-01T00:00:00Z' }),
  ]);
  assert.equal(st3.look.state, 'reject');
});

test('derive: captures pick, approver and origin for the audit view', () => {
  const st = derive([ev({ stage: 'concept', pick: 'a-terminal', by: 'lex', origin: 'tty' })]);
  assert.equal(st.concept.pick, 'a-terminal');
  assert.equal(st.concept.by, 'lex');
  assert.equal(st.concept.origin, 'tty');
});

/* ---- chain ordering ---- */
test('chainGaps: lists every unapproved stage up to the target, in spine order', () => {
  const st = derive([ev({ stage: 'brief' }), ev({ stage: 'concept' })]);
  assert.deepEqual(chainGaps(st, 'board'), ['board']);
  assert.deepEqual(chainGaps(st, 'final'), ['board', 'look', 'final']);
  assert.deepEqual(chainGaps(st, 'brief'), []);
  assert.deepEqual(chainGaps(st, 'look').at(-1), 'look');   // target itself counts
});

/* ---- packet numbering ---- */
test('prevPacket: highest earlier packet number for the stage, excluding the new one', () => {
  const events = [
    ev({ event: 'request', stage: 'look', packet: 'look-001' }),
    ev({ stage: 'look', packet: 'look-001', pins: [] }),
    ev({ event: 'request', stage: 'look', packet: 'look-002' }),
    ev({ event: 'request', stage: 'look', packet: 'look-003' }),
    ev({ event: 'request', stage: 'board', packet: 'board-001' }),
  ];
  assert.equal(prevPacket(events, 'look', 'look-003'), 'look-002');
  assert.equal(prevPacket(events, 'look', 'look-001'), 'look-003'); // highest remaining
  assert.equal(prevPacket(events, 'final', 'final-001'), null);
  assert.equal(prevPacket(events, 'board', 'board-009'), 'board-001');
});

/* ---- pins ---- */
test('verifyPins: drift, unpinned placeholders, and clean paths', () => {
  const dir = tmp();
  write(dir, 'index.html', '<html>v1</html>');
  write(dir, 'out/draft.mp4', 'fakebytes');
  const pins = [
    { role: 'composition', path: 'index.html', hash: sha256File(path.join(dir, 'index.html')) },
    { role: 'draft', path: 'out/draft.mp4', hash: sha256File(path.join(dir, 'out/draft.mp4')) },
  ];
  assert.deepEqual(verifyPins(dir, pins), { ok: true, drift: [], unpinned: [] });

  fs.writeFileSync(path.join(dir, 'index.html'), '<html>v2</html>');   // drift!
  const v = verifyPins(dir, pins);
  assert.equal(v.ok, false);
  assert.deepEqual(v.drift, [pins[0]]);

  const legacy = [
    { role: 'artifact', path: 'concept.md', hash: 'fixture' },         // fixture placeholder
    { role: 'artifact', path: '(unknown)', hash: 'abc' },              // unknown legacy path
    { role: 'artifact', path: 'x.md', hash: null },                    // no hash at all
  ];
  const v2 = verifyPins(dir, legacy);
  assert.equal(v2.ok, true);
  assert.equal(v2.unpinned.length, 3);
});

test('buildPins: look binds draft + composition + board.json (the binding fix)', () => {
  const dir = tmp();
  write(dir, 'out/draft.mp4', 'd');
  write(dir, 'index.html', 'i');
  write(dir, 'board.json', '{}');
  const pins = buildPins(dir, 'look');
  assert.deepEqual(pins.map(p => p.role), ['draft', 'composition', 'board.json']);
  assert.ok(pins.every(p => /^[0-9a-f]{64}$/.test(p.hash)));
});

/* ---- checklists ---- */
test('buildChecklist: derived findings + doctrine prompts, tagged by kind', () => {
  const cl = buildChecklist('look', ['qc-motion flags 1 near-static window']);
  assert.equal(cl.filter(c => c.kind === 'derived').length, 1);
  assert.ok(cl.filter(c => c.kind === 'doctrine').length >= 2);
  assert.deepEqual(doctrineFor('final').length >= 2, true);
  // string findings get wrapped; object findings pass through with kind forced to derived
  const cl2 = buildChecklist('brief', [{ item: 'obj finding', blocker: true }]);
  assert.deepEqual(cl2[0], { item: 'obj finding', kind: 'derived', blocker: true });
});

/* ---- pure detectors ---- */
test('briefGaps: flags unfilled init-stub placeholders', () => {
  assert.deepEqual(briefGaps('- **Subject**: (what is this film about?)'), ['(what is this film about?)']);
  assert.deepEqual(briefGaps('- **Subject**: videocraft itself'), []);
  assert.equal(briefGaps('- Goal: (the one thing viewers should know/feel/do)').length, 1);
});

test('briefDuration: parses the "16 s · 1920x1080" line (x and ×)', () => {
  assert.deepEqual(briefDuration('- **Duration**: 16 s · 1920×1080 @ 30 fps · 16:9'), { dur: 16, w: 1920, h: 1080 });
  assert.deepEqual(briefDuration('- **Duration**: 6 s · 1920x1080 @ 30 fps'), { dur: 6, w: 1920, h: 1080 });
  assert.equal(briefDuration('no duration line'), null);
});

test('conceptChoices: slugs from "## A — Name" headings', () => {
  const md = '## A — Terminal Cinema\nmech\n## B - Blueprint\nmech2';
  const choices = conceptChoices(md);
  assert.deepEqual(choices.map(c => c.letter), ['A', 'B']);
  assert.equal(choices[0].slug, 'a-terminal-cinema');
  assert.equal(choices[1].slug, 'b-blueprint');
});

/* ---- S2: ledger v3 (durability, locking, verdicts) ---- */

test('appendEvent: write -> fsync -> close ordering (fsync before reply)', t => {
  const dir = tmp();
  const calls = [];
  const wr = fs.writeSync, fsy = fs.fsyncSync, cl = fs.closeSync;
  t.mock.method(fs, 'writeSync', (...a) => { calls.push('write'); return wr(...a); });
  t.mock.method(fs, 'fsyncSync', (...a) => { calls.push('fsync'); return fsy(...a); });
  t.mock.method(fs, 'closeSync', (...a) => { calls.push('close'); return cl(...a); });
  const e = ev({ stage: 'brief' });
  appendEvent(dir, e);
  // checked AFTER appendEvent returned: fsync happened before the CLI could reply
  assert.deepEqual(calls, ['write', 'fsync', 'close']);
  assert.deepEqual(readLog(dir), [e]); // durable bytes are on disk
});

test('derive: verdicts annotate packets without changing gate state; override is captured', () => {
  const events = [
    ev({ event: 'request', stage: 'look', packet: 'look-001' }),
    { event: 'verdict', stage: 'look', packet: 'look-001', decision: 'rework', at: 'T1' },
    { event: 'verdict', stage: 'look', packet: 'look-001', decision: 'ship', at: 'T2' },
    ev({ stage: 'look', packet: 'look-001', verdict_override: { note: 'human accepted in chat' } }),
  ];
  const st = derive(events);
  assert.equal(st.look.state, 'approve');
  assert.equal(st.look.last.event, 'approve');
  assert.equal(st.look.lastIdx, 3);
  assert.equal(st.look.lastVerdict.decision, 'ship');
  assert.equal(st.look.verdictOverride.note, 'human accepted in chat');
  assert.equal(st.brief.lastVerdict, null);
  assert.equal(st.brief.verdictOverride, null);
});

test('VERDICT_POLICY binds at request time for look/final only', () => {
  assert.deepEqual(VERDICT_POLICY, { brief: null, concept: null, board: null, look: 'required', final: 'required' });
});

test('verdictExists / latestVerdict: exact-pair duplicate detection and append-order supersede', () => {
  const events = [
    { event: 'verdict', packet: 'look-001', decision: 'rework' },
    { event: 'verdict', packet: 'look-001', decision: 'ship' },
    { event: 'verdict', packet: 'look-002', decision: 'ship' },
  ];
  assert.equal(verdictExists(events, 'look-001', 'rework'), true);
  assert.equal(verdictExists(events, 'look-001', 'ship'), true);
  assert.equal(verdictExists(events, 'look-002', 'rework'), false);
  assert.equal(latestVerdict(events, 'look-001').decision, 'ship'); // different decision supersedes
  assert.equal(latestVerdict(events, 'look-003'), null);
});

test('prevPacket: numeric suffix ordering (look-12 > look-9 > look-002)', () => {
  const p = arr => arr.map(packet => ({ stage: 'look', packet }));
  assert.equal(prevPacket(p(['look-002', 'look-12']), 'look', 'look-001'), 'look-12');
  assert.equal(prevPacket(p(['look-9', 'look-12']), 'look'), 'look-12');
  assert.equal(prevPacket(p(['look-002', 'look-9']), 'look'), 'look-9');
  assert.equal(prevPacket(p(['look-002']), 'look', 'look-002'), null);
});

test('readLog: corrupt JSON line is reported as ledger.corrupt-line with its line number', () => {
  const dir = tmp();
  write(dir, 'timeline.json', JSON.stringify({ version: '0.3', project: 'p' }));
  appendEvent(dir, ev({ stage: 'brief' }));
  fs.appendFileSync(path.join(dir, 'gates.log.jsonl'), '{not-json}\n');
  assert.throws(() => readLog(dir), e => e.code === 'ledger.corrupt-line' && /:2\b/.test(e.message));
  const r = spawnSync(process.execPath, [GATES_CLI, dir, 'status'], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /ledger\.corrupt-line/);
  assert.match(r.stderr, /:2\b/);
});

test('unknown ledger events stay ignored (forward-compat) and status exits 0', () => {
  const dir = tmp();
  write(dir, 'timeline.json', JSON.stringify({ version: '0.3', project: 'p' }));
  appendEvent(dir, ev({ stage: 'brief' }));
  fs.appendFileSync(path.join(dir, 'gates.log.jsonl'), JSON.stringify({ event: 'future-thing', stage: 'look' }) + '\n');
  const st = derive(readLog(dir));
  assert.equal(st.brief.state, 'approve');
  assert.equal(st.look.state, 'pending');
  assert.equal(st.look.last, null);
  const r = spawnSync(process.execPath, [GATES_CLI, dir, 'status'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /✓ brief/);
  assert.match(r.stdout, /verdict:–/);
});

test('withLock: serializes two concurrent mutations and always releases', async () => {
  const dir = tmp();
  const order = [];
  await Promise.all([
    withLock(dir, 'a', async () => { order.push('a-in'); await new Promise(r => setTimeout(r, 60)); order.push('a-out'); }),
    withLock(dir, 'b', async () => { order.push('b-in'); order.push('b-out'); }),
  ]);
  const at = x => order.indexOf(x);
  assert.ok(at('a-out') < at('b-in') || at('b-out') < at('a-in'), `interleaved: ${order}`);
  assert.equal(fs.existsSync(path.join(dir, LOCK_DIR)), false);
});

test('withLock: busy lock is refused with lock.busy naming the holder', async () => {
  const dir = tmp();
  const lock = path.join(dir, LOCK_DIR);
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: process.pid, cmd: 'sleeper', at: new Date().toISOString() }));
  await assert.rejects(withLock(dir, 'x', async () => 'should not run', { timeoutMs: 150 }),
    e => e.code === 'lock.busy' && e.message.includes(String(process.pid)));
  assert.equal(fs.existsSync(lock), true); // someone else's lock is never removed
  assert.equal(fs.readFileSync(path.join(lock, 'holder.json'), 'utf8').includes('sleeper'), true);
  fs.rmSync(lock, { recursive: true });
});

test('withLock: stale lock (dead pid + >60s) is stolen with a printed warning', async () => {
  const dir = tmp();
  const lock = path.join(dir, LOCK_DIR);
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: 2147483647, cmd: 'dead', at: '2020-01-01T00:00:00Z' }));
  const warns = [];
  const orig = console.warn;
  console.warn = s => warns.push(s);
  try { assert.equal(await withLock(dir, 'x', async () => 42, { timeoutMs: 500 }), 42); }
  finally { console.warn = orig; }
  assert.match(warns.join(' '), /stealing stale lock from pid 2147483647 \(dead\)/);
  assert.equal(fs.existsSync(lock), false);
});

test('withLock: a throwing fn still releases the lock; cliError carries a code', async () => {
  const dir = tmp();
  await assert.rejects(withLock(dir, 'x', async () => { throw new Error('boom'); }), /boom/);
  assert.equal(fs.existsSync(path.join(dir, LOCK_DIR)), false);
  assert.equal(cliError('lock.busy', 'held').code, 'lock.busy');
});

test('pickDuplicate: identical (batch, picked) hash is deduped within a ledger', () => {
  assert.equal(pickKey('b1', ['x', 'y']), pickKey('b1', ['x', 'y']));
  assert.notEqual(pickKey('b1', ['x', 'y']), pickKey('b2', ['x', 'y']));
  const events = [{ event: 'gen-pick', batch: 'b1', picked: ['x', 'y'] }];
  assert.equal(pickDuplicate(events, 'b1', ['x', 'y']), true);
  assert.equal(pickDuplicate(events, 'b1', ['y', 'x']), false); // order is part of the pick
  assert.equal(pickDuplicate(events, 'b2', ['x', 'y']), false);
});

/* ---- legacy migration ---- */
test('migrateLegacy: gates[] -> events, IR stripped to v0.3, contract normalized', () => {
  const legacyTl = {
    version: '0.1', project: 'pilot', backend: 'hyperframes',
    source: { page: 'index.html', contract: 'seek' },   // the init.mjs v1 bug
    gates: [
      { stage: 'brief', status: 'pending' },
      { stage: 'concept', status: 'approved', artifact: 'concepts.md', hash: 'cafe'.repeat(16), at: '2026-12-09T01:20:54Z', by: 'human', note: 'pick A' },
      { stage: 'board', status: 'rejected', artifact: 'board.xlsx', hash: 'none', note: 'split scene 2' },
    ],
  };
  const { events, timeline } = migrateLegacy(legacyTl);
  assert.equal(events.length, 2);                        // pending entries are skipped
  assert.equal(events[0].event, 'approve');
  assert.equal(events[0].origin, 'migrated');
  assert.deepEqual(events[0].pins, [{ role: 'artifact', path: 'concepts.md', hash: 'cafe'.repeat(16) }]);
  assert.equal(events[1].event, 'reject');
  assert.equal(timeline.version, '0.3');
  assert.equal(timeline.gates, undefined);
  assert.equal(timeline.source.contract, 'hyperframes'); // contract = backend, bug fixed
  assert.equal(timeline.project, 'pilot');               // everything else untouched
});

/* ---- defect #1: orphaned lock (crash between mkdir and holder write) ---- */
test('withLock: an ORPHANED lock dir (no holder record) is stolen after the 60s grace', async () => {
  const dir = tmp();
  const lock = path.join(dir, LOCK_DIR);
  fs.mkdirSync(lock); // killed between mkdir and the holder write: no holder.json
  const past = new Date(Date.now() - 61000);
  fs.utimesSync(lock, past, past); // age the dir past the grace window
  let ran = false;
  await withLock(dir, 'after-crash', async () => { ran = true; }, { timeoutMs: 2000 });
  assert.ok(ran, 'an orphaned lock must be stealable - it must never wedge the project');
});

test('withLock: a FRESH orphaned dir still waits - the grace protects a live mkdir->write window', async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, LOCK_DIR)); // brand new, holder not written yet
  await assert.rejects(
    () => withLock(dir, 'racer', async () => {}, { timeoutMs: 400 }),
    e => e.code === 'lock.busy');
});
