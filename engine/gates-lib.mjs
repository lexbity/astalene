// Gate ledger core for astalene (v3): append-only events + review packets.
// The CLI lives in engine/gates.mjs; this module is the pure-ish core so it stays
// unit-testable: event log IO (fsync-durable), derived state, per-stage pins,
// checklist builders, gen-pick dedupe, project lock, legacy (v1 gates[]) migration.
// No child processes here - the CLI gathers findings and this module shapes them.
//
// Ledger: <project>/gates.log.jsonl - one JSON event per line, APPEND-ONLY.
//   {event: 'request'|'approve'|'reject'|'gen-pick'|'verdict', stage?, at, by, origin,
//    packet?, packet_hash?, pins?, pick?, batch?, picked?, note?,
//    decision?, findings?, evidence_hash?, verdict_override?}
// State is DERIVED (latest event per stage); nothing is ever overwritten. A gate is
// an event, not a state - the rejection/revision trail IS the authorship record.
// v3: a `verdict` event ANNOTATES a packet (lastVerdict) without changing gate state;
// approve may carry verdict_override:{note}; all mutations hold the project lock.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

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
export const logPath = dir => path.join(dir, 'plan/json/gates.log.jsonl');
// Never silently skip a corrupt JSON line: name it with its line number (§9.1).
// Unknown but VALID event kinds still pass through (derive ignores them).
export function readLog(dir) {
  if (!fs.existsSync(logPath(dir))) return [];
  const events = [];
  fs.readFileSync(logPath(dir), 'utf8').split('\n').forEach((l, i) => {
    if (!l) return;
    try { events.push(JSON.parse(l)); }
    catch { throw cliError('ledger.corrupt-line', `${logPath(dir)}:${i + 1} is not valid JSON - repair by hand, never skip`); }
  });
  return events;
}
// D1/NFR-4: write -> fsync -> close, and reply only AFTER closeSync returns.
// One ledger, one writer (mutations hold withLock), so the authorship record
// survives `kill -9` immediately after the CLI answers.
export function appendEvent(dir, ev) {
  const fd = fs.openSync(logPath(dir), 'a');
  try {
    fs.writeSync(fd, JSON.stringify(ev) + '\n');
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
}

/* ---- project lock (Q14): advisory, local-FS-only (NFS unsafe, out of scope) ----
   mkdir is the atomic win; holder.json carries {pid,cmd,at}. Wait 100 ms up to
   timeoutMs (default 120 s), then `lock.busy` naming the holder. A lock whose pid
   is dead AND which is >60 s old is stolen with a printed warning. */
export const LOCK_DIR = '.astalene-lock';
export const cliError = (code, message) => Object.assign(new Error(`${code}: ${message}`), { code });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const readHolder = lock => {
  try { return JSON.parse(fs.readFileSync(path.join(lock, 'holder.json'), 'utf8')); }
  catch { return null; }
};
function isStale(holder) {
  if (!holder?.pid || !holder?.at) return false;
  let dead = false;
  try { process.kill(holder.pid, 0); } catch { dead = true; }
  const age = Date.now() - Date.parse(holder.at);
  return dead && Number.isFinite(age) && age > 60000;
}
// A lock dir with NO readable holder record: the previous winner was killed
// between mkdir and the holder write. Without this branch every later mutation
// burns the full timeout then lock.busy forever - recoverable only by hand.
// The 60s dir-age grace covers the normal mkdir->write window of a live winner.
function orphaned(lock) {
  try { return Date.now() - fs.statSync(lock).mtimeMs > 60000; }
  catch { return false; }
}
export async function withLock(dir, cmd, fn, { timeoutMs = 120000 } = {}) {
  const lock = path.join(dir, LOCK_DIR);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try { fs.mkdirSync(lock); break; }                    // atomic win
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const holder = readHolder(lock);
      if (holder && isStale(holder)) {
        console.warn(`gates: stealing stale lock from pid ${holder.pid} (${holder.cmd})`);
        fs.rmSync(lock, { recursive: true, force: true });
        continue;
      }
      if (!holder && orphaned(lock)) {
        console.warn(`gates: stealing orphaned lock (no holder record) in ${lock}`);
        fs.rmSync(lock, { recursive: true, force: true });
        continue;
      }
      if (Date.now() > deadline) throw cliError('lock.busy', `held by pid ${holder?.pid} (${holder?.cmd})`);
      await sleep(100);
    }
  }
  fs.writeFileSync(path.join(lock, 'holder.json'), JSON.stringify({ pid: process.pid, cmd, at: new Date().toISOString() }));
  try { return await fn(); }
  finally { fs.rmSync(lock, { recursive: true, force: true }); }
}

/* ---- S4: critic evidence input set (single source for critic.mjs + gates.mjs) ---- */
export const evidencePath = (dir, stage) => path.join(dir, 'finish', `critic-evidence.${stage}.json`);
export const defaultMaster = (dir, stage, tl) => stage === 'look'
  ? path.join(dir, 'bin', 'draft.mp4')
  : path.join(dir, tl.outputs?.find(o => o.kind === 'mp4')?.path ?? 'finish/video.mp4');
// Pure function of file CONTENTS (no mtimes): the same set request re-verifies.
export function evidenceInputs(dir, stage, master) {
  let tl = {};
  try { tl = JSON.parse(fs.readFileSync(path.join(dir, 'plan/json/timeline.json'), 'utf8')); } catch { /* no IR */ }
  const mp = master ?? defaultMaster(dir, stage, tl);
  const pagePaths = [];
  const root = path.join(dir, tl.source?.page ?? 'scenes/index.html');
  if (fs.existsSync(root)) pagePaths.push(root);
  const rootPage = path.join(dir, 'scenes', 'index.html');
  if (fs.existsSync(rootPage) && !pagePaths.includes(rootPage)) pagePaths.push(rootPage);
  const scenes = path.join(dir, 'scenes');
  if (fs.existsSync(scenes)) for (const d of fs.readdirSync(scenes).sort()) {
    const p = path.join(scenes, d, 'index.html');
    if (fs.existsSync(p)) pagePaths.push(p);
  }
  const bp = path.join(dir, 'plan/json/board.json');
  return {
    master_sha256: sha256File(mp),
    board_sha256: sha256File(bp),
    pages: pagePaths.map(sha256File),
    page_paths: pagePaths.map(p => path.relative(dir, p)),
    master_path: path.relative(dir, mp),
  };
}

/* ---- gen-pick dedupe (§9.2): identical (batch, picked) hash within the same ledger.
   (Verdict policy/detectors removed in v4 - the judge is the human; legacy ledger
   verdict events still parse below so old histories render.) */
export const pickKey = (batch, picked) =>
  crypto.createHash('sha256').update(JSON.stringify([batch, [].concat(picked ?? [])])).digest('hex');
export const pickDuplicate = (events, batch, picked) => {
  const key = pickKey(batch, picked);
  return events.some(e => e.event === 'gen-pick' && pickKey(e.batch, e.picked) === key);
};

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
    // legacy v3 verdict events: tolerate-and-skip (they color nothing since v4)
    if (ev.event === 'verdict') { return; }
    if (ev.event === 'request') { g.lastRequest = ev; g.packet = ev.packet; }
    else if (ev.event === 'approve') {
      g.lastApprove = ev; g.approvedAt = ev.at; g.by = ev.by; g.origin = ev.origin;
      if (ev.pick) g.pick = ev.pick;
      if (ev.verdict_override) g.verdictOverride = ev.verdict_override;
    } else if (ev.event === 'reject') g.lastReject = ev;
    else return; // unknown events stay ignored (forward compatibility)
    g.last = ev; g.lastIdx = i; // append order is the truth; timestamps can collide
  });
  for (const s of STAGES) st[s].state = st[s].last ? st[s].last.event : 'pending';
  return st;
}

// stages up to and including `upto` that are not approved - the chain is the gate
// (state values are event names: 'approve' | 'reject' | 'request' | 'pending')
export const chainGaps = (st, upto) =>
  STAGES.slice(0, STAGES.indexOf(upto) + 1).filter(s => st[s].state !== 'approve');

// highest-numbered packet staged for a stage, optionally excluding one (the new one).
// Order by NUMERIC suffix (look-12 > look-002 > look-9), never lexicographically;
// return the packet name as staged so an unpadded legacy name still resolves.
export function prevPacket(events, stage, exclude) {
  const candidates = events.filter(e => e.stage === stage && e.packet && e.packet !== exclude)
    .map(e => ({ packet: String(e.packet), n: +(String(e.packet).match(/-(\d+)$/)?.[1] ?? 0) }));
  return candidates.length ? candidates.reduce((best, c) => c.n > best.n ? c : best).packet : null;
}

/* ---- pins: what an approval binds (recorded at approve, re-verified at require) ---- */
export const PIN_SPECS = {
  brief: [{ role: 'brief', path: 'plan/brief.md' }],
  concept: [{ role: 'concepts', path: 'plan/concepts.md' }],
  board: [{ role: 'plan/board.xlsx', path: 'plan/board.xlsx' }, { role: 'plan/json/board.json', path: 'plan/json/board.json' }],
  // look binds the draft AND what produced it - pixels without their source are unapproved work
  look: [
    { role: 'draft', path: 'bin/draft.mp4' },
    { role: 'composition', path: 'scenes/index.html' },
    { role: 'plan/json/board.json', path: 'plan/json/board.json' },
  ],
  final: [{ role: 'master', path: 'finish/video.mp4' }],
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
/* ---- S10/FR-12: genre pack status + rubric (skills/ is READ-ONLY input) ---- */
export const packDir = pack => path.join(ROOT, 'skills', 'create', pack);
export function packStatus(pack) {
  if (!pack || !/^[a-z0-9][a-z0-9-]*$/.test(pack)) return null;
  const f = path.join(packDir(pack), 'STATUS.json');
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
}
export const packOf = tl => tl?.genre ?? (tl?.backend === 'hyperframes' ? 'motion-graphics' : null);
// `### rubric` checkboxes: unchecked items become checklist lines (kind: rubric).
// Checked [x] items are already graduated and are skipped. No writes to skills/.
export function rubricFor(pack) {
  if (!pack) return [];
  const f = path.join(packDir(pack), 'EVALS.md');
  if (!fs.existsSync(f)) return [];
  const out = [];
  let inRubric = false;
  for (const raw of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (/^###\s+rubric\b/i.test(line)) { inRubric = true; continue; }
    if (inRubric && /^#{1,6}\s/.test(line)) { inRubric = false; continue; }
    if (!inRubric) continue;
    const m = /^-\s\[([ xX])\]\s+(.+)$/.exec(line);
    if (m && m[1] === ' ') out.push({ item: m[2].trim(), kind: 'rubric', ref: pack });
  }
  return out;
}
// Non-blocking banner for `new --genre <pack>` when the pack is still draft.
export function draftPackBanner(pack) {
  const s = packStatus(pack);
  return s?.status === 'draft'
    ? `astalene: genre pack "${pack}" is draft — rubric is advisory; proven packs: motion-graphics (pilot promo-videocraft)`
    : null;
}

/* ---- teaching primers (skills/teach is READ-ONLY input) ---- */
// skills/teach/gates/<stage>.md rides the packet and the console reminder so the
// human meets the craft jargon at the decision that uses it. Absent = no primer
// (fail soft, like rubrics). Keep primers short: they print inside the gate block.
export const primerPath = stage => path.join(ROOT, 'skills', 'teach', 'gates', stage + '.md');
export function primerFor(stage) {
  if (!STAGES.includes(stage)) return null;
  try { return fs.readFileSync(primerPath(stage), 'utf8'); } catch { return null; }
}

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

/* ---- v5.1 layout migration: authored vs generated vs machine vs deliverables ---- */
const PLAN_JSON = ['board.json', 'timeline.json', 'cues.json', 'sections-manifest.json', 'gates.log.jsonl'];
const PLAN_AUTHORED = ['brief.md', 'concepts.md', 'board.xlsx'];
// idempotent: everything is guarded by existence checks at its NEW location
export function migrateLayout(dir) {
  const moved = [];
  const planDir = path.join(dir, 'plan');
  const jsonDir = path.join(planDir, 'json');
  const binDir = path.join(dir, 'bin');
  const finishDir = path.join(dir, 'finish');
  const ensure = d => fs.mkdirSync(d, { recursive: true });

  // 1. authored planning files -> plan/ (from v4-root or legacy root)
  ensure(planDir);
  for (const f of PLAN_AUTHORED) {
    const from = path.join(dir, f);
    if (fs.existsSync(from)) { fs.renameSync(from, path.join(planDir, f)); moved.push(f); }
  }
  // 2. generated json -> plan/json/
  ensure(jsonDir);
  for (const f of PLAN_JSON) {
    const from = path.join(dir, f);
    const fromPlan = path.join(planDir, f);
    if (fs.existsSync(from)) { fs.renameSync(from, path.join(jsonDir, f)); moved.push(`json/${f}`); }
    else if (fs.existsSync(fromPlan)) { fs.renameSync(fromPlan, path.join(jsonDir, f)); moved.push(`json/${f}`); }
  }
  // 3. style -> plan/style/ (authored intent)
  const style = path.join(dir, 'style');
  if (fs.existsSync(style) && !fs.existsSync(path.join(planDir, 'style'))) {
    fs.renameSync(style, path.join(planDir, 'style')); moved.push('style/');
  }
  // 4. packets -> plan/packets/
  const packets = path.join(dir, 'packets');
  if (fs.existsSync(packets) && !fs.existsSync(path.join(planDir, 'packets'))) {
    fs.renameSync(packets, path.join(planDir, 'packets')); moved.push('packets/');
  }
  // 5. infrastructure -> bin/
  ensure(binDir);
  for (const d of ['net', 'vendor', 'stills']) {
    const from = path.join(dir, d);
    if (fs.existsSync(from) && !fs.existsSync(path.join(binDir, d))) {
      fs.renameSync(from, path.join(binDir, d)); moved.push(`bin/${d}/`);
    }
  }
  // 6. finish/: deliverables stay, working files move to bin/, json to finish/json/
  if (fs.existsSync(finishDir)) {
    ensure(path.join(finishDir, 'json'));
    for (const f of fs.readdirSync(finishDir)) {
      const from = path.join(finishDir, f);
      if (f === 'json' || f === 'scenes') continue;
      const toJson = /^assemble-(plan|report)\.json$/.test(f);
      const toBin = /(draft\.mp4|sheet\.jpg|render-hashes\.json|mix\.wav|audio\.master\.wav)$|^(review|reviews)$/.test(f);
      if (toJson) { fs.renameSync(from, path.join(finishDir, 'json', f)); moved.push(`finish/json/${f}`); }
      else if (toBin) {
        const target = f === 'review' || f === 'reviews' ? path.join(binDir, f) : from;
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.renameSync(from, target); moved.push(`bin/${f}`);
      }
    }
    // per-scene intermediates -> scenes/<id>/render.mp4
    const fScenes = path.join(finishDir, 'scenes');
    if (fs.existsSync(fScenes)) {
      for (const f of fs.readdirSync(fScenes)) {
        const id = f.replace(/\.mp4$/, '');
        const sceneDir = path.join(dir, 'scenes', id);
        ensure(sceneDir);
        fs.renameSync(path.join(fScenes, f), path.join(sceneDir, 'render.mp4'));
        moved.push(`scenes/${id}/render.mp4`);
      }
      fs.rmSync(fScenes, { recursive: true, force: true });
    }
  }
  // 7. legacy root out/ (v4-and-earlier projects) -> finish/ + bin/ split
  const outDir = path.join(dir, 'out');
  if (fs.existsSync(outDir)) {
    ensure(finishDir); ensure(binDir);
    for (const f of fs.readdirSync(outDir)) {
      const toBin = f === 'scenes' || /(draft\.mp4|sheet\.jpg|render-hashes\.json|mix\.wav|review|reviews)(\.|$)/.test(f);
      const target = toBin ? path.join(binDir, f) : path.join(finishDir, f);
      fs.renameSync(path.join(outDir, f), target);
      moved.push(`${toBin ? 'bin' : 'finish'}/${f}`);
    }
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  // 8. the composition page, global soundtrack and its vendor live at scenes/ root
  const scenesRoot = path.join(dir, 'scenes');
  ensure(scenesRoot);
  for (const [from, to, label] of [
    [path.join(dir, 'motion-kit.js'), path.join(scenesRoot, 'motion-kit.js'), 'scenes/motion-kit.js'],
    [path.join(dir, 'index.html'), path.join(scenesRoot, 'index.html'), 'scenes/index.html'],
    [path.join(finishDir, 'audio.wav'), path.join(scenesRoot, 'audio.wav'), 'scenes/audio.wav'],
    [path.join(dir, 'audio.wav'), path.join(scenesRoot, 'audio.wav'), 'scenes/audio.wav'],
    [path.join(dir, 'vendor', 'gsap.min.js'), path.join(scenesRoot, 'vendor', 'gsap.min.js'), 'scenes/vendor/gsap.min.js'],
  ]) {
    if (fs.existsSync(from) && !fs.existsSync(to)) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to); moved.push(label);
    }
  }
  // 9. assemble plan -> finish/json/
  for (const f of ['assemble-plan.json', 'assemble-report.json']) {
    const from = path.join(dir, f);
    if (fs.existsSync(from)) { ensure(path.join(finishDir, 'json')); fs.renameSync(from, path.join(finishDir, 'json', f)); moved.push(`finish/json/${f}`); }
  }
  // 10. IR + assembly report data paths
  const tlPath = path.join(jsonDir, 'timeline.json');
  if (fs.existsSync(tlPath)) {
    const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
    let fixed = JSON.stringify(tl)
      .replaceAll('"finish/scenes/', '"scenes/')
      .replaceAll(': "cues.json"', ': "plan/json/cues.json"')
      .replaceAll('"plan/cues.json"', '"plan/json/cues.json"')
      .replaceAll('"out/', '"finish/')
      .replaceAll('"index.html"', '"scenes/index.html"');
    if (JSON.stringify(tl) !== fixed) {
      fs.writeFileSync(tlPath, JSON.stringify(JSON.parse(fixed), null, 2) + '\n');
      moved.push('timeline.json (paths)');
    }
  }
  const repPath = path.join(finishDir, 'json', 'assemble-report.json');
  if (fs.existsSync(repPath)) {
    const rep = JSON.parse(fs.readFileSync(repPath, 'utf8'));
    let fixed = JSON.stringify(rep)
      .replaceAll('"finish/scenes/', '"scenes/')
      .replaceAll('"out/', '"finish/')
      .replaceAll('"finish/assemble-plan.json"', '"finish/json/assemble-plan.json"');
    if (JSON.stringify(rep) !== fixed) {
      fs.writeFileSync(repPath, JSON.stringify(JSON.parse(fixed), null, 2) + '\n');
      moved.push('assemble-report.json (paths)');
    }
  }
  return moved;
}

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
