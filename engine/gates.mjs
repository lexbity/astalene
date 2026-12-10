#!/usr/bin/env node
// Human-gate runner v3: append-only ledger (gates.log.jsonl) + review packets +
// fresh-critic verdict events + fsync durability + a coarse project lock.
// A gate is an EVENT, not a state - the request/reject/re-approve trail IS the
// authorship record. Nothing is ever overwritten; state is derived (gates-lib.mjs).
//   astalene gates <project-dir> status
//   astalene gates <project-dir> request <stage>      # agent: build review packet + stage it
//   astalene gates <project-dir> approve <stage> [--packet <name>] [--pick <slug>] [--note "..."]
//       # THE human act - run it in YOUR terminal (tty -> confirm prompt + checklist)
//   astalene gates <project-dir> reject <stage> --note "why" [--packet <name>]
//   astalene gates <project-dir> verdict <stage> --packet <name> (--ship|--rework)
//       [--findings findings.json] [--attest "..."] [--note "..."] [--by critic:<session-id>]
//   astalene gates <project-dir> require <stage>      # chain + pins + board freshness
//   astalene gates <project-dir> pick --batch <id> --picked <id1,id2> [--note]
//   astalene gates <project-dir> migrate              # v1 timeline gates[] -> event log
// All MUTATIONS (request/approve/reject/verdict/pick/migrate) hold .astalene-lock and
// append with fsync before answering. --lock-timeout <ms> (default 120000).
//
// Provenance: interactive acts record origin "tty". Agents run non-interactive,
// so an agent may only ATTEST: --attest "what the human said" -> origin
// "agent-attested", recorded second-hand and visible in status. Non-interactive
// without --attest is refused - the dishonest path does not exist, only the honest
// ones. (tty is evidence, not crypto; it raises the cost of lying past honest.)
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as G from './gates-lib.mjs';
import * as F from './findings.mjs';

const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const [dirArg, cmd, stage] = argv;
const has = n => argv.includes('--' + n);
const opt = (n, d = '') => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const USAGE = `usage: gates.mjs <project-dir> <status|request|approve|reject|require|pick|migrate|verdict> [stage] [--packet name] [--pick slug] [--note "..."] [--attest "..."] [--by name] [--lock-timeout ms]`;
// exceptions, not process.exit: withLock's finally MUST release even on refusal
class CliError extends Error { constructor(code, message) { super(message); this.code = code; } }
const die = (m, code = 1) => { throw new CliError(code, m); };
const at = () => new Date().toISOString().replace(/\..*/, 'Z');
const lockTimeout = () => { const n = +opt('lock-timeout', '120000'); return Number.isFinite(n) && n >= 0 ? n : 120000; };

const dir = path.resolve(dirArg ?? '.');
const tlPath = path.join(dir, 'timeline.json');
let tl;
// all early checks live in the same try/catch as main() so refusals stay clean
function checkEnv() {
  if (!dirArg || !cmd || cmd === 'help' || has('h')) die(USAGE, 2);
  if (!fs.existsSync(tlPath)) die(`no timeline.json in ${dirArg}`, 2);
  tl = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
}
const legacy = () => Array.isArray(tl.gates) && tl.gates.length > 0;
const migrated = () => fs.existsSync(G.logPath(dir));

// commands below need the event log; refuse to half-run against the v1 slot ledger
const needLedger = forWhat => {
  if (migrated()) return G.readLog(dir);
  if (legacy()) die(`${forWhat}: legacy ledger (timeline gates[]) - run first: astalene gates ${dirArg} migrate`);
  return []; // fresh project: empty ledger is legitimate
};

/* ---- provenance: the human-act check (approve / reject / verdict / pick) ---- */
const tty = () => !!process.stdin.isTTY && !!process.stdout.isTTY;
const confirm = async q => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return /^y(es)?$/i.test((await rl.question(q)).trim()); } finally { rl.close(); }
};
async function gateKeep(label, lines) {
  if (tty()) {
    console.log(label);
    for (const l of lines) console.log('  ' + l);
    if (!(await confirm('Confirm? [y/N] '))) die('aborted - nothing recorded');
    return { origin: 'tty' };
  }
  const att = (opt('attest') ?? '').trim();
  if (!att)
    die(`${label.split(' ')[0].toLowerCase()}: non-interactive act refused - humans gate. Run this in YOUR terminal (tty), or attest honestly: --attest "what the human said"`);
  return { origin: 'agent-attested', attest: att };
}

/* ---- packets: the review bundle (packet.json hashes everything it names) ---- */
const packetNums = (dir2, s) => fs.existsSync(path.join(dir2, 'packets'))
  ? fs.readdirSync(path.join(dir2, 'packets')).filter(d => d.startsWith(s + '-'))
      .map(d => +d.match(/-(\d+)$/)?.[1] || 0) : [];
const runNode = (script, args) => spawnSync(process.execPath, [path.join(ENGINE, script), ...args], { encoding: 'utf8' });
const runFF = args => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { encoding: 'utf8' });
// consume instruments as DATA, not stdout scrapes (D2): --json + schema validation.
// null = the tool could not produce a valid envelope (fail soft into a checklist item).
const collectJson = (script, args) => {
  const r = runNode(script, [...args, '--json']);
  if (r.error || ![0, 1].includes(r.status)) return null;
  try {
    const env = JSON.parse(r.stdout);
    return F.validateEnvelope(env).ok ? { env, status: r.status } : null;
  } catch { return null; }
};

/* ---- S4: fresh critic evidence is a REQUIRED input for look/final packets ----
   The evidence file is a pure function of (master, board.json, pages); request
   re-hashes those inputs and refuses stale/missing/invalid evidence instead of
   letting an unmeasured packet reach the human. */
function requireEvidence() {
  // out/critic-evidence.<stage>.json: the critic's pure, hash-bound evidence file
  const p = G.evidencePath(dir, stage);
  if (!fs.existsSync(p)) die(`request ${stage}: request.evidence-missing - run: astalene critic ${dirArg} ${stage}`, 2);
  let env;
  try { env = JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { die(`request.evidence-stale: evidence is not JSON (${e.message})`, 2); }
  const v = F.validateEnvelope(env);
  if (!v.ok) die(`request.evidence-stale: evidence envelope invalid: ${v.errors.join('; ')}`, 2);
  const inputs = G.evidenceInputs(dir, stage);
  const mismatches = [];
  if (env.inputs?.master_path !== inputs.master_path)
    mismatches.push(`master_path ${env.inputs?.master_path} -> ${inputs.master_path}`);
  for (const k of ['master_sha256', 'board_sha256'])
    if (env.inputs?.[k] !== inputs[k]) mismatches.push(`${k} ${String(env.inputs?.[k]).slice(0, 12)} -> ${String(inputs[k]).slice(0, 12)}`);
  if (F.canonicalJson(env.inputs?.pages ?? []) !== F.canonicalJson(inputs.pages))
    mismatches.push(`pages hashes ${(env.inputs?.pages ?? []).map(h => String(h).slice(0, 8)).join(',')} -> ${inputs.pages.map(h => h.slice(0, 8)).join(',')}`);
  if (mismatches.length) die(`request ${stage}: request.evidence-stale - ${mismatches.join('; ')} - re-run: astalene critic ${dirArg} ${stage}`, 2);
  return { env, path: p };
}

// Q4: an override is never silent - the NEXT stage's packet carries it as a finding.
function overrideFinding(events, upto) {
  const upstream = G.STAGES.slice(0, G.STAGES.indexOf(upto));
  const ev = events.filter(e => e.event === 'approve' && e.verdict_override && upstream.includes(e.stage)).at(-1);
  return ev ? `${ev.stage} was approved with a verdict override ("${ev.verdict_override.note}") - re-check what the critic missed` : null;
}

// gather findings + build the packet for a stage. Findings fail soft (they become
// checklist items the human verifies); missing REQUIRED artifacts refuse staging.
function buildRequest(events, st) {
  const errors = [], findings = [], artifacts = [];
  const pins = G.buildPins(dir, stage);
  const chain = G.chainGaps(st, stage).filter(s => s !== stage);
  if (chain.length) die(`request ${stage}: upstream gates not approved: ${chain.join(', ')} - the spine is ordered`);
  if (st[stage].state === 'approve' && G.verifyPins(dir, st[stage].lastApprove.pins).ok)
    die(`request ${stage}: approved at ${st[stage].approvedAt} and nothing pinned has changed - nothing to review (edit first, then request)`);
  if (st[stage].state === 'approve') findings.push('pins changed since last approval - this request RE-GATES the stage');
  const ov = overrideFinding(events, stage);
  if (ov) findings.push(ov);

  if (stage === 'brief') {
    const p = path.join(dir, 'brief.md');
    if (!fs.existsSync(p)) errors.push('brief.md missing - fill it first');
    else {
      const text = fs.readFileSync(p, 'utf8');
      const gaps = G.briefGaps(text);
      if (gaps.length) errors.push(`brief still has template placeholders: ${gaps.join('; ')}`);
      const bd = G.briefDuration(text);
      if (bd && tl.format && (bd.w !== tl.format.width || bd.h !== tl.format.height || bd.dur !== tl.format.duration))
        findings.push(`brief says ${bd.w}x${bd.h} ${bd.dur}s but the IR says ${tl.format.width}x${tl.format.height} ${tl.format.duration}s - which is right?`);
    }
  } else if (stage === 'concept') {
    const p = path.join(dir, 'concepts.md');
    if (!fs.existsSync(p)) errors.push('concepts.md missing - write 2-3 mechanisms first');
    else {
      const choices = G.conceptChoices(fs.readFileSync(p, 'utf8'));
      if (choices.length < 2) findings.push('fewer than two concepts found - GATE 1 wants a real choice');
      else findings.push(`pick ONE: ${choices.map(c => `${c.letter} -> --pick ${c.slug}`).join('  |  ')}`);
      const sheet = ['concepts/sheet.jpg', 'concepts/stills/sheet.jpg'].map(f => path.join(dir, f)).find(fs.existsSync);
      if (sheet) artifacts.push({ role: 'concept-sheet', path: path.relative(dir, sheet), hash: G.sha256File(sheet) });
    }
  } else if (stage === 'board') {
    const bx = path.join(dir, 'board.xlsx');
    if (!fs.existsSync(bx) && !fs.existsSync(path.join(dir, 'board.json'))) errors.push('no board.xlsx / board.json - plan the film first');
    else if (!fs.existsSync(bx)) findings.push('no board.xlsx (legacy project) - board.json is the only plan record');
    else {
      const c = collectJson('board-import.mjs', [bx, dir, '--check']);
      const errs = c?.env.findings.filter(f => f.severity === 'error').map(f => f.message) ?? [];
      if (!c || c.status) errors.push(`board import check failed:\n${errs.join('\n') || 'board-import --check produced no valid findings envelope'}`);
      const warns = c?.env.findings.filter(f => f.severity === 'warn') ?? [];
      if (warns.length) findings.push(`${warns.length} board warning(s) accepted at import - re-read them:\n${warns.slice(0, 5).map(w => '   ' + w.message).join('\n')}${warns.length > 5 ? '\n   +more' : ''}`);
    }
  } else if (stage === 'look') {
    const draft = path.join(dir, 'out', 'draft.mp4');
    if (!fs.existsSync(draft)) errors.push('out/draft.mp4 missing - render one first (astalene draft <dir>)');
  } else if (stage === 'final') {
    const master = path.join(dir, 'out', 'video.mp4');
    if (!fs.existsSync(master)) errors.push('out/video.mp4 missing - master first');
    const criticPath = path.join(dir, 'critic.md');
    const bullets = fs.existsSync(criticPath)
      ? fs.readFileSync(criticPath, 'utf8').split('\n').filter(l => /^\s*[-*]\s+\S/.test(l)) : [];
    if (bullets.length < 3) errors.push('critic.md missing or thin - run the fresh-critic pass first (builder != judge): see only the render, write 3 named problems + fixes to critic.md, then re-request');
    else findings.push(`critic pass: ${bullets.slice(0, 3).map(b => b.replace(/^\s*[-*]\s+/, '').trim().slice(0, 64)).join(' | ')}`);
    if (st.look.state !== 'approve') errors.push('look is not approved - final requires the chain');
    else {
      const v = G.verifyPins(dir, st.look.lastApprove.pins);
      if (!v.ok) errors.push(`look pins drifted (${v.drift.map(p => p.role).join(', ')}) - re-gate look before final`);
      else findings.push('look pins unchanged - you are approving encode + audio of the reviewed look');
    }
  }
  // S4: check evidence AFTER the chain/artifact checks (fail with the most
  // actionable reason first), BEFORE any packet writes.
  const evidence = G.VERDICT_POLICY[stage] === 'required' ? requireEvidence() : null;
  if (errors.length) die(`request ${stage} refused:\n  - ${errors.join('\n  - ')}`);

  // numbered packet dir; artifact writes happen from here on
  const n = (packetNums(dir, stage).length ? Math.max(...packetNums(dir, stage)) : 0) + 1;
  const name = `${stage}-${String(n).padStart(3, '0')}`;
  const pktDir = path.join(dir, 'packets', name);
  fs.mkdirSync(pktDir, { recursive: true });
  const keep = f => { try { f(); } catch (e) { findings.push(`(${f.toString().slice(0, 24)}... failed: ${e.message.split('\n')[0]})`); } };

  if (stage === 'look') {
    const draft = path.join(dir, 'out', 'draft.mp4');
    const qm = collectJson('qc-motion.mjs', [draft]);
    const lows = qm?.env.findings.filter(f => f.code === 'motion.low-window').map(f => f.message.trim()) ?? [];
    if (lows.length) findings.push(`qc-motion flags ${lows.length} near-static window(s): ${lows.slice(0, 3).join(' | ')}${lows.length > 3 ? ' +more' : ''} - the board should name each as 'hold'`);
    if (!qm || qm.status) findings.push('(qc-motion could not run - review motion by eye)');
    keep(() => {
      const cs = runNode('contact-sheet.mjs', [draft, path.join(pktDir, 'sheet.jpg'), '--frames', '12']);
      if (cs.status) throw new Error('contact sheet failed - review the draft directly');
      artifacts.push({ role: 'sheet', path: `packets/${name}/sheet.jpg`, hash: G.sha256File(path.join(pktDir, 'sheet.jpg')) });
    });
    const prev = G.prevPacket(events, stage, name);
    const prevSheet = prev && fs.existsSync(path.join(dir, 'packets', prev, 'sheet.jpg'))
      ? path.join(dir, 'packets', prev, 'sheet.jpg') : null;
    if (prevSheet) keep(() => {
      const d = runFF(['-i', prevSheet, '-i', path.join(pktDir, 'sheet.jpg'),
        '-filter_complex', '[0:v]scale=640:-2[a];[1:v]scale=640:-2[b];[a][b]hstack',
        '-frames:v', '1', path.join(pktDir, 'diff.jpg')]);
      if (d.status) throw new Error('diff render failed');
      artifacts.push({ role: 'diff', path: `packets/${name}/diff.jpg`, hash: G.sha256File(path.join(pktDir, 'diff.jpg')) });
      findings.push(`diff.jpg: LEFT = ${prev}, RIGHT = this draft`);
    });
    else findings.push('first look review - nothing to diff against');
    const la = st[stage].lastApprove;
    if (la?.pins?.length) for (const pin of pins) {
      const was = la.pins.find(p => p.role === pin.role);
      if (!was) findings.push(`${pin.role}: no prior pin (legacy approval) - review fresh`);
      else if (was.hash !== pin.hash && !G.UNPINNED.has(was.hash))
        findings.push(`${pin.role} CHANGED since last approval (${was.path})`);
    }
  } else if (stage === 'final') {
    const master = path.join(dir, 'out', 'video.mp4');
    keep(() => {
      const pr = collectJson('probe.mjs', [master]);
      const report = pr?.env.report;
      if (!report) throw new Error('probe --json produced no report');
      fs.writeFileSync(path.join(pktDir, 'probe.json'), JSON.stringify(report, null, 2) + '\n');
      artifacts.push({ role: 'probe', path: `packets/${name}/probe.json`, hash: G.sha256File(path.join(pktDir, 'probe.json')) });
      findings.push(`probe: ${report.width}x${report.height}@${report.fps} ${report.duration}s, ${report.lufs != null ? report.lufs + ' LUFS' : 'no audio'}, tp ${report.true_peak ?? 'n/a'}, faststart ${report.faststart ? 'yes' : 'NO'}`);
    });
    // S9: assembly evidence is a DERIVED packet finding (data, never stdout scraping).
    // A red/missing report is visible as an error checklist item the human must
    // disposition - it does not silently stage a "clean" final.
    const ae = collectJson('filmcraft-assemble.mjs', [dir, 'check']);
    if (ae?.env) {
      for (const f of ae.env.findings) findings.push(
        `${f.severity === 'error' ? 'ERROR' : f.severity === 'warn' ? 'WARN' : 'assemble'}: ${f.code} — ${f.message} → ${f.fix}`);
      findings.push(`assemble verdict: ${ae.env.verdict ?? (ae.status ? 'red' : 'green')} (report ⊨ plan)`);
    } else findings.push(`ERROR: assemble check could not run - verify: astalene assemble ${dirArg} check`);
  }

  // S4: copy the critic's evidence into the packet and hash-bind it there
  if (evidence) {
    const dest = path.join(pktDir, 'evidence.json');
    fs.copyFileSync(evidence.path, dest);
    const hash = G.sha256File(dest);
    artifacts.push({ role: 'evidence', path: `packets/${name}/evidence.json`, hash });
  }
  const checklist = G.buildChecklist(stage, findings);
  if (evidence) for (const f of evidence.env.findings.filter(x => x.severity === 'warn' || x.severity === 'error'))
    checklist.push({ kind: 'derived', ref: f.code, item: `${f.code}: ${f.message} → ${f.fix}` });
  // S10/FR-12: genre-pack EVALS rubric lines join the packet as kind=rubric.
  // Skills are read-only inputs — the engine never writes into skills/.
  for (const r of G.rubricFor(G.packOf(tl))) checklist.push(r);
  const packetJson = {
    tool: 'astalene-gates', stage, n, name, built_at: at(),
    // Q4: the requirement binds at REQUEST time; pre-upgrade packets lack the field
    ...(G.VERDICT_POLICY[stage] === 'required' ? { verdict_required: true } : {}),
    ...(evidence ? { evidence: { path: 'evidence.json', sha256: G.sha256File(path.join(pktDir, 'evidence.json')), tool_versions: { critic: '1.0' } } } : {}),
    contents: artifacts, checklist, pins,
  };
  fs.writeFileSync(path.join(pktDir, 'packet.json'), JSON.stringify(packetJson, null, 2) + '\n');
  const packetHash = G.sha256File(path.join(pktDir, 'packet.json'));
  G.appendEvent(dir, { event: 'request', stage, at: at(), by: opt('by', 'agent'), packet: name, packet_hash: packetHash, note: opt('note') });
  console.log(`request: staged ${name} for ${stage} (${pins.length} pins, ${artifacts.length} packet artifacts)${packetJson.verdict_required ? ', verdict required' : ''}`);

  // the reminder is structurally unavoidable: it rides the output the agent relays
  console.log('\nForward to the human:');
  console.log('─'.repeat(64));
  console.log(`GATE ${stage} — packet ${name}`);
  packetJson.checklist.forEach((c, i) =>
    console.log(`  ${i + 1}. ${c.item.replace(/\n/g, '\n      ')}${c.kind === 'doctrine' ? '   [check]' : ''}`));
  console.log(`Approve in YOUR terminal:  astalene gates ${dirArg} approve ${stage} --packet ${name}${stage === 'concept' ? ' --pick <slug>' : ''}`);
  console.log(`Fresh-critic verdict:      astalene gates ${dirArg} verdict ${stage} --packet ${name} --ship|--rework`);
  console.log('─'.repeat(64));
}

/* ---- verdict: judgment as an event, chained to the pinned packet by hash ---- */
function loadVerdictFindings() {
  const p = opt('findings');
  if (!p) return [];
  if (!fs.existsSync(p)) die(`verdict: --findings file not found: ${p}`, 2);
  let raw;
  try { raw = JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { die(`verdict: --findings is not valid JSON: ${e.message}`, 2); }
  const list = Array.isArray(raw) ? raw : raw?.findings;
  if (!Array.isArray(list)) die('verdict: --findings must be an array or a findings envelope', 2);
  const check = F.validateEnvelope({ tool: 'critic', findings: list });
  if (!check.ok) die(`verdict: --findings violate the findings schema: ${check.errors.join('; ')}`, 2);
  return list;
}
async function runVerdict(events, st) {
  if (!G.STAGES.includes(stage)) die(`verdict: stage must be one of ${G.STAGES.join(', ')}`, 2);
  const ship = has('ship'), rework = has('rework');
  if (ship === rework) die('verdict: exactly one of --ship or --rework is required', 2);
  const decision = ship ? 'ship' : 'rework';
  const name = opt('packet') || st[stage]?.packet;
  if (!name) die(`verdict ${stage}: nothing staged - run: astalene gates ${dirArg} request ${stage}`, 2);
  const pjPath = path.join(dir, 'packets', name, 'packet.json');
  if (!fs.existsSync(pjPath)) die(`verdict: packet ${name} not found (${pjPath})`, 2);
  const req = events.find(e => e.event === 'request' && e.packet === name);
  if (!req) die(`verdict: packet ${name} has no request event in the ledger`, 2);
  const packetHash = G.sha256File(pjPath);
  if (req.packet_hash && req.packet_hash !== packetHash)
    die(`verdict: packet ${name} was modified after staging (hash mismatch) - re-request`, 2);
  if (G.verdictExists(events, name, decision))
    die(`verdict.duplicate: ${decision} verdict already recorded for ${name} - a different decision on the same packet supersedes`, 2);
  const findings = loadVerdictFindings();
  const evidencePath = path.join(dir, 'packets', name, 'evidence.json');
  const evidenceHash = fs.existsSync(evidencePath) ? G.sha256File(evidencePath) : undefined;
  const sess = opt('by') || process.env.AST_SESSION_ID || process.env.OPENCODE_SESSION_ID || `pid-${process.pid}`;
  const by = String(sess).startsWith('critic:') ? sess : `critic:${sess}`;
  const { origin, attest } = await gateKeep(`CRITIC VERDICT ${stage} — ${decision} on ${name}`, [
    `packet: ${pjPath} @ ${String(packetHash).slice(0, 12)}`,
    `findings: ${findings.length}${findings.length ? ' (' + findings.map(f => f.code).join(', ') + ')' : ''}`,
    `evidence: ${evidenceHash ? String(evidenceHash).slice(0, 12) : 'none yet (S4 writes evidence.json)'}`,
    'a ship verdict means: I would stake delivery on this',
  ]);
  G.appendEvent(dir, {
    event: 'verdict', stage, at: at(), by, origin, packet: name, packet_hash: packetHash,
    decision, findings, ...(evidenceHash ? { evidence_hash: evidenceHash } : {}),
    note: opt('note') || attest || '',
  });
  console.log(`gates: verdict ${decision} on ${name} for ${stage} [${origin}] — ${by}${evidenceHash ? ' (evidence bound)' : ''}`);
}

/* ---- CLI ---- */
async function main() {
  switch (cmd) {
    case 'status': {
      if (!migrated() && legacy()) {
        console.log(`gates: ${tl.project ?? dirArg} — LEGACY slot ledger (timeline gates[]) — migrate to the event log:`);
        console.log(`  astalene gates ${dirArg} migrate`);
        for (const s of G.STAGES) {
          const g = tl.gates.filter(x => x.stage === s).at(-1);
          console.log(`  ${g?.status === 'approved' ? '✓' : g?.status === 'rejected' ? '✗' : '·'} ${s.padEnd(8)} ${g?.status ?? 'pending'}${g?.at ? '  ' + g.at : ''}`);
        }
        break;
      }
      const events = migrated() ? G.readLog(dir) : [];
      const st = G.derive(events);
      console.log(`gates: ${tl.project ?? dirArg} — ledger ${migrated() ? 'gates.log.jsonl' : '(empty, all pending)'}`);
      const mark = { approve: '✓', reject: '✗', request: '▸', pending: '·' };
      for (const s of G.STAGES) {
        const g = st[s];
        const bits = [
          g.state === 'request' ? `staged ${g.packet} - awaiting human` : g.state,
          g.approvedAt ?? '', g.by ? `${g.by}·${g.origin}` : '',
          `verdict:${g.lastVerdict?.decision ?? '–'}`, g.verdictOverride ? '⚠ override' : '',
          g.pick ? `pick=${g.pick}` : '', (g.last?.note ?? '').slice(0, 60),
        ].filter(Boolean);
        console.log(`  ${mark[g.state] ?? '·'} ${s.padEnd(8)} ${bits.join('  ')}`);
      }
      for (const p of events.filter(e => e.event === 'gen-pick'))
        console.log(`  ⭑ gen-pick ${p.batch}: picked ${[].concat(p.picked ?? []).join(', ')} [${p.origin}]${p.note ? ' — ' + p.note : ''}`);
      break;
    }

    case 'request': {
      await G.withLock(dir, cmd, async () => {
        const events = needLedger('request');
        if (!G.STAGES.includes(stage)) die(`request: stage must be one of ${G.STAGES.join(', ')}`, 2);
        buildRequest(events, G.derive(events));
      }, { timeoutMs: lockTimeout() });
      break;
    }

    case 'approve': {
      await G.withLock(dir, cmd, async () => {
        const events = needLedger('approve');
        if (!G.STAGES.includes(stage)) die(`approve: stage must be one of ${G.STAGES.join(', ')}`, 2);
        const st = G.derive(events);
        const gaps = G.chainGaps(st, stage).filter(s => s !== stage);
        if (gaps.length) die(`approve ${stage}: upstream gates pending: ${gaps.join(', ')} - the spine is ordered`);
        const name = opt('packet') || st[stage].packet;
        if (!name) die(`approve ${stage}: nothing staged - run: astalene gates ${dirArg} request ${stage}`);
        const pjPath = path.join(dir, 'packets', name, 'packet.json');
        if (!fs.existsSync(pjPath)) die(`approve ${stage}: packet ${name} not found (${pjPath})`);
        const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
        // packet integrity: the human approves exactly what was staged, nothing else
        const packetHash = G.sha256File(pjPath);
        const req = events.find(e => e.event === 'request' && e.packet === name);
        if (req?.packet_hash && req.packet_hash !== packetHash)
          die(`packet ${name} was modified after staging (packet.json hash mismatch) - re-request`);
        for (const c of pj.contents ?? [])
          if (G.sha256File(path.join(dir, c.path)) !== c.hash)
            die(`packet ${name} content drifted since staging: ${c.path} - re-request`);
        for (const pin of pj.pins ?? [])
          if (!G.UNPINNED.has(pin.hash) && G.sha256File(path.join(dir, pin.path)) !== pin.hash)
            die(`approve ${stage}: pinned ${pin.role} (${pin.path}) changed since staging - re-request`);
        const pick = stage === 'concept' ? opt('pick') : undefined;
        if (stage === 'concept' && !pick)
          die('approve concept: a structured pick is required (--pick a-terminal) - style and board work read it');
        if (pick) {
          const choices = G.conceptChoices(fs.readFileSync(path.join(dir, 'concepts.md'), 'utf8'));
          if (choices.length && !choices.some(c => c.slug === pick))
            die(`approve concept: --pick ${pick} is not one of: ${choices.map(c => c.slug).join(', ')}`);
        }

        // Q4: the PACKET's flag binds (not a global policy); pre-upgrade packets
        // have no field and keep the old rule. Override is an honest, recorded act.
        let verdictOverride = null;
        if (has('override-verdict')) {
          const note = (opt('note') || '').trim();
          if (!note) die('approve --override-verdict requires --note "why" - an override is never silent', 2);
          verdictOverride = { note };
        } else if (pj.verdict_required) {
          const v = G.latestVerdict(events, name);
          if (!v || v.decision !== 'ship') {
            const label = v ? `verdict:${v.decision}` : 'verdict:missing';
            const lines = [
              `approve ${stage}: ${label} on ${name} - a ship verdict is required (escape honestly: --override-verdict --note "…")`,
              ...(v?.findings ?? []).map(f => `  ${f.severity} ${f.code} ${f.message} → ${f.fix}`),
              ...((v?.findings ?? []).length ? [`  findings: ${v.findings.map(f => f.code).join(', ')}`] : []),
              ...(!v ? ['  run: astalene gates <dir> verdict <stage> --packet <name> --ship'] : []),
              ...((pj.checklist ?? []).filter(c => c.kind === 'derived').slice(0, 6).map(c => `  checklist: ${c.item.split('\n')[0]}`)),
            ];
            die(lines.join('\n'), 2);
          }
        }
        const { origin, attest } = await gateKeep(`GATE ${stage} — approving packet ${name}`, [
          `packet: ${pjPath}`,
          ...(pj.pins ?? []).map(p => `pins ${p.role} = ${p.path} @ ${String(p.hash).slice(0, 12)}`),
          ...(pj.checklist ?? []).filter(c => c.kind === 'derived').slice(0, 6).map(c => '• ' + c.item.split('\n')[0]),
          ...(verdictOverride ? [`⚠ verdict override: ${verdictOverride.note}`] : []),
          'full checklist lives in packet.json - check it before confirming',
        ]);
        G.appendEvent(dir, {
          event: 'approve', stage, at: at(), by: opt('by', 'human'), origin,
          packet: name, packet_hash: packetHash, pins: pj.pins,
          ...(pick ? { pick } : {}), ...(verdictOverride ? { verdict_override: verdictOverride } : {}),
          note: opt('note') || attest || '',
        });
        console.log(`gates: ${stage} APPROVED — ${name} pinned (${pj.pins?.length ?? 0} pins) [${origin}]${verdictOverride ? ' ⚠ override' : ''}${opt('note') ? ' — ' + opt('note') : ''}`);
      }, { timeoutMs: lockTimeout() });
      break;
    }

    case 'reject': {
      await G.withLock(dir, cmd, async () => {
        const events = needLedger('reject');
        if (!G.STAGES.includes(stage)) die(`reject: stage must be one of ${G.STAGES.join(', ')}`, 2);
        const note = opt('note');
        if (!note) die('reject: a note is REQUIRED - the feedback drives the revision, and the next packet answers it');
        const st = G.derive(events);
        const name = opt('packet') || st[stage].packet;
        if (!name) die(`reject ${stage}: nothing staged to reject (request first, or name --packet)`);
        const { origin } = await gateKeep(`GATE ${stage} — rejecting packet ${name}`, [`reason: ${note}`]);
        G.appendEvent(dir, { event: 'reject', stage, at: at(), by: opt('by', 'human'), origin, packet: name, note });
        console.log(`gates: ${stage} REJECTED — ${name} [${origin}] — ${note}`);
      }, { timeoutMs: lockTimeout() });
      break;
    }

    case 'verdict': {
      await G.withLock(dir, cmd, async () => {
        const events = needLedger('verdict');
        await runVerdict(events, G.derive(events));
      }, { timeoutMs: lockTimeout() });
      break;
    }

    case 'require': {
      const events = needLedger('require');
      if (!G.STAGES.includes(stage)) die(`require: stage must be one of ${G.STAGES.join(', ')}`, 2);
      const st = G.derive(events);
      let blocked = false;
      for (const s of G.STAGES.slice(0, G.STAGES.indexOf(stage) + 1)) {
        const g = st[s];
        if (g.state !== 'approve') {
          const w = g.state === 'reject' ? 'rejected' : g.state === 'request' ? `staged (${g.packet}) - awaiting human` : 'pending';
          console.error(`gates: BLOCKED - ${s} is ${w} (use: astalene gates ${dirArg} request ${s})`);
          blocked = true; continue;
        }
        const ev = g.lastApprove;
        const v = G.verifyPins(dir, ev.pins);
        if (!v.ok) { console.error(`gates: BLOCKED - ${s} pins drifted since approval: ${v.drift.map(p => `${p.role} (${p.path})`).join(', ')} - re-gate`); blocked = true; continue; }
        if (s === 'concept' && !ev.pick && ev.origin !== 'migrated') {
          console.error('gates: BLOCKED - concept approved without a structured pick (re-request, then approve --pick)'); blocked = true; continue;
        }
        if (s === 'board' && fs.existsSync(path.join(dir, 'board.xlsx'))) {
          const c = collectJson('board-import.mjs', [path.join(dir, 'board.xlsx'), dir, '--check']);
          if (!c || c.status) { console.error('gates: BLOCKED - board.json does not match board.xlsx (the composition may be authored from a stale plan)'); blocked = true; continue; }
        }
        if (s === 'look' && ev.origin === 'migrated' && !(ev.pins ?? []).some(p => p.role === 'composition'))
          console.log(`  warn  ${s}: legacy approval does not pin the composition - re-request look to bind it`);
        for (const u of v.unpinned) console.log(`  warn  ${s}: ${u.role} unpinned (${u.hash ?? 'no hash'}) - legacy/fixture`);
        console.log(`  ✓ ${s}${g.approvedAt ? ' ' + g.approvedAt : ''}${g.origin ? ' [' + g.origin + ']' : ''}${g.pick ? ' pick=' + g.pick : ''} — pins hold`);
      }
      if (blocked) { process.exitCode = 1; break; }
      console.log(`gates: ${stage} cleared (chain + pins verified)`);
      break;
    }

    case 'pick': {
      await G.withLock(dir, cmd, async () => {
        const events = needLedger('pick');
        const batch = opt('batch'), picked = opt('picked').split(',').map(s => s.trim()).filter(Boolean);
        if (!batch || !picked.length) die('pick: usage: gates <dir> pick --batch <id> --picked <id1,id2> [--note "..."]', 2);
        if (G.pickDuplicate(events, batch, picked)) die(`pick.duplicate: batch ${batch} with the same picked set is already in the ledger`, 2);
        const { origin, attest } = await gateKeep(`gen-pick — batch ${batch}`, [`picked: ${picked.join(', ')}`, opt('note')]);
        G.appendEvent(dir, { event: 'gen-pick', at: at(), by: opt('by', 'human'), origin, batch, picked, note: opt('note') || attest });
        console.log(`gates: gen-pick ${batch} recorded [${origin}] — ${picked.join(', ')}`);
      }, { timeoutMs: lockTimeout() });
      break;
    }

    case 'migrate': {
      await G.withLock(dir, cmd, async () => {
        if (!legacy()) die(fs.existsSync(G.logPath(dir)) ? 'migrate: already on the event log - nothing to do' : 'migrate: no legacy gates[] in timeline.json', 2);
        if (fs.existsSync(G.logPath(dir))) die('migrate: gates.log.jsonl exists AND timeline gates[] present - remove the stale gates[] by hand first');
        const { events, timeline } = G.migrateLegacy(tl);
        for (const e of events) G.appendEvent(dir, e);
        fs.writeFileSync(tlPath, JSON.stringify(timeline, null, 2) + '\n');
        console.log(`gates: migrated ${events.length} legacy ${events.length === 1 ? 'entry' : 'entries'} -> gates.log.jsonl; timeline.json -> v0.3 (gates[] removed)`);
      }, { timeoutMs: lockTimeout() });
      break;
    }

    default:
      die(`unknown command "${cmd}" - ${USAGE}`, 2);
  }
}

try { checkEnv(); await main(); }
catch (e) {
  console.error('gates: ' + (e?.message ?? String(e)));
  // CliError carries a numeric exit code; gates-lib's cliError carries a string
  // FINDING code (lock.busy…) — a string must never become process.exitCode.
  process.exitCode = typeof e?.code === 'number' ? e.code : 1;
}
