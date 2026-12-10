#!/usr/bin/env node
// astalene dispatcher. Commands take a project dir (or page) as first arg.
// Backend is read from timeline.json `backend` ("hyperframes" default | "seek") —
// one IR, two backends; the QC layer (probe/sheet/gates) is backend-agnostic.
//   astalene new <slug> [--backend hyperframes|seek] [--aspect 16:9] [--fps 30] [--duration 16]
//   astalene lint <project-dir>          hyperframes structural gate (backend: hyperframes)
//   astalene check <project-dir>         determinism gate (backend: seek)
//   astalene stills <dir> [times...]     keyframe stills + sheet (backend: seek)
//   astalene draft <dir>                 backend draft render + motion sheet (review loop)
//   astalene master <dir>                GATED master render + probe + final sheet
//   (human gate review = play out/draft.mp4 in any player; sheets are the agent's eyes)
//   astalene probe <dir|file> [--expect ...]
//   astalene sheet <file-or-dir>
//   astalene gates <dir> <status|request|approve|reject|require|pick|verdict|migrate> [stage]
//                                            human gate ledger (append-only events + packets)
//   astalene plan <dir>                  filmcraft assembly plan
//   astalene qc <dir> [video.mp4]        post-assembly QC (probe + motion + sheet)
//   astalene status <dir> [--json]       consolidated gates + findings ladder (S1 v1)
//   astalene style <dir> lint|render     style pack: house rules / MOTION.md (S7)
//   astalene compile <dir> [--verify] [--force] [--dry-run]   board -> scaffolds (S8)
//   astalene assemble <dir> plan|check [--dry-run] [--json]  filmcraft plan/evidence (S9)
//   astalene edit <dir> resolve|check [--json]               word-anchored trims (S9)
//   astalene cues <dir> resolve|verify|check           cue contract (S3)
//   astalene critic <dir> <stage>           fresh-critic evidence (S4)
//   astalene migrate <dir>              IR 0.3->0.4 (idempotent)
//   astalene setup [--dry-run] [--only]  automatic layer: npm ci, chromium, numpy
//                                            (system packages stay advisory - see doctor)
//   astalene workspace <dir> [--agent id ...] [--filmcraft-cmd CMD] [--filmcraft-url URL] [--project slug] [--force]
//                                            agent-ready workspace (zcode, claude-code, opencode)
//   astalene agents [--json]             coding-agent support status (registry: config/agents.mjs)
//   astalene doctor [--json]             environment check (the dependency graph)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as G from '../engine/gates-lib.mjs';
import * as F from '../engine/findings.mjs';
import { sh } from '../engine/ff.mjs';
import { buildPlan, executePlan, backfillScenePaths } from '../engine/plan-build.mjs';

const ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'engine');
const ROOT = path.dirname(ENGINE);
const HF = path.join(ROOT, 'node_modules', '.bin', 'hyperframes');
const die = m => { console.error('astalene: ' + m); process.exit(2); };
const runCode = (script, args) => { const r = spawnSync('node', [path.join(ENGINE, script), ...args], { stdio: 'inherit' }); return r.status ?? 1; };
const run = (script, args) => process.exit(runCode(script, args));
const hf = (args, opts = {}) => {
  const r = spawnSync(HF, args, { stdio: 'inherit', cwd: opts.cwd });
  return r.status ?? 1;
};

const [cmd, target, ...rest] = process.argv.slice(2);
const tl = dir => { const p = path.resolve(dir, 'timeline.json'); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const backendOf = dir => tl(dir)?.backend ?? 'hyperframes';
const pageOf = dir => path.join(path.resolve(dir), tl(dir)?.source?.page ?? 'index.html');

/* ---- status collector: instruments as DATA, never stdout scraping (D2) ----
   tools: [{name, args}]. Each tool runs with --json; its envelope is schema-
   validated before any finding reaches the status view. A PATH override
   `vc-<name>` lets tests (and operators) substitute a tool honestly. */
const STATUS_SCRIPTS = { probe: 'probe.mjs', 'qc-motion': 'qc-motion.mjs', 'board-import': 'board-import.mjs', 'style-lint': 'style-lint.mjs' };
function toolCommand(name) {
  const alias = `vc-${name}`;
  const hit = (process.env.PATH ?? '').split(path.delimiter)
    .map(b => path.join(b, alias))
    .find(p => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } });
  return hit ? [hit, []] : [process.execPath, [path.join(ENGINE, STATUS_SCRIPTS[name])]];
}
function collectFindings(dir, tools) {
  const findings = [];
  for (const t of tools) {
    const [cmd, pre] = toolCommand(t.name);
    const r = sh(cmd, [...pre, ...t.args, '--json']);
    let env;
    try { env = JSON.parse(r.stdout); } catch { die(`status.invalid-envelope: ${t.name}: stdout is not a JSON envelope`); }
    const v = F.validateEnvelope(env);
    if (!v.ok) die(`status.invalid-envelope: ${t.name}: ${v.errors.join('; ')}`);
    findings.push(...env.findings);
  }
  return findings;
}
const lockMs = () => {
  const i = rest.indexOf('--lock-timeout');
  const n = +(i >= 0 ? rest[i + 1] : 120000);
  return Number.isFinite(n) && n >= 0 ? n : 120000;
};
function cuesSummary(dir, t) {
  const p = path.join(dir, t.audio?.cues_ref ?? 'cues.json');
  if (!fs.existsSync(p)) return null;
  const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
  const results = doc.enrichment?.verify?.results ?? [];
  return {
    n: (doc.cues ?? []).length,
    verified: results.filter(r => r.ok === true).length,
    miss: results.filter(r => r.ok === false).length,
    manual: results.filter(r => r.verify === 'manual').length,
    grid: doc.grid?.kind ?? null,
  };
}
// Q17: adoption gaps are INFO findings, never invalidations of shipped work.
function adoptionFindings(dir, t) {
  const out = [];
  if (+t.version < 0.4) out.push(F.finding('status.adoption-ir', 'info',
    `IR is ${t.version} - v0.4 cues/style features need migrate`, 'run: astalene migrate <dir>'));
  const cp = path.join(dir, t.audio?.cues_ref ?? 'cues.json');
  if (!fs.existsSync(cp) && (t.audio?.sfx?.length ?? 0) > 0)
    out.push(F.finding('status.adoption-cues', 'info',
      `no ${t.audio?.cues_ref ?? 'cues.json'} while ${t.audio.sfx.length} audio cue(s) are declared`,
      'run: astalene board <dir> to generate cues.json from the sound sheet'));
  const pd = path.join(dir, 'packets');
  if (fs.existsSync(pd)) {
    const lacking = fs.readdirSync(pd).filter(d => /^(look|final)-\d+$/.test(d)
      && !fs.existsSync(path.join(pd, d, 'evidence.json')));
    if (lacking.length) out.push(F.finding('status.adoption-evidence', 'info',
      `${lacking.length} look/final packet(s) have no evidence.json`, 'run the critic protocol before re-requesting'));
  }
  return out;
}
function statusTools(dir) {
  const tools = [];
  const bx = path.join(dir, 'board.xlsx');
  if (fs.existsSync(bx)) tools.push({ name: 'board-import', args: [bx, dir, '--check'] });
  const video = ['out/video.mp4', 'out/draft.mp4'].map(p => path.join(dir, p)).find(fs.existsSync);
  if (video) {
    tools.push({ name: 'probe', args: [video] });
    tools.push({ name: 'qc-motion', args: [video] });
  }
  // style-lint is summarized separately (below): its ASK-ME errors are an
  // adoption gap on fresh projects, not a failure of the status command.
  return tools;
}
/* ---- S10: consolidated view sections (read-only, no MCP, no writes) ---- */
function criticStatus(dir, stage) {
  const p = path.join(dir, 'out', `critic-evidence.${stage}.json`);
  if (!fs.existsSync(p)) return { stage, state: 'missing' };
  let env;
  try { env = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return { stage, state: 'invalid' }; }
  if (!F.validateEnvelope(env).ok) return { stage, state: 'invalid' };
  const cur = G.evidenceInputs(dir, stage);
  const same = env.inputs?.master_sha256 === cur.master_sha256
    && env.inputs?.board_sha256 === cur.board_sha256
    && F.canonicalJson(env.inputs?.pages ?? []) === F.canonicalJson(cur.pages);
  return { stage, state: same ? 'fresh' : 'stale' };
}
function assemblyStatus(dir) {
  const rp = path.join(dir, 'out', 'assemble-report.json');
  if (!fs.existsSync(rp)) return { state: 'missing' };
  const r = JSON.parse(fs.readFileSync(rp, 'utf8'));
  return { state: 'present', verdict: r.verdict ?? 'red', steps: (r.steps ?? []).length };
}
function netStatus(dir) {
  const root = path.join(dir, 'net');
  if (!fs.existsSync(root)) return { records: 0, incomplete: 0 };
  let records = 0, incomplete = 0;
  for (const d of fs.readdirSync(root)) {
    const p = path.join(root, d);
    if (!fs.statSync(p).isDirectory()) continue;
    if (fs.existsSync(path.join(p, 'manifest.json'))) records++;
    if (fs.existsSync(path.join(p, '.incomplete'))) incomplete++;
  }
  return { records, incomplete };
}
// S5: print the plan (execute nothing). --json gives the machine-readable Plan v3.
function printPlan(plan, json) {
  if (json) { console.log(JSON.stringify(plan, null, 2)); return; }
  console.log(`plan: ${plan.project} mode=${plan.mode} ir_hash=${String(plan.ir_hash).slice(0, 12)} net=${plan.net}`);
  console.log(`  gates: ${plan.gates.would_block.length ? 'would-block ' + plan.gates.would_block.join('; ') : 'clear'} (approved ${plan.gates.approved.join(', ') || 'none'})`);
  console.log(`  est: ${plan.est.renders} render(s), ~${plan.est.wall_s_est}s wall (estimate, not a promise)`);
  plan.steps.forEach((s, i) => console.log(`  ${String(i + 1).padStart(2)}. ${s.id.padEnd(30)} ${s.tool.padEnd(8)} ${s.argv.join(' ')}`));
}
const flagVal = (name, d) => { const i = rest.indexOf('--' + name); return i >= 0 ? rest[i + 1] : d; };

switch (cmd) {
  case 'new': case 'init': run('init.mjs', process.argv.slice(3)); break;
  case 'setup': run('setup.mjs', process.argv.slice(3)); break;
  case 'workspace': run('workspace.mjs', process.argv.slice(3)); break;
  case 'agents': run('agents.mjs', process.argv.slice(3)); break;
  case 'library': run('library.mjs', process.argv.slice(3)); break;
  case 'doctor': {
    const r = spawnSync('node', [path.join(ROOT, 'config', 'env-doctor.mjs'), ...process.argv.slice(3)], { stdio: 'inherit' });
    process.exit(r.status ?? 1);
    break;
  }
  case 'gates': {
    if (!target) die('gates <project-dir> <status|request|approve|reject|require|pick|migrate> [stage]');
    run('gates.mjs', [target, ...rest]);
    break;
  }
  case 'plan': {
    // S5: `plan` is the dry-run alias; --mode also works for assemble plans
    if (!target) die('plan <project-dir> [--mode draft|master|assemble] [--json] [--dry-run]');
    const mode = flagVal('mode', 'master');
    if (!['draft', 'master', 'assemble'].includes(mode)) die(`plan: mode must be draft|master|assemble (got ${mode})`);
    const plan = buildPlan(path.resolve(target), mode, { netMode: flagVal('net', 'off') });
    printPlan(plan, rest.includes('--json'));
    process.exitCode = 0;
    break;
  }
  case 'board': {
    // spreadsheet -> board.json. Usage: astalene board <project-dir> [file.xlsx|csv]
    if (!target) die('board <project-dir> [board.xlsx|board.csv]');
    const file = rest.find(a => !a.startsWith('--')) ?? path.join(target, 'board.xlsx');
    if (!fs.existsSync(file)) die(`board: no spreadsheet at ${file} (edit board.xlsx in Excel/LibreOffice, or pass a path)`);
    run('board-import.mjs', [file, target, ...rest.filter(a => a.startsWith('--'))]);
    break;
  }
  case 'check': {
    if (!target) die('check <project-dir>');
    if (backendOf(target) !== 'seek') die(`check is the seek-backend gate; for hyperframes projects use: astalene lint ${target}`);
    run('check.mjs', [pageOf(target)]);
    break;
  }
  case 'lint': {
    if (!target) die('lint <project-dir>');
    if (!fs.existsSync(HF)) die('hyperframes CLI not installed (npm i -D hyperframes)');
    process.exit(hf(['lint'], { cwd: path.resolve(target) }));
    break;
  }
  case 'stills': {
    if (!target) die('stills <project-dir> [t1 t2-t3 ...]');
    if (backendOf(target) !== 'seek') die('stills is seek-backend; for hyperframes projects render a draft and sheet it');
    run('stills.mjs', [pageOf(target), path.join(target, 'stills'), ...rest]);
    break;
  }
  case 'sheet': run('contact-sheet.mjs', target ? [target, ...rest] : process.argv.slice(3)); break;
  case 'probe': run('probe.mjs', target ? [target, ...rest] : process.argv.slice(3)); break;
  case 'cues': {
    if (!target) die('cues <project-dir> <resolve|verify|check> [--json] [--force] [--dry-run]');
    const sub = rest.find(a => !a.startsWith('--'));
    if (!['resolve', 'verify', 'check'].includes(sub ?? '')) die('cues <project-dir> <resolve|verify|check>');
    const args = [target, ...rest];
    if (['resolve', 'verify'].includes(sub))
      await G.withLock(path.resolve(target), `cues ${sub}`, async () => { process.exitCode = runCode('cues.mjs', args); }, { timeoutMs: lockMs() });
    else process.exit(runCode('cues.mjs', args));
    break;
  }
  case 'critic': {
    if (!target || !rest[0] || rest[0].startsWith('--')) die('critic <project-dir> <stage> [--master f] [--json] [--force]');
    const args = [target, ...rest];
    await G.withLock(path.resolve(target), `critic ${rest[0]}`, async () => {
      process.exitCode = runCode('critic.mjs', args);
    }, { timeoutMs: lockMs() });
    break;
  }
  case 'assemble': {
    // S9: plan/check only - the agent executes over filmcraft MCP, never the engine.
    if (!target) die('assemble <project-dir> <plan|check> [--dry-run] [--json]');
    const sub = rest.find(a => !a.startsWith('--'));
    if (!['plan', 'check'].includes(sub ?? '')) die('assemble <project-dir> <plan|check> [--dry-run] [--json]');
    const flags = rest.filter(a => a !== sub);
    if (sub === 'plan' && flags.includes('--dry-run')) run('filmcraft-assemble.mjs', [target, sub, ...flags]);
    else if (sub === 'plan') await G.withLock(path.resolve(target), 'assemble plan', async () => {
      process.exitCode = runCode('filmcraft-assemble.mjs', [target, sub, ...flags]);
    }, { timeoutMs: lockMs() });
    else run('filmcraft-assemble.mjs', [target, sub, ...flags]);
    break;
  }
  case 'edit': {
    // S9: word-anchored trims; resolve mutates edit-resolved.json, check is read-only.
    if (!target) die('edit <project-dir> <resolve|check> [--json] [--force]');
    const sub = rest.find(a => !a.startsWith('--'));
    if (!['resolve', 'check'].includes(sub ?? '')) die('edit <project-dir> <resolve|check> [--json] [--force]');
    const flags = rest.filter(a => a !== sub);
    if (sub === 'resolve') await G.withLock(path.resolve(target), 'edit resolve', async () => {
      process.exitCode = runCode('edit-resolve.mjs', [target, sub, ...flags]);
    }, { timeoutMs: lockMs() });
    else run('edit-resolve.mjs', [target, sub, ...flags]);
    break;
  }
  case 'compile': {
    // S8: board -> scene scaffolds + manifest + IR merge; read-only modes skip the lock.
    if (!target) die('compile <project-dir> [--verify] [--force] [--dry-run] [--json]');
    const flags = rest.filter(a => a.startsWith('--'));
    const readonly = flags.includes('--verify') || flags.includes('--dry-run');
    if (readonly) run('compile.mjs', [target, ...flags]);
    else await G.withLock(path.resolve(target), 'compile', async () => {
      process.exitCode = runCode('compile.mjs', [target, ...flags]);
    }, { timeoutMs: lockMs() });
    break;
  }
  case 'style': {
    // S7: canonical style is JSON; lint reads it, render emits the human MD,
    // adopt copies a library brand into the project (brand library, provenance).
    if (!target) die('style <project-dir> <lint|render|adopt> [--json]');
    const sub = rest.find(a => !a.startsWith('--'));
    if (!['lint', 'render', 'adopt'].includes(sub ?? '')) die('style <project-dir> <lint|render|adopt> [--json]');
    const flags = rest.filter(a => a !== sub);
    run(sub === 'lint' ? 'style-lint.mjs' : sub === 'render' ? 'style-render.mjs' : 'style-adopt.mjs', [target, ...flags]);
    break;
  }
  case 'brand': {
    // brand library: init/list; adoption lives under `style adopt` (it acts on a project)
    run('brand.mjs', [target, ...rest].filter(a => a !== undefined));
    break;
  }
  case 'migrate': {
    if (!target) die('migrate <project-dir>');
    await G.withLock(path.resolve(target), 'migrate', async () => {
      const clean = rest.filter((a, i) => a !== '--lock-timeout' && rest[i - 1] !== '--lock-timeout');
      process.exitCode = runCode('cues.mjs', [target, 'migrate', '--ir', ...clean]);
    }, { timeoutMs: lockMs() });
    break;
  }
  case 'status': {
    if (!target) die('status <project-dir> [--json]');
    const dir = path.resolve(target);
    const tlPath = path.join(dir, 'timeline.json');
    if (!fs.existsSync(tlPath)) die(`status: no timeline.json in ${target}`);
    const t = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
    const project = t.project ?? path.basename(dir);
    const events = fs.existsSync(G.logPath(dir)) ? G.readLog(dir) : [];
    const st = G.derive(events);
    const findings = collectFindings(dir, statusTools(dir));
    const cues = cuesSummary(dir, t);
    const gateFindings = G.STAGES.map(s => F.finding('status.gate', 'info',
      `${s}: ${st[s].state === 'request' ? `staged ${st[s].packet} - awaiting human` : st[s].state}${st[s].approvedAt ? ' ' + st[s].approvedAt : ''}`,
      'see: astalene gates <dir> status', { at: s, evidence: {
        state: st[s].state, packet: st[s].packet, by: st[s].by, origin: st[s].origin,
        verdict: st[s].lastVerdict?.decision ?? null,
        verdict_override: st[s].verdictOverride?.note ?? null,
      } }));
    // S10/FR-13 fixed section order: gates -> cues -> critic -> style -> assembly
    // -> net -> packs -> adoption. All sections are data in --json envelopes.
    const critic = ['look', 'final'].map(s => criticStatus(dir, s));
    const styleF = collectFindings(dir, [{ name: 'style-lint', args: [dir] }]);
    const style = { errors: styleF.filter(f => f.severity === 'error').length,
      warns: styleF.filter(f => f.severity === 'warn').length,
      waived: styleF.filter(f => f.evidence?.waived_by).length };
    const assembly = assemblyStatus(dir);
    const net = netStatus(dir);
    const pack = G.packOf(t), packDoc = G.packStatus(pack), packRubric = G.rubricFor(pack);
    const packMissing = !!pack && !packDoc;
    const sectionFindings = [
      ...gateFindings,
      ...(cues ? [F.finding('status.cues', 'info',
        `cues: ${cues.n} cues · ${cues.verified} verified · ${cues.miss} miss · ${cues.manual} manual`,
        'run: astalene cues <dir> verify for acoustic cue offsets', { evidence: { ...cues } })] : []),
      ...critic.map(c => F.finding('status.critic', c.state === 'stale' ? 'warn' : 'info',
        `critic ${c.stage}: ${c.state}`, c.state === 'fresh' ? 'none needed' : `run: astalene critic ${dir} ${c.stage}`,
        { at: c.stage, evidence: c })),
      F.finding('status.style', 'info', `style: ${style.errors} error(s), ${style.warns} warn(s), ${style.waived} waived`,
        'run: astalene style <dir> lint --json', { evidence: style }),
      F.finding('status.assembly', 'info',
        `assembly: ${assembly.state === 'missing' ? 'no report' : `${assembly.verdict} (${assembly.steps} steps)`}`,
        assembly.state === 'missing' ? 'execute the filmcraft plan, write out/assemble-report.json' : 'none needed',
        { evidence: assembly }),
      F.finding('status.net', 'info', `net: ${net.records} record(s), ${net.incomplete} incomplete`,
        net.incomplete ? 'a crashed record blocks replay; re-record cleanly' : 'none needed', { evidence: net }),
      F.finding('status.pack', 'info',
        `pack: ${pack ?? 'none'} (${packDoc?.status ?? 'missing'}), ${packRubric.length} rubric item(s)`,
        'none needed', { at: pack ?? 'none', evidence: { pack, status: packDoc?.status ?? null, rubric: packRubric.length } }),
      ...(packMissing ? [F.finding('pack.status-missing', 'warn',
        `genre pack ${pack} has no STATUS.json`, `add skills/create/${pack}/STATUS.json`,
        { at: pack, evidence: { pack } })] : []),
      ...adoptionFindings(dir, t),
    ];
    if (rest.includes('--json')) {
      F.emit('status', project, [...sectionFindings, ...findings], { json: true,
        extra: { sections: { gates: gateFindings.length, cues: cues ? 1 : 0, critic,
          style, assembly, net, pack: { name: pack, status: packDoc?.status ?? null, rubric: packRubric.length } } } });
      process.exitCode = F.exitCode(findings);
      break;
    }
    console.log(`status: ${project} — ledger ${events.length ? 'gates.log.jsonl' : '(empty, all pending)'}`);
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
      console.log(`  ⭑ gen-pick ${p.batch}: picked ${[].concat(p.picked ?? []).join(', ')} [${p.origin}]`);
    if (cues) console.log(`  cues: ${cues.n} cues · ${cues.verified} verified · ${cues.miss} miss · ${cues.manual} manual (${cues.grid})`);
    else console.log('  cues: none');
    for (const c of critic) console.log(`  critic: ${c.stage} ${c.state}`);
    console.log(`  style: ${style.errors} error(s), ${style.warns} warn(s), ${style.waived} waived`);
    console.log(`  assembly: ${assembly.state === 'missing' ? 'no report' : `${assembly.verdict} (${assembly.steps} steps)`}`);
    console.log(`  net: ${net.records} record(s), ${net.incomplete} incomplete`);
    console.log(`  pack: ${pack ?? 'none'} (${packDoc?.status ?? 'missing'}), ${packRubric.length} rubric item(s)`);
    for (const f of sectionFindings.filter(x => x.code.startsWith('status.adoption-')))
      console.log(`  adoption: ${f.code}: ${f.message}`);
    if (findings.length) F.emit('status', project, findings, { json: false });
    else console.log('  findings: none (clean)');
    process.exitCode = F.exitCode(findings);
    break;
  }
  case 'qc': {
    // post-assembly QC for filmcraft-exported masters: spec gate + motion density + sheet
    if (!target) die('qc <project-dir> [video.mp4]');
    const tq = tl(target) ?? die(`qc: no timeline.json in ${target}`);
    const fq = tq.format ?? {};
    const v = path.resolve(target, rest[0] ?? (tq.outputs?.find(o => o.kind === 'mp4')?.path ?? 'out/video.mp4'));
    const hasAudio = !!tq.audio?.mix && fs.existsSync(path.resolve(target, tq.audio.mix));
    const p = spawnSync('node', [path.join(ENGINE, 'probe.mjs'), v, '--expect',
      `width:${fq.width ?? 1920},height:${fq.height ?? 1080},fps:${fq.fps ?? 30},faststart:yes${hasAudio ? ',audio:yes,lufs:-14' : ''}`], { stdio: 'inherit' });
    if (p.status) process.exit(p.status);
    const qm = spawnSync('node', [path.join(ENGINE, 'qc-motion.mjs'), v], { stdio: 'inherit' });
    if (qm.status) process.exit(qm.status);
    run('contact-sheet.mjs', [v, '--frames', '12']);
    break;
  }

  case 'draft': case 'master': {
    // S5: plan/execute split. Dry-run prints the Plan JSON (or a human table)
    // and executes NOTHING; execution walks exactly those steps and logs them.
    if (!target) die(`${cmd} <project-dir>`);
    const dir = path.resolve(target);
    if (!fs.existsSync(path.join(dir, 'timeline.json'))) die(`${cmd}: no timeline.json in ${target}`);
    const mode = cmd === 'draft' ? 'draft' : 'master';
    const netMode = flagVal('net', rest.includes('--record') ? 'record' : rest.includes('--replay') ? 'replay' : 'off');
    const plan = buildPlan(dir, mode, { netMode });
    if (rest.includes('--dry-run')) {
      printPlan(plan, rest.includes('--json'));
      process.exitCode = 0;
      break;
    }
    // gate pre-flight: fail before spend, never after (in-memory chainGaps + verifyPins)
    if (mode === 'master' && plan.gates.would_block.length)
      die(`plan: gates.would-block: ${plan.gates.would_block.join('; ')} - approve the chain before rendering`);
    await G.withLock(dir, cmd, async () => {
      backfillScenePaths(dir); // D3: IR mutations owned by plan-build, execute-only
      const r = executePlan(dir, plan);
      for (const f of r.findings) console.error(`astalene: ${f.message} [${f.code}] → ${f.fix}`);
      process.exitCode = r.code;
    }, { timeoutMs: lockMs() });
    break;
  }
  default:
    die(`unknown command "${cmd ?? ''}" - new | lint | check | stills | draft | master | probe | sheet | qc | gates | plan | board | status | cues | critic | style | compile | assemble | edit | migrate | setup | workspace | agents | doctor`); // gates subcommands: status|request|approve|reject|require|pick|verdict|migrate
}
