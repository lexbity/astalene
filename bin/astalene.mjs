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
//   astalene cues <dir> resolve|verify|check|migrate   cue contract (S3)
//   astalene critic <dir> <stage>           fresh-critic evidence (S4)
//   astalene migrate <dir>              IR 0.3->0.4 + cues migrate (idempotent)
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
const absPath = (dir, p) => (path.isAbsolute(p) ? p : path.join(path.resolve(dir), p));

/* ---- status collector: instruments as DATA, never stdout scraping (D2) ----
   tools: [{name, args}]. Each tool runs with --json; its envelope is schema-
   validated before any finding reaches the status view. A PATH override
   `vc-<name>` lets tests (and operators) substitute a tool honestly. */
const STATUS_SCRIPTS = { probe: 'probe.mjs', 'qc-motion': 'qc-motion.mjs', 'board-import': 'board-import.mjs' };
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
  let legacyCues = 0;
  try { legacyCues = JSON.parse(fs.readFileSync(path.join(dir, 'board.json'), 'utf8')).audio_cues?.length ?? 0; } catch { /* none */ }
  if (!fs.existsSync(cp) && ((t.audio?.sfx?.length ?? 0) > 0 || legacyCues > 0))
    out.push(F.finding('status.adoption-cues', 'info',
      `no ${t.audio?.cues_ref ?? 'cues.json'} while ${t.audio?.sfx?.length ?? legacyCues} audio cue(s) are declared`,
      'run: astalene cues <dir> migrate (offered, never forced)'));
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
  return tools;
}
// concat scenes[] (per-scene intermediates, trims respected) into outPath with the concat gate
function assembleScenes(dir, t, mode, outPath) {
  const scenes = t.scenes ?? [];
  const listFile = path.join(dir, 'out', `.concat-${mode}.txt`);
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  fs.writeFileSync(listFile, scenes.map(s => `file '${absPath(dir, s.path).replace(/'/g, "'\\''")}'\n`).join(''));
  const enc = mode === 'draft'
    ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23']
    : ['-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-tune', 'animation',
       '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', '-color_range', 'tv'];
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
    ...enc, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4', outPath], { stdio: 'inherit' });
  fs.unlinkSync(listFile);
  if (r.status) process.exit(r.status);
  const expect = scenes.reduce((a, s) => {
    let d = 0;
    if (s.in !== undefined && s.out !== undefined) d = s.out - s.in;
    else {
      const pj = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', absPath(dir, s.path)], { encoding: 'utf8' });
      d = +JSON.parse(pj.stdout).format?.duration || 0;
    }
    return a + d;
  }, 0);
  if (expect) {
    const pj = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', outPath], { encoding: 'utf8' });
    const got = +JSON.parse(pj.stdout).format?.duration;
    const fps = typeof t.format?.fps === 'string' && t.format.fps.includes('/') ? +t.format.fps.split('/')[0] / +t.format.fps.split('/')[1] : (+t.format?.fps || 30);
    const tolV = 1.5 / fps;
    if (Math.abs(got - expect) > tolV) die(`concat gate: duration ${got?.toFixed(3)}s, expected ${expect.toFixed(3)}s (+/-${tolV.toFixed(3)}s) - scene trims don't match the intermediates`);
    console.log(`concat gate: ${got?.toFixed(3)}s vs expected ${expect.toFixed(3)}s OK`);
  }
}

switch (cmd) {
  case 'new': case 'init': run('init.mjs', process.argv.slice(3)); break;
  case 'setup': run('setup.mjs', process.argv.slice(3)); break;
  case 'workspace': run('workspace.mjs', process.argv.slice(3)); break;
  case 'agents': run('agents.mjs', process.argv.slice(3)); break;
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
  case 'plan': run('assemble-plan.mjs', target ? [target, ...rest] : process.argv.slice(3)); break;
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
    if (!target) die('cues <project-dir> <resolve|verify|check|migrate> [--json] [--force] [--dry-run]');
    const sub = rest.find(a => !a.startsWith('--'));
    if (!['resolve', 'verify', 'check', 'migrate'].includes(sub ?? '')) die('cues <project-dir> <resolve|verify|check|migrate>');
    const args = [target, ...rest];
    if (['resolve', 'verify', 'migrate'].includes(sub))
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
    const extraFindings = [
      ...adoptionFindings(dir, t),
      ...(cues ? [F.finding('status.cues', 'info',
        `cues: ${cues.n} cues · ${cues.verified} verified · ${cues.miss} miss · ${cues.manual} manual`,
        'run: astalene cues <dir> verify for acoustic cue offsets',
        { evidence: { ...cues } })] : []),
    ];
    const gateFindings = G.STAGES.map(s => F.finding('status.gate', 'info',
      `${s}: ${st[s].state === 'request' ? `staged ${st[s].packet} - awaiting human` : st[s].state}${st[s].approvedAt ? ' ' + st[s].approvedAt : ''}`,
      'see: astalene gates <dir> status', { at: s, evidence: {
        state: st[s].state, packet: st[s].packet, by: st[s].by, origin: st[s].origin,
        verdict: st[s].lastVerdict?.decision ?? null,
        verdict_override: st[s].verdictOverride?.note ?? null,
      } }));
    if (rest.includes('--json')) {
      F.emit('status', project, [...gateFindings, ...findings, ...extraFindings], { json: true });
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
    const all = [...findings, ...extraFindings.filter(f => f.code !== 'status.cues')];
    if (all.length) F.emit('status', project, all, { json: false });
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
    if (!target) die(`${cmd} <project-dir>`);
    const t = tl(target) ?? die(`${cmd}: no timeline.json in ${target}`);
    const dir = path.resolve(target);
    const fmt = t.format ?? {};
    const outName = cmd === 'draft' ? 'out/draft.mp4' : (t.outputs?.find(o => o.kind === 'mp4')?.path ?? 'out/video.mp4');
    fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
    const outPath = path.resolve(dir, outName);

    const multiScene = (t.scenes ?? []).length > 0 && (t.scenes ?? []).some(s => s.page || s.asset);

    if (multiScene) {
      // multi-scene mode: per-scene folders (any backend per scene, external ComfyUI clips),
      // per-scene sheets, one combined review sheet. MASTER assembly = filmcraft-first:
      // the agent executes assemble-plan over filmcraft MCP, exports via exportMedia
      // (H.264 BT.709 loudnessLufs -14), then runs `astalene qc`.
      const sb = spawnSync('node', [path.join(ENGINE, 'scene-build.mjs'), target, cmd], { stdio: 'inherit' });
      if (sb.status) process.exit(sb.status);
      if (cmd === 'master') {
        const look = spawnSync('node', [path.join(ENGINE, 'gates.mjs'), target, 'require', 'look'], { stdio: 'inherit' });
        if (look.status) process.exit(look.status);
        console.log('astalene: scene masters rendered. MASTER ASSEMBLY = filmcraft-first:');
        console.log('  1. node engine/assemble-plan.mjs ' + target);
        console.log('  2. execute the plan over filmcraft MCP (media_import -> newSequence -> saveAs)');
        console.log('  3. verify review matrix: render_preview at every boundary +/-1 frame');
        console.log('  4. filmcraft file.exportMedia {format: "h264", loudnessLufs: -14} -> ' + outName + ' (BT.709)');
        console.log('  5. node bin/astalene.mjs qc ' + target + '   # probe + motion density + sheet');
        process.exit(0);
      }
      assembleScenes(dir, t, 'draft', path.join(dir, 'out', 'draft.mp4'));
    } else if (backendOf(target) === 'assembly') {
      // Edit genre: same filmcraft-first master; draft concats locally as the cheap preview
      if (!(t.scenes ?? []).length) die('assembly backend requires scenes[] in timeline.json');
      if (cmd === 'master') {
        const look = spawnSync('node', [path.join(ENGINE, 'gates.mjs'), target, 'require', 'look'], { stdio: 'inherit' });
        if (look.status) process.exit(look.status);
        console.log('astalene: edit-genre MASTER assembly = filmcraft (skills/backends/filmcraft):');
        console.log('  assemble-plan -> MCP -> exportMedia h264 BT.709 loudnessLufs -14 -> astalene qc');
        process.exit(0);
      }
      assembleScenes(dir, t, 'draft', path.join(dir, 'out', 'draft.mp4'));
    } else if (backendOf(target) === 'hyperframes') {
      if (!fs.existsSync(HF)) die('hyperframes CLI not installed');
      // structural gate first - render refuses bad structure on principle
      const lint = hf(['lint'], { cwd: dir });
      if (lint) process.exit(lint);
      const args = ['render', '-o', outPath];
      if (cmd === 'draft') args.push('-q', 'draft'); else args.push('-q', 'looks');
      args.push('--fps', String(fmt.fps ?? 30));
      if (rest.length) args.push(...rest);
      const r = hf(args, { cwd: dir });
      if (r) process.exit(r);
    } else {
      // seek backend
      const page = pageOf(target);
      if (cmd === 'draft') {
        const r1 = spawnSync('node', [path.join(ENGINE, 'check.mjs'), page], { stdio: 'inherit' });
        if (r1.status) process.exit(r1.status);
        const r2 = spawnSync('node', [path.join(ENGINE, 'seek-render.mjs'), page, outPath, '--fast',
          ...(fmt.fps ? ['--fps', String(fmt.fps)] : []), ...(fmt.duration ? ['--duration', String(fmt.duration)] : [])], { stdio: 'inherit' });
        if (r2.status) process.exit(r2.status);
      } else {
        const look = spawnSync('node', [path.join(ENGINE, 'gates.mjs'), target, 'require', 'look'], { stdio: 'inherit' });
        if (look.status) process.exit(look.status);                    // GATE 3 guard
        const audioPath = path.resolve(dir, t.audio?.mix ?? 'audio.wav');
        const r = spawnSync('node', [path.join(ENGINE, 'seek-render.mjs'), page, outPath,
          '--fps', String(fmt.fps ?? 30), '--duration', String(fmt.duration ?? 16),
          '--subframes', '4', ...(fs.existsSync(audioPath) ? ['--audio', audioPath] : [])], { stdio: 'inherit' });
        if (r.status) process.exit(r.status);
      }
    }

    // shared QC: audio mux for masters (hyperframes renders silent unless the composition
    // declares <audio>; our mix is attached at the mux pass), probe, sheet
    if (cmd === 'master') {
      const audioPath = path.resolve(dir, t.audio?.mix ?? 'audio.wav');
      if (fs.existsSync(audioPath)) {
        // masters: two-pass loudnorm (measured -> linear apply), then mux the mastered wav
        const mastered = path.join(dir, 'out', 'audio.master.wav');
        const m = spawnSync('python3', [path.join(ENGINE, 'mix-audio.py'), '--in', audioPath, '--out', mastered], { stdio: 'inherit' });
        if (m.status) process.exit(m.status);
        const a = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', outPath, '-i', mastered,
          '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
          '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest', '-movflags', '+faststart',
          outPath + '.a.mp4'], { stdio: 'inherit' });
        if (a.status) process.exit(a.status);
        fs.renameSync(outPath + '.a.mp4', outPath);
        t.audio ??= {}; t.audio.master = true;
        fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(t, null, 2) + '\n');
      }
      const hasAudio = fs.existsSync(audioPath);
      const fmt2 = t.format ?? {};
      const p = spawnSync('node', [path.join(ENGINE, 'probe.mjs'), outPath, '--expect',
        `width:${fmt2.width ?? 1920},height:${fmt2.height ?? 1080},fps:${fmt2.fps ?? 30},dur:${fmt2.duration ?? 16},faststart:yes${hasAudio ? ',audio:yes,lufs:-14' : ''}`], { stdio: 'inherit' });
      if (p.status) process.exit(p.status);
      const qm = spawnSync('node', [path.join(ENGINE, 'qc-motion.mjs'), outPath], { stdio: 'inherit' });
      if (qm.status) process.exit(qm.status);
    }
    run('contact-sheet.mjs', [outPath, '--frames', '12']);
    break;
  }
  default:
    die(`unknown command "${cmd ?? ''}" - new | lint | check | stills | draft | master | probe | sheet | qc | gates | plan | board | status | cues | critic | migrate | setup | workspace | agents | doctor`); // gates subcommands: status|request|approve|reject|require|pick|verdict|migrate
}
