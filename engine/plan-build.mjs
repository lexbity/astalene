// Plan/execute split (S5, §8.4, §7.4, D3/D13/D14): ONE plan builder produces the
// exact command list the dispatcher executes, so `--dry-run` is truthful and
// AST_STEP_LOG parity is mechanical. Gate pre-flight is in-memory (never spend
// before gates); IR mutations (`scenes[].path`) live HERE, never in the renderer.
//   import { buildPlan, executePlan, backfillScenePaths } from './plan-build.mjs'
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as G from './gates-lib.mjs';
import { atomicWrite } from './ff.mjs';
import { exitCode, finding } from './findings.mjs';
import { resolveLibRef, libraryRootFor } from './library.mjs';

const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(ENGINE);
const HF = path.join(ROOT, 'node_modules', '.bin', 'hyperframes');
const NODE = process.execPath;
export const irPath = dir => path.join(dir, 'plan/json/timeline.json');
export const readIR = dir => JSON.parse(fs.readFileSync(irPath(dir), 'utf8'));
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const rel = (dir, p) => path.relative(dir, p);
const outPath = (dir, tl, mode) => mode === 'draft' ? path.join(dir, 'finish', 'draft.mp4')
  : path.join(dir, tl.outputs?.find(o => o.kind === 'mp4')?.path ?? 'finish/video.mp4');
const audioMix = (dir, tl) => {
  const p = path.join(dir, tl.audio?.mix ?? 'scenes/audio.wav');
  return fs.existsSync(p) ? p : null;
};

/* ---- gate pre-flight: chainGaps + verifyPins, no CLI invocation ---- */
function gatesSummary(dir, mode) {
  const events = fs.existsSync(G.logPath(dir)) ? G.readLog(dir) : [];
  const st = G.derive(events);
  const upto = mode === 'master' ? 'look' : null;
  const would_block = [];
  if (upto) {
    for (const s of G.chainGaps(st, upto)) would_block.push(`${s}: ${st[s].state}`);
    for (const s of G.STAGES.slice(0, G.STAGES.indexOf(upto) + 1)) {
      const ev = st[s].lastApprove;
      if (ev) { const v = G.verifyPins(dir, ev.pins); if (!v.ok) would_block.push(`${s}: pins drifted (${v.drift.map(p => p.role).join(', ')})`); }
    }
  }
  return { mode_requires: upto, would_block: [...new Set(would_block)],
    approved: G.STAGES.filter(s => st[s].state === 'approve') };
}

/* ---- scene descriptors consumed by scene-build.mjs (Q15 batch semantics) ---- */
export function sceneSteps(dir, mode, tl = readIR(dir), netMode = 'off') {
  const fmt = tl.format ?? {}, fps = fmt.fps ?? 30;
  const out = [];
  for (const s of tl.scenes ?? []) {
    const backend = s.backend ?? tl.backend ?? 'hyperframes';
    const dest = path.join(dir, 'scenes', s.id, 'render.mp4');
    const sceneDir = s.page ? path.resolve(dir, path.dirname(s.page)) : dir;
    const page = s.page ? path.join(sceneDir, path.basename(s.page)) : null;
    const quality = mode === 'draft' ? 'draft' : 'looks';
    let argv = null, copy = null;
    // net record/replay reaches SCENE renders too (defect #4): the flag is baked
    // into each seek step's argv here so scene-build (which re-derives the plan)
    // passes it through. hyperframes' CLI has no net mode — those steps are
    // reported in the plan's net_skipped, never silently unrecorded.
    const netFlags = netMode !== 'off' && backend === 'seek' ? ['--net', netMode] : [];
    // library references resolve AT PLAN TIME: materialize the item's source into
    // the project (assets/lib/, idempotent by sha) and trim via in/out at assembly
    let libRef = null;
    if (String(s.asset ?? '').startsWith('lib:')) {
      const wsRoot = libraryRootFor(dir, tl);
      if (!wsRoot) throw Object.assign(new Error(`scene ${s.id}: lib reference but no library root (set library.root in timeline.json or run inside a workspace)`), { code: 'library.no-root' });
      const L = resolveLibRef(wsRoot, s.asset);
      const ext = path.extname(L.source) || '.bin';
      const destLib = path.join(dir, 'assets', 'lib', `${L.item.id}${ext}`);
      fs.mkdirSync(path.dirname(destLib), { recursive: true });
      if (!fs.existsSync(destLib) || sha256(fs.readFileSync(destLib)) !== L.item.source?.sha256) fs.copyFileSync(L.source, destLib);
      libRef = { item: L.item.id, cut: L.cut?.id ?? null, role: s.role ?? L.role_hint ?? 'a', in: L.in, out: L.out };
      copy = { from: destLib, to: dest };
    } else if (s.asset) copy = { from: path.resolve(dir, s.asset), to: dest };
    else if (page && backend === 'hyperframes') argv = [HF, 'render', '-o', dest, '-q', quality, '--fps', String(fps)];
    else if (page) argv = [NODE, path.join(ENGINE, 'seek-render.mjs'), page, dest,
      ...(mode === 'draft' ? ['--fast'] : ['--subframes', '4']),
      '--fps', String(fps), '--duration', String(s.duration ?? fmt.duration ?? 8), ...netFlags];
    let pageHash;
    try { pageHash = page ? sha256(fs.readFileSync(page)) : sha256(s.asset ?? s.id); } catch { pageHash = sha256(page ?? s.id ?? s.asset); }
    let assetHash = '';
    try { if (copy) assetHash = sha256(fs.readFileSync(copy.from)); } catch { assetHash = sha256(copy.from); }
    const hash = sha256([pageHash, assetHash, backend, quality, s.duration ?? fmt.duration ?? 8].join('|'));
    out.push({ id: `scene:${s.id}:${mode}`, scene: s.id, backend, hash, argv, copy,
      cwd: sceneDir, dest,
      ...(libRef ? { lib: libRef } : {}),
      role: s.role ?? libRef?.role ?? 'a',
      sheet_argv: (argv || copy) ? [NODE, path.join(ENGINE, 'contact-sheet.mjs'), dest,
        path.join(dir, 'bin', `${s.id}.sheet.jpg`), '--frames', '6'] : null,
      expect: { path: rel(dir, dest), duration: s.duration ?? fmt.duration ?? 8 } });
  }
  return out;
}

/* ---- IR mutation lives in plan-build (D3), execute-only ---- */
export function backfillScenePaths(dir) {
  const tl = readIR(dir);
  let changed = false;
  for (const s of tl.scenes ?? []) if (!s.path) { s.path = `scenes/${s.id}/render.mp4`; changed = true; }
  if (changed) atomicWrite(irPath(dir), () => JSON.stringify(tl, null, 2) + '\n');
  return { changed, count: (tl.scenes ?? []).length };
}

const estimateWall = steps => +steps.reduce((a, s) => a + ({
  scene: 20, render: 12, check: 4, lint: 2, gates: 1, audio: 3, mux: 3,
  probe: 2, motion: 2, sheet: 3, assemble: 1, concat: 3,
}[s.tool] ?? 2), 0).toFixed(1);

export function buildPlan(projectDir, mode, { netMode = 'off' } = {}) {
  const dir = path.resolve(projectDir);
  const tl = readIR(dir);
  const fmt = tl.format ?? {}, fps = fmt.fps ?? 30;
  const out = outPath(dir, tl, mode);
  const net = netMode === 'off' ? [] : ['--net', netMode];
  const steps = [];
  const scenes = tl.scenes ?? [];
  const multi = scenes.length > 0 && scenes.some(s => s.page || s.asset);
  const scene_steps = multi ? sceneSteps(dir, mode, tl, netMode) : [];
  // honest record coverage: net cannot reach hyperframes' CLI, so name the scenes
  const net_skipped = netMode !== 'off'
    ? scene_steps.filter(s => s.argv && s.argv[0] === HF).map(s => s.scene) : [];

  if (multi) {
    // scene-build re-derives the plan; --net must ride along (defect #4)
    steps.push({ id: `scene:batch:${mode}`, tool: 'scene',
      argv: [NODE, path.join(ENGINE, 'scene-build.mjs'), dir, mode, '--json', ...(netMode !== 'off' ? ['--net', netMode] : [])],
      cwd: dir, expect: { scenes: scene_steps.length } });
    if (mode === 'draft') {
      // local concat verification gate (draft only): declarative list + ffmpeg argv
      const listFile = path.join(dir, 'finish', '.concat-draft.txt');
      const listContent = scenes.map(s => `file '${path.resolve(dir, s.path ?? `scenes/${s.id}/render.mp4`).replace(/'/g, "'\\''")}'\n`).join('');
      steps.push({ id: 'concat:draft', tool: 'concat', argv: ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0',
        '-i', listFile, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart', path.join(dir, 'finish', 'draft.mp4')],
        cwd: dir, list_file: rel(dir, listFile), list_content: listContent });
    }
  } else if (tl.backend === 'hyperframes') {
    const pageDir = tl.source?.page ? path.join(dir, path.dirname(tl.source.page)) : path.join(dir, 'scenes');
    steps.push({ id: 'lint:hyperframes', tool: 'lint', argv: [HF, 'lint'], cwd: pageDir });
    steps.push({ id: `render:hyperframes:${mode}`, tool: 'render', cwd: pageDir,
      argv: [HF, 'render', '-o', out, '-q', mode === 'draft' ? 'draft' : 'looks', '--fps', String(fps)] });
  } else if (tl.backend === 'assembly') {
    if (mode === 'master') steps.push({ id: 'gates:require:look', tool: 'gates', cwd: dir, argv: [NODE, path.join(ENGINE, 'gates.mjs'), dir, 'require', 'look'] });
    else {
      const listFile = path.join(dir, 'finish', '.concat-draft.txt');
      const listContent = scenes.map(s => `file '${path.resolve(dir, s.path).replace(/'/g, "'\\''")}'\n`).join('');
      steps.push({ id: 'concat:draft', tool: 'concat', cwd: dir,
        argv: ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listFile,
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out],
        list_file: rel(dir, listFile), list_content: listContent });
    }
  } else {
    const page = path.join(dir, tl.source?.page ?? 'scenes/index.html');
    if (mode === 'draft') steps.push({ id: 'check:seek', tool: 'check', cwd: dir, argv: [NODE, path.join(ENGINE, 'check.mjs'), page, ...net] });
    else steps.push({ id: 'gates:require:look', tool: 'gates', cwd: dir, argv: [NODE, path.join(ENGINE, 'gates.mjs'), dir, 'require', 'look'] });
    const mix = audioMix(dir, tl);
    steps.push({ id: `render:seek:${mode}`, tool: 'render', cwd: dir,
      argv: [NODE, path.join(ENGINE, 'seek-render.mjs'), page, out,
        ...(mode === 'draft' ? ['--fast'] : ['--subframes', '4']),
        '--fps', String(fps), '--duration', String(fmt.duration ?? 16),
        ...(mix && mode === 'master' ? ['--audio', mix] : []), ...net] });
  }

  const mix = audioMix(dir, tl);
  if (mode === 'master' && mix && !multi && tl.backend !== 'assembly') {
    const mastered = path.join(dir, 'finish', 'audio.master.wav');
    steps.push({ id: 'audio:mix', tool: 'audio', cwd: dir, argv: ['python3', path.join(ENGINE, 'mix-audio.py'), '--in', mix, '--out', mastered] });
    steps.push({ id: 'mux:audio', tool: 'mux', cwd: dir, rename: { from: rel(dir, out + '.a.mp4'), to: rel(dir, out) },
      argv: ['ffmpeg', '-y', '-loglevel', 'error', '-i', out, '-i', mastered, '-map', '0:v', '-map', '1:a',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest', '-movflags', '+faststart', out + '.a.mp4'] });
  }
  if (mode === 'master' && !multi && tl.backend !== 'assembly') {
    const expect = `width:${fmt.width ?? 1920},height:${fmt.height ?? 1080},fps:${fps},dur:${fmt.duration ?? 16},faststart:yes${mix ? ',audio:yes,lufs:-14±1' : ''}`;
    steps.push({ id: 'probe:master', tool: 'probe', cwd: dir, argv: [NODE, path.join(ENGINE, 'probe.mjs'), out, '--expect', expect], expect: { grammar: expect } });
    steps.push({ id: 'motion:master', tool: 'motion', cwd: dir, argv: [NODE, path.join(ENGINE, 'qc-motion.mjs'), out] });
  }
  steps.push({ id: `sheet:${mode}`, tool: 'sheet', cwd: dir, argv: [NODE, path.join(ENGINE, 'contact-sheet.mjs'), out, '--frames', '12'] });
  if (mode === 'assemble' || tl.outputs?.some(o => o.kind === 'filmcraft'))
    steps.push({ id: 'assemble:plan', tool: 'assemble', cwd: dir, argv: [NODE, path.join(ENGINE, 'filmcraft-assemble.mjs'), dir, 'plan'] });

  return {
    v: 3, tool: 'astalene-plan', project: tl.project ?? path.basename(dir), mode,
    ir_hash: G.sha256File(irPath(dir)), gates: gatesSummary(dir, mode),
    net: netMode, ...(net_skipped.length ? { net_skipped } : {}),
    steps, ...(scene_steps.length ? { scene_steps } : {}),
    est: { renders: steps.filter(s => s.tool === 'scene' || s.tool === 'render').length, wall_s_est: estimateWall(steps) },
  };
}

/* ---- executor: exactly the plan's steps, with a durable step trace (§7.4) ---- */
export function executePlan(dir, plan) {
  const log = process.env.AST_STEP_LOG;
  const findings = [];
  for (const s of plan.steps) {
    let listPath = null;
    if (s.list_content) {
      listPath = path.resolve(dir, s.list_file);
      fs.mkdirSync(path.dirname(listPath), { recursive: true });
      fs.writeFileSync(listPath, s.list_content);
    }
    const cwd = s.cwd ?? dir, t0 = Date.now();
    const r = spawnSync(s.argv[0], s.argv.slice(1), { stdio: 'inherit', cwd });
    const exit = r.status ?? 1, dur_ms = Date.now() - t0;
    if (log) fs.appendFileSync(log, JSON.stringify({ id: s.id, cmd: s.argv, cwd, at: new Date().toISOString(), dur_ms, exit }) + '\n');
    if (s.rename && exit === 0) fs.renameSync(path.resolve(dir, s.rename.from), path.resolve(dir, s.rename.to));
    if (listPath) fs.rmSync(listPath, { force: true });
    if (exit !== 0) findings.push(finding('plan.step-failed', 'error', `step ${s.id} exited ${exit}`,
      `inspect: ${s.argv.join(' ')}`, { at: s.id, evidence: { cmd: s.argv, exit } }));
  }
  return { findings, code: exitCode(findings) };
}
