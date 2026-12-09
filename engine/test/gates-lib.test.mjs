// Unit tests for the gate ledger core (engine/gates-lib.mjs): event IO, derived
// state, chain ordering, pins, checklist helpers, legacy migration. Pure fs + logic
// only - the CLI (gates.mjs) is covered by gates-cli.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  sha256File, readLog, appendEvent, derive, chainGaps, prevPacket,
  buildPins, verifyPins, buildChecklist, doctrineFor,
  briefGaps, briefDuration, conceptChoices, migrateLegacy,
} from '../gates-lib.mjs';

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
