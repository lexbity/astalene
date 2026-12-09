// Gate ledger core for videocrafter (v2): append-only events + review packets.
// The CLI lives in engine/gates.mjs; this module is the pure-ish core so it stays
// unit-testable: event log IO, derived state, per-stage pins, checklist builders,
// legacy (v1 timeline gates[]) migration. No child processes here - the CLI gathers
// findings (qc-motion, board-import --check, probe) and this module shapes them.
//
// Ledger: <project>/gates.log.jsonl - one JSON event per line, APPEND-ONLY.
//   {event: 'request'|'approve'|'reject'|'gen-pick', stage?, at, by, origin,
//    packet?, packet_hash?, pins?, pick?, batch?, picked?, note?}
// State is DERIVED (latest event per stage); nothing is ever overwritten. A gate is
// an event, not a state - the rejection/revision trail IS the authorship record.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const STAGES = ['brief', 'concept', 'board', 'look', 'final'];
// Legacy placeholder hashes that mean "not really pinned" (fixtures, pre-v2 ledger).
export const UNPINNED = new Set(['none', 'fixture', 'pilot-init']);

export const sha256File = p => {
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return null; // directories are not artifacts (the v1 EISDIR bug)
    return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  } catch { return null; }
};

/* ---- event log ---- */
export const logPath = dir => path.join(dir, 'gates.log.jsonl');
export const readLog = dir => fs.existsSync(logPath(dir))
  ? fs.readFileSync(logPath(dir), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  : [];
export const appendEvent = (dir, ev) => { fs.appendFileSync(logPath(dir), JSON.stringify(ev) + '\n'); };

/* ---- derived state (latest event per stage wins; history stays in the log) ---- */
export function derive(events) {
  const st = {};
  for (const s of STAGES) st[s] = {
    state: 'pending', packet: null, pick: null, approvedAt: null, by: null, origin: null,
    lastRequest: null, lastApprove: null, lastReject: null, last: null, lastIdx: -1,
  };
  events.forEach((ev, i) => {
    const g = ev.stage && st[ev.stage];
    if (!g) return; // gen-pick and friends carry no stage
    if (ev.event === 'request') { g.lastRequest = ev; g.packet = ev.packet; }
    else if (ev.event === 'approve') {
      g.lastApprove = ev; g.approvedAt = ev.at; g.by = ev.by; g.origin = ev.origin;
      if (ev.pick) g.pick = ev.pick;
    } else if (ev.event === 'reject') g.lastReject = ev;
    else return;
    g.last = ev; g.lastIdx = i; // append order is the truth; timestamps can collide
  });
  for (const s of STAGES) st[s].state = st[s].last ? st[s].last.event : 'pending';
  return st;
}

// stages up to and including `upto` that are not approved - the chain is the gate
// (state values are event names: 'approve' | 'reject' | 'request' | 'pending')
export const chainGaps = (st, upto) =>
  STAGES.slice(0, STAGES.indexOf(upto) + 1).filter(s => st[s].state !== 'approve');

// highest-numbered packet staged for a stage, optionally excluding one (the new one)
export function prevPacket(events, stage, exclude) {
  const nums = events.filter(e => e.stage === stage && e.packet && e.packet !== exclude)
    .map(e => +String(e.packet).match(/-(\d+)$/)?.[1] || 0);
  return nums.length ? `${stage}-${String(Math.max(...nums)).padStart(3, '0')}` : null;
}

/* ---- pins: what an approval binds (recorded at approve, re-verified at require) ---- */
export const PIN_SPECS = {
  brief: [{ role: 'brief', path: 'brief.md' }],
  concept: [{ role: 'concepts', path: 'concepts.md' }],
  board: [{ role: 'board.xlsx', path: 'board.xlsx' }, { role: 'board.json', path: 'board.json' }],
  // look binds the draft AND what produced it - pixels without their source are unapproved work
  look: [
    { role: 'draft', path: 'out/draft.mp4' },
    { role: 'composition', path: 'index.html' },
    { role: 'board.json', path: 'board.json' },
  ],
  final: [{ role: 'master', path: 'out/video.mp4' }],
};
export const buildPins = (dir, stage) =>
  PIN_SPECS[stage].map(({ role, path: p }) => ({ role, path: p, hash: sha256File(path.resolve(dir, p)) }));

export function verifyPins(dir, pins) {
  const drift = [], unpinned = [];
  for (const pin of pins ?? []) {
    if (!pin?.path || pin.path.startsWith('(')) { unpinned.push(pin); continue; }
    if (UNPINNED.has(pin.hash) || pin.hash == null) { unpinned.push(pin); continue; }
    if (sha256File(path.resolve(dir, pin.path)) !== pin.hash) drift.push(pin);
  }
  return { ok: drift.length === 0, drift, unpinned };
}

/* ---- checklists: the reminder of what the human must check ----
   Two sources, never boilerplate: derived findings (this project's actual machine
   output) + doctrine prompts (the checks only a human can make). The CLI collects
   findings; lib provides the doctrine set and the pure detectors. */
const DOCTRINE = {
  brief: [
    'goal, audience and CTA answer "why does this film exist" - say it in one sentence',
    'proof points are claims the film can actually support',
  ],
  concept: [
    'you are picking ONE mechanism, not blending two - the pick becomes machine-readable',
    'glance every concept still before choosing; prose lies, pixels do not',
  ],
  board: [
    'read the pacing aloud: text budgets vs section lengths must feel right when spoken',
    'accepted budget warnings are conscious choices, not oversights',
  ],
  look: [
    'play the draft, not just the sheet - motion lives in time',
    'every scene keeps moving after its entrance; a still scene is a JPEG with a progress bar',
    'reading budgets: could you absorb each line in its window?',
  ],
  final: [
    'play the master end to end; confirm the end card/CTA',
    'you are approving the DELIVERED file, not the intent',
  ],
};
export const doctrineFor = stage => [...(DOCTRINE[stage] ?? [])];
export const buildChecklist = (stage, findings = []) => [
  ...findings.map(f => (typeof f === 'string' ? { item: f, kind: 'derived' } : { kind: 'derived', ...f })),
  ...doctrineFor(stage).map(item => ({ item, kind: 'doctrine' })),
];

/* ---- derived detectors (pure: text in, findings out) ---- */
// unfilled init-stub placeholders, e.g. "(what is this film about?)"
const TEMPLATE = /\((?:what is|who watches|the one thing|end card text|three adjectives|2-3 claims|what makes|who is)[^)]*\)/gi;
export const briefGaps = text => (text.match(TEMPLATE) ?? []).map(s => s.replace(/\s+/g, ' ').slice(0, 48));
// "16 s · 1920x1080 @ 30 fps" (x or ×) -> {dur, w, h} | null
export const briefDuration = text => {
  const m = text.match(/(\d+(?:\.\d+)?)\s*s\b[^·\n]*·\s*(\d+)\s*[x×]\s*(\d+)/);
  return m ? { dur: +m[1], w: +m[2], h: +m[3] } : null;
};
// "## A — name" / "## A - name" concept headings -> slugs
export function conceptChoices(text) {
  return (text.match(/^##\s+([A-Z])\s*[—–-]\s*(.+)$/gm) ?? []).map(h => {
    const [, letter, name] = h.match(/^##\s+([A-Z])\s*[—–-]\s*(.+)$/);
    return { letter, slug: `${letter.toLowerCase()}-${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`, name: name.trim() };
  });
}

/* ---- legacy migration: v1 gates[] in timeline.json -> event log ---- */
export function migrateLegacy(tl) {
  const events = (tl.gates ?? [])
    .filter(g => g.status === 'approved' || g.status === 'rejected')
    .map(g => ({
      event: g.status === 'approved' ? 'approve' : 'reject', // v1 status strings -> event names
      stage: g.stage, at: g.at ?? '', by: g.by ?? 'unknown', origin: 'migrated',
      packet: null, packet_hash: null,
      pins: g.artifact ? [{ role: 'artifact', path: g.artifact, hash: g.hash ?? null }] : [],
      note: g.note ?? '',
    }));
  const timeline = { ...tl, version: '0.3' };
  delete timeline.gates;
  // fix the init.mjs contract bug while we are here: contract must name the backend
  if (timeline.source && ['seek', 'hyperframes', 'assembly'].includes(timeline.backend)
      && timeline.source.contract !== timeline.backend) timeline.source.contract = timeline.backend;
  return { events, timeline };
}
