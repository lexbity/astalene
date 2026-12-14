#!/usr/bin/env node
// Human-gate runner v4: append-only ledger (gates.log.jsonl) + review packets +
// fsync durability + a coarse project lock.
// A gate is an EVENT, not a state - the request/reject/re-approve trail IS the
// authorship record. Nothing is ever overwritten; state is derived (gates-lib.mjs).
//   astalene gates <project-dir> status
//   astalene gates <project-dir> request <stage>      # agent: build review packet + stage it
//   astalene gates <project-dir> approve <stage> [--packet <name>] [--pick <slug>] [--note "..."]
//       # THE human act - run it in YOUR terminal (tty -> confirm prompt + checklist),
//       # or approve in the desktop manager (--via manager + AST_MANAGER_TOKEN -> origin "manager")
//   astalene gates <project-dir> reject <stage> --note "why" [--packet <name>]
//   astalene gates <project-dir> require <stage>      # chain + pins + board freshness
//   astalene gates <project-dir> pick --batch <id> --picked <id1,id2> [--note]
//   astalene gates <project-dir> migrate              # v1 timeline gates[] -> event log
// All MUTATIONS (request/approve/reject/pick/migrate) hold .astalene-lock and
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
const USAGE = `usage: gates.mjs <project-dir> <status|request|approve|reject|require|pick|migrate> [stage] [--packet name] [--pick slug] [--note "..."] [--attest "..."] [--via manager] [--by name] [--lock-timeout ms]`;
// exceptions, not process.exit: withLock's finally MUST release even on refusal
class CliError extends Error { constructor(code, message) { super(message); this.code = code; } }
const die = (m, code = 1) => { throw new CliError(code, m); };
const at = () => new Date().toISOString().replace(/\..*/, 'Z');
const lockTimeout = () => { const n = +opt('lock-timeout', '120000'); return Number.isFinite(n) && n >= 0 ? n : 120000; };

const dir = path.resolve(dirArg ?? '.');
const tlPath = path.join(dir, 'plan/json/timeline.json');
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

/* ---- provenance: the human-act check (approve / reject / pick) ---- */
const tty = () => !!process.stdin.isTTY && !!process.stdout.isTTY;
const confirm = async q => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return /^y(es)?$/i.test((await rl.question(q)).trim()); } finally { rl.close(); }
};
// Manager channel (origin "manager"): the desktop manager spawns this CLI with
// AST_MANAGER_TOKEN matching its launch-time session token file (0600). Same
// evidence class as tty — a same-user desktop session pressing an explicit
// confirm is not crypto, it raises the cost of lying past honest.
const managerToken = () => {
  const base = process.env.XDG_CONFIG_HOME || path.join(process.env.HOME ?? '', '.config');
  try { return JSON.parse(fs.readFileSync(path.join(base, 'astalene-manager', 'session-token.json'), 'utf8')).token ?? null; }
  catch { return null; }
};
async function gateKeep(label, lines) {
  if (tty()) {
    console.log(label);
    for (const l of lines) console.log('  ' + l);
    if (!(await confirm('Confirm? [y/N] '))) die('aborted - nothing recorded');
    return { origin: 'tty' };
  }
  if (has('via')) {
    if (opt('via') !== 'manager') die(`unknown --via origin "${opt('via')}" - only "manager"`);
    const want = process.env.AST_MANAGER_TOKEN ?? '';
    const have = managerToken();
    if (!want || !have || want !== have)
      die(`${label.split(' ')[0].toLowerCase()}: manager channel refused - AST_MANAGER_TOKEN missing or does not match the manager session (launch the desktop manager, or approve in your terminal)`);
    return { origin: 'manager' };
  }
  const att = (opt('attest') ?? '').trim();
  if (!att)
    die(`${label.split(' ')[0].toLowerCase()}: non-interactive act refused - humans gate. Run this in YOUR terminal (tty), approve in the desktop manager (--via manager), or attest honestly: --attest "what the human said"`);
  return { origin: 'agent-attested', attest: att };
}

/* ---- packets: the review bundle (packet.json hashes everything it names) ---- */
const packetNums = (dir2, s) => fs.existsSync(path.join(dir2, 'plan', 'packets'))
  ? fs.readdirSync(path.join(dir2, 'plan', 'packets')).filter(d => d.startsWith(s + '-'))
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

  if (stage === 'brief') {
    const p = path.join(dir, 'plan/brief.md');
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
    const p = path.join(dir, 'plan/concepts.md');
    if (!fs.existsSync(p)) errors.push('concepts.md missing - write 2-3 mechanisms first');
    else {
      const choices = G.conceptChoices(fs.readFileSync(p, 'utf8'));
      if (choices.length < 2) findings.push('fewer than two concepts found - GATE 1 wants a real choice');
      else findings.push(`pick ONE: ${choices.map(c => `${c.letter} -> --pick ${c.slug}`).join('  |  ')}`);
      const sheet = ['concepts/sheet.jpg', 'concepts/stills/sheet.jpg'].map(f => path.join(dir, f)).find(fs.existsSync);
      if (sheet) artifacts.push({ role: 'concept-sheet', path: path.relative(dir, sheet), hash: G.sha256File(sheet) });
    }
  } else if (stage === 'board') {
    const bx = path.join(dir, 'plan/board.xlsx');
    if (!fs.existsSync(bx) && !fs.existsSync(path.join(dir, 'plan/json/board.json'))) errors.push('no board.xlsx / board.json - plan the film first');
    else if (!fs.existsSync(bx)) findings.push('no board.xlsx (legacy project) - board.json is the only plan record');
    else {
      const c = collectJson('board-import.mjs', [bx, dir, '--check']);
      const errs = c?.env.findings.filter(f => f.severity === 'error').map(f => f.message) ?? [];
      if (!c || c.status) errors.push(`board import check failed:\n${errs.join('\n') || 'board-import --check produced no valid findings envelope'}`);
      const warns = c?.env.findings.filter(f => f.severity === 'warn') ?? [];
      if (warns.length) findings.push(`${warns.length} board warning(s) accepted at import - re-read them:\n${warns.slice(0, 5).map(w => '   ' + w.message).join('\n')}${warns.length > 5 ? '\n   +more' : ''}`);
    }
  } else if (stage === 'look') {
    const draft = path.join(dir, 'finish', 'draft.mp4');
    if (!fs.existsSync(draft)) errors.push('finish/draft.mp4 missing - render one first (astalene draft <dir>)');
  } else if (stage === 'final') {
    const master = path.join(dir, 'finish', 'video.mp4');
    if (!fs.existsSync(master)) errors.push('finish/video.mp4 missing - master first');
    if (st.look.state !== 'approve') errors.push('look is not approved - final requires the chain');
    else {
      const v = G.verifyPins(dir, st.look.lastApprove.pins);
      if (!v.ok) errors.push(`look pins drifted (${v.drift.map(p => p.role).join(', ')}) - re-gate look before final`);
      else findings.push('look pins unchanged - you are approving encode + audio of the reviewed look');
    }
  }
  if (errors.length) die(`request ${stage} refused:\n  - ${errors.join('\n  - ')}`);

  // numbered packet dir; artifact writes happen from here on
  const n = (packetNums(dir, stage).length ? Math.max(...packetNums(dir, stage)) : 0) + 1;
  const name = `${stage}-${String(n).padStart(3, '0')}`;
  const pktDir = path.join(dir, 'plan', 'packets', name);
  fs.mkdirSync(pktDir, { recursive: true });
  const keep = f => { try { f(); } catch (e) { findings.push(`(${f.toString().slice(0, 24)}... failed: ${e.message.split('\n')[0]})`); } };

  if (stage === 'look') {
    const draft = path.join(dir, 'finish', 'draft.mp4');
    const qm = collectJson('qc-motion.mjs', [draft]);
    const lows = qm?.env.findings.filter(f => f.code === 'motion.low-window').map(f => f.message.trim()) ?? [];
    if (lows.length) findings.push(`qc-motion flags ${lows.length} near-static window(s): ${lows.slice(0, 3).join(' | ')}${lows.length > 3 ? ' +more' : ''} - the board should name each as 'hold'`);
    if (!qm || qm.status) findings.push('(qc-motion could not run - review motion by eye)');
    keep(() => {
      const cs = runNode('contact-sheet.mjs', [draft, path.join(pktDir, 'sheet.jpg'), '--frames', '12']);
      if (cs.status) throw new Error('contact sheet failed - review the draft directly');
      artifacts.push({ role: 'sheet', path: `plan/packets/${name}/sheet.jpg`, hash: G.sha256File(path.join(pktDir, 'sheet.jpg')) });
    });
    const prev = G.prevPacket(events, stage, name);
    const prevSheet = prev && fs.existsSync(path.join(dir, 'plan', 'packets', prev, 'sheet.jpg'))
      ? path.join(dir, 'plan', 'packets', prev, 'sheet.jpg') : null;
    if (prevSheet) keep(() => {
      const d = runFF(['-i', prevSheet, '-i', path.join(pktDir, 'sheet.jpg'),
        '-filter_complex', '[0:v]scale=640:-2[a];[1:v]scale=640:-2[b];[a][b]hstack',
        '-frames:v', '1', path.join(pktDir, 'diff.jpg')]);
      if (d.status) throw new Error('diff render failed');
      artifacts.push({ role: 'diff', path: `plan/packets/${name}/diff.jpg`, hash: G.sha256File(path.join(pktDir, 'diff.jpg')) });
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
    const master = path.join(dir, 'finish', 'video.mp4');
    keep(() => {
      const pr = collectJson('probe.mjs', [master]);
      const report = pr?.env.report;
      if (!report) throw new Error('probe --json produced no report');
      fs.writeFileSync(path.join(pktDir, 'probe.json'), JSON.stringify(report, null, 2) + '\n');
      artifacts.push({ role: 'probe', path: `plan/packets/${name}/probe.json`, hash: G.sha256File(path.join(pktDir, 'probe.json')) });
      findings.push(`probe: ${report.width}x${report.height}@${report.fps} ${report.duration}s, ${report.lufs != null ? report.lufs + ' LUFS' : 'no audio'}, tp ${report.true_peak ?? 'n/a'}, faststart ${report.faststart ? 'yes' : 'NO'}`);
    });
    // S9: assembly evidence is a DERIVED packet finding (data, never stdout scraping).
    // A red/missing report is visible as an error checklist item the human must
    // disposition - it does not silently stage a "clean" final.
    const ae = collectJson('filmcraft-assemble.mjs', [dir, 'check']);
    if (ae?.env) {
      for (const f of ae.env.findings) findings.push(
        `${f.severity === 'error' ? 'ERROR' : f.severity === 'warn' ? 'WARN' : 'assemble'}: ${f.code} — ${f.message} → ${f.fix}`);
      findings.push(`assemble check: ${ae.env.verdict ?? (ae.status ? 'red' : 'green')} (report ⊨ plan)`);
    } else findings.push(`ERROR: assemble check could not run - verify: astalene assemble ${dirArg} check`);
  }

  const checklist = G.buildChecklist(stage, findings);
  // S10/FR-12: genre-pack EVALS rubric lines join the packet as kind=rubric.
  // Skills are read-only inputs — the engine never writes into skills/.
  for (const r of G.rubricFor(G.packOf(tl))) checklist.push(r);
  // Teaching primer (skills/teach/gates/<stage>.md): stages as a hash-verified
  // packet artifact and prints inside the reminder block — the human meets the
  // craft jargon at the decision that uses it. Absent primer stages nothing.
  const primer = G.primerFor(stage);
  if (primer) {
    keep(() => {
      fs.writeFileSync(path.join(pktDir, 'primer.md'), primer);
      artifacts.push({ role: 'primer', path: `plan/packets/${name}/primer.md`, hash: G.sha256File(path.join(pktDir, 'primer.md')) });
    });
  }
  const packetJson = {
    tool: 'astalene-gates', stage, n, name, built_at: at(),
    contents: artifacts, checklist, pins,
  };
  fs.writeFileSync(path.join(pktDir, 'packet.json'), JSON.stringify(packetJson, null, 2) + '\n');
  const packetHash = G.sha256File(path.join(pktDir, 'packet.json'));
  G.appendEvent(dir, { event: 'request', stage, at: at(), by: opt('by', 'agent'), packet: name, packet_hash: packetHash, note: opt('note') });
  console.log(`request: staged ${name} for ${stage} (${pins.length} pins, ${artifacts.length} packet artifacts)`);

  // the reminder is structurally unavoidable: it rides the output the agent relays
  console.log('\nForward to the human:');
  console.log('─'.repeat(64));
  console.log(`GATE ${stage} — packet ${name}`);
  if (primer) console.log(`\n${primer.trimEnd()}\n`);
  packetJson.checklist.forEach((c, i) =>
    console.log(`  ${i + 1}. ${c.item.replace(/\n/g, '\n      ')}${c.kind === 'doctrine' ? '   [check]' : ''}`));
  console.log(`Approve in YOUR terminal:  astalene gates ${dirArg} approve ${stage} --packet ${name}${stage === 'concept' ? ' --pick <slug>' : ''}`);
  console.log('─'.repeat(64));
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
      console.log(`gates: ${tl.project ?? dirArg} — ledger ${migrated() ? 'plan/json/gates.log.jsonl' : '(empty, all pending)'}`);
      const mark = { approve: '✓', reject: '✗', request: '▸', pending: '·' };
      for (const s of G.STAGES) {
        const g = st[s];
        const bits = [
          g.state === 'request' ? `staged ${g.packet} - awaiting human` : g.state,
          g.approvedAt ?? '', g.by ? `${g.by}·${g.origin}` : '',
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
        const pjPath = path.join(dir, 'plan', 'packets', name, 'packet.json');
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
          const choices = G.conceptChoices(fs.readFileSync(path.join(dir, 'plan/concepts.md'), 'utf8'));
          if (choices.length && !choices.some(c => c.slug === pick))
            die(`approve concept: --pick ${pick} is not one of: ${choices.map(c => c.slug).join(', ')}`);
        }

        const { origin, attest } = await gateKeep(`GATE ${stage} — approving packet ${name}`, [
          `packet: ${pjPath}`,
          ...(pj.pins ?? []).map(p => `pins ${p.role} = ${p.path} @ ${String(p.hash).slice(0, 12)}`),
          ...(pj.checklist ?? []).filter(c => c.kind === 'derived').slice(0, 6).map(c => '• ' + c.item.split('\n')[0]),
          'full checklist lives in packet.json - check it before confirming',
        ]);
        G.appendEvent(dir, {
          event: 'approve', stage, at: at(), by: opt('by', 'human'), origin,
          packet: name, packet_hash: packetHash, pins: pj.pins,
          ...(pick ? { pick } : {}),
          note: opt('note') || attest || '',
        });
        console.log(`gates: ${stage} APPROVED — ${name} pinned (${pj.pins?.length ?? 0} pins) [${origin}]${opt('note') ? ' — ' + opt('note') : ''}`);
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
        if (s === 'board' && fs.existsSync(path.join(dir, 'plan/board.xlsx'))) {
          const c = collectJson('board-import.mjs', [path.join(dir, 'plan/board.xlsx'), dir, '--check']);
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
