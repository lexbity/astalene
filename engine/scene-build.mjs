#!/usr/bin/env node
// Scene builder (S5/Q15/D3/D4): consumes the plan's scene_steps from
// plan-build.mjs instead of self-deriving; batch semantics (continue-on-fail,
// per-scene findings, 3 consecutive infra.* abort), idempotent skip by content
// hash unless --force. The renderer never writes the IR (plan-build owns that).
//   node engine/scene-build.mjs <project-dir> <draft|master> [--json] [--force] [--net record|replay]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { buildPlan } from './plan-build.mjs';
import { atomicWrite, isInfraFailure } from './ff.mjs';
import { emit, exitCode, finding } from './findings.mjs';
import { sha256File } from './gates-lib.mjs';

const [dir, mode, ...rest] = process.argv.slice(2);
const json = rest.includes('--json'), force = rest.includes('--force');
const netIdx = rest.indexOf('--net');
const netMode = netIdx >= 0 ? rest[netIdx + 1] : 'off';
if (!dir || !mode) { console.error('scene-build: usage: scene-build.mjs <project-dir> <draft|master> [--json] [--force] [--net record|replay]'); process.exit(2); }
const projectDir = path.resolve(dir);
const plan = buildPlan(projectDir, mode, { netMode });
// S8: board -> manifest -> render is hash-pinned. A re-imported (changed) board
// without a recompile must refuse BEFORE any render, never render stale intent.
const manifestPath = path.join(projectDir, 'plan/json/sections-manifest.json');
const boardPath = path.join(projectDir, 'plan/json/board.json');
if (fs.existsSync(manifestPath) && fs.existsSync(boardPath)) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const current = sha256File(boardPath);
  if (manifest.board_sha256 !== current) {
    const stale = finding('compile.stale-manifest', 'error',
      `sections-manifest.json pins board_sha256 ${String(manifest.board_sha256).slice(0, 12)}, board.json is ${current.slice(0, 12)}`,
      're-run: astalene compile <dir> before rendering', { evidence: { pinned: manifest.board_sha256, current } });
    if (json) emit('scene-build', plan.project, [stale], { json: true });
    else console.error(`scene-build: ${stale.message} [${stale.code}] → ${stale.fix}`);
    process.exit(1);
  }
}
const steps = plan.scene_steps ?? [];
const outDir = path.join(projectDir, 'bin');
fs.mkdirSync(outDir, { recursive: true });
const hashFile = path.join(outDir, '.render-hashes.json');
let hashes = {};
try { hashes = JSON.parse(fs.readFileSync(hashFile, 'utf8')); } catch { /* first run */ }
const stepLog = process.env.AST_STEP_LOG;
const run = (argv, cwd) => {
  const t0 = Date.now();
  // --json must stay ONE clean envelope: child stdout is suppressed in that mode
  const r = spawnSync(argv[0], argv.slice(1), { stdio: json ? ['ignore', 'pipe', 'pipe'] : 'inherit', cwd });
  if (json && r.stderr) process.stderr.write(r.stderr);
  return { exit: r.status ?? 1, dur_ms: Date.now() - t0, error: r.error?.message ?? null };
};
const logStep = (id, argv, cwd, r) => {
  if (!stepLog) return;
  fs.appendFileSync(stepLog, JSON.stringify({ id, cmd: argv, cwd, at: new Date().toISOString(), dur_ms: r.dur_ms, exit: r.exit }) + '\n');
};

const findings = [];
let infraRun = 0;
for (const s of steps) {
  const per = [];
  if (!force && hashes[s.scene] === s.hash && fs.existsSync(s.dest)) {
    findings.push(finding('scene.skipped', 'info', `scene ${s.scene}: inputs unchanged - skipped`,
      'pass --force to re-render', { at: s.scene }));
    continue;
  }
  if (s.copy) {
    try { fs.copyFileSync(s.copy.from, s.copy.to); }
    catch (e) { per.push(finding('infra.asset-copy', 'error', `scene ${s.scene}: asset copy failed: ${e.message}`,
      'check the asset path and permissions', { at: s.scene })); }
  }
  if (s.argv && !per.some(f => f.severity === 'error')) {
    const r = run(s.argv, s.cwd);
    logStep(s.id, s.argv, s.cwd, r);
    // a renderer that could not run at all is infrastructure, never craft:
    // OS-level spawn failure, or seek-render's documented infra exit 3 (browser)
    const infraFault = isInfraFailure(r);
    if (r.exit) per.push(finding(infraFault ? 'infra.render' : 'scene.render-failed',
      'error', `scene ${s.scene}: render exited ${r.exit}${r.error ? ` (${r.error})` : ''}`,
      infraFault ? 'fix the infrastructure (chromium/ffmpeg/hyperframes) before retrying'
        : `inspect: ${s.argv.join(' ')}`,
      { at: s.scene, evidence: { cmd: s.argv } }));
  }
  if (s.sheet_argv && !per.some(f => f.severity === 'error')) {
    const r = run(s.sheet_argv, projectDir);
    logStep(`${s.id}:sheet`, s.sheet_argv, projectDir, r);
    if (r.exit) per.push(finding('scene.sheet-failed', 'warn', `scene ${s.scene}: sheet failed`,
      'review the intermediate directly', { at: s.scene }));
  }
  const failed = per.some(f => f.severity === 'error');
  if (!failed) hashes[s.scene] = s.hash;
  const infra = per.some(f => f.code.startsWith('infra.'));
  infraRun = infra ? infraRun + 1 : 0;
  findings.push(...per);
  if (!failed) findings.push(finding('scene.ok', 'info', `scene ${s.scene}: ok`, 'none needed', { at: s.scene }));
  if (infraRun >= 3) { findings.push(finding('scene.infra-abort', 'error', '3 consecutive infra.* failures - aborting batch',
    'fix the infrastructure (chromium/ffmpeg/hyperframes) before retrying')); break; }
}
if (!steps.length) findings.push(finding('scene.no-scenes', 'error', 'plan has no scene steps',
  'add scenes[] with page/asset to the IR and compile'));
atomicWrite(hashFile, () => JSON.stringify(hashes, null, 2) + '\n');

// combined per-scene review sheet (the single look gate artifact). Sheets may
// differ in height: normalize each to a fixed cell so the tile grid never blanks.
const sheets = steps.map(s => path.join(outDir, `${s.scene}.sheet.jpg`)).filter(p => fs.existsSync(p));
if (sheets.length) {
  const cols = 2, CELL_W = 560, CELL_H = 1500;
  const fc = sheets.map((p, i) => `[${i}:v]scale=${CELL_W}:-1,pad=${CELL_W}:${CELL_H}:(ow-iw)/2:(oh-ih)/2:black[s${i}]`).join(';');
  const layout = sheets.map((_, i) => `${(i % cols) * CELL_W}_${Math.floor(i / cols) * CELL_H}`);
  const argv = ['ffmpeg', '-y', '-loglevel', 'error'];
  for (const p of sheets) argv.push('-i', p);
  argv.push('-filter_complex', `${fc};${sheets.map((_, i) => `[s${i}]`).join('')}xstack=inputs=${sheets.length}:layout=${layout.join('|')}`,
    '-frames:v', '1', '-q:v', '3', path.join(projectDir, 'bin', 'scenes.sheet.jpg'));
  const r = run(argv, projectDir);
  logStep('scene:combined-sheet', argv, projectDir, r);
  if (r.exit) findings.push(finding('scene.combined-sheet', 'warn', 'combined review sheet failed',
    'review the per-scene sheets individually'));
}

if (json) emit('scene-build', plan.project, findings, { json: true });
else {
  console.log(`scene-build: ${steps.length} scenes (${findings.filter(f => f.code === 'scene.ok').length} ok, ${findings.filter(f => f.severity === 'error').length} errors)`);
  emit('scene-build', plan.project, findings, { json: false });
}
process.exitCode = exitCode(findings);
