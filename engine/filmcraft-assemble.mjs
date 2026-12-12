#!/usr/bin/env node
// filmcraft assembly v3 (S9, Q10): the engine PLANS and VERIFIES, the agent
// executes over the filmcraft MCP. No MCP client, no process spawning, no writes in
// `check`. All plan paths are project-relative; every step is whitelisted and
// carries a machine-checkable verify block. The report is evidence, not trust.
//   node engine/filmcraft-assemble.mjs <dir> plan|check [--dry-run] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import * as F from './findings.mjs';
import { sha256File } from './gates-lib.mjs';
import { ffprobeJSON } from './ff.mjs';

const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(ENGINE);
const ajv = new Ajv2020({ allErrors: true, strict: false });
const planSchema = ajv.compile(JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'assemble-plan.schema.json'), 'utf8')));
const reportSchema = ajv.compile(JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'assemble-report.schema.json'), 'utf8')));
const TOOLS = new Set(['media_import', 'command_run', 'render_preview']);
const COMMANDS = new Set(['file.newSequence', 'file.saveAs', 'clip.setBoundaries', 'sequence.applyVideoTransition', 'captions.import']);
const rel = (dir, p) => path.relative(dir, p).split(path.sep).join('/');
const read = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const hash = p => fs.existsSync(p) ? sha256File(p) : undefined;
const round3 = n => +Number(n).toFixed(3);

const FIX = {
  'assemble.plan-missing': 'run: astalene assemble <dir> plan',
  'assemble.plan-version': 're-generate the plan: astalene assemble <dir> plan (v2 plans are read-only legacy)',
  'assemble.report-missing': 'execute the plan over filmcraft MCP and write finish/json/assemble-report.json',
  'assemble.schema': 'fix the JSON against schemas/assemble-{plan,report}.schema.json',
  'assemble.step-not-whitelisted': 'use only media_import / command_run(whitelisted ids) / render_preview',
  'assemble.step-missing': 'execute the named plan step over filmcraft MCP and record it in the report',
  'assemble.step-failed': 're-run the failed step in filmcraft; do not report ok:true',
  'assemble.verify-fail': 'fix the execution, then record the ACTUAL observed value',
  'assemble.suspicious-copy': 'observed must come from sequence_inspect / frame counts, not plan.expect',
  'assemble.hash-mismatch': 're-import the real intermediate/audio into filmcraft and record its sha256',
  'assemble.ir-hash': 're-generate the plan: astalene assemble <dir> plan (IR changed since planning)',
  'assemble.preview-missing': 'render_preview every review-matrix frame in filmcraft and record each preview',
  'assemble.intermediate-missing': 'render scene intermediates first (astalene draft/master), then re-plan',
  'assemble.verify-kind': 'report verify.kind must match the plan step',
  'assemble.ok': 'none needed', 'assemble.verified': 'none needed',
};
const SEV = { 'assemble.suspicious-copy': 'warn', 'assemble.ok': 'info', 'assemble.verified': 'info' };
const make = (code, message, extra = {}) => F.finding(code, SEV[code] ?? 'error', message, FIX[code], extra);

/* ---- PLAN v3: pure data from IR + board (+ edit-resolved.json) ---- */
export function buildAssemblePlan(dir) {
  const p = path.resolve(dir);
  const irPath = path.join(p, 'plan/json/timeline.json');
  const tl = fs.existsSync(irPath) ? read(irPath) : null;
  if (!tl) return { plan: null, findings: [make('assemble.plan-missing', 'timeline.json not found')] };
  const board = read(path.join(p, 'plan/json/board.json'));
  const findings = [];
  const fmt = tl.format ?? {};
  const fps = typeof fmt.fps === 'string' && fmt.fps.includes('/')
    ? +fmt.fps.split('/')[0] / +fmt.fps.split('/')[1] : (+fmt.fps || 30);
  const sections = board?.sections ?? [];
  const scenes = (tl.scenes ?? []).length ? tl.scenes : sections.map(s => ({ id: s.id, duration: +s.out - +s.in }));
  const intermediates = scenes.map(s => {
    const rp = s.path ?? `scenes/${s.id}/render.mp4`;
    const sec = sections.find(x => x.id === s.id);
    const duration = s.duration ?? (sec ? +sec.out - +sec.in : (fmt.duration ?? 0));
    const sha = hash(path.join(p, rp));
    if (!sha) findings.push(make('assemble.intermediate-missing', `${rp} does not exist - hash omitted`, { at: s.id }));
    return { scene: s.id, path: rp, dur_s: round3(duration), ...(sha ? { sha256: sha } : {}) };
  });
  const mix = tl.audio?.mix && fs.existsSync(path.join(p, tl.audio.mix)) ? tl.audio.mix : null;
  const audio = mix ? { path: mix, sha256: hash(path.join(p, mix)) } : null;
  const captions = ['finish/captions.srt', 'captions.srt'].filter(x => fs.existsSync(path.join(p, x)))
    .map(x => ({ path: x, sha256: hash(path.join(p, x)) }));
  const mediaPaths = [...intermediates.map(x => x.path), ...(audio ? [audio.path] : []), ...captions.map(x => x.path)];

  // board arithmetic is the delivery promise (Montara): last out - first in
  const totalDur = sections.length ? round3(Math.max(...sections.map(s => +s.out)) - Math.min(...sections.map(s => +s.in))) : (fmt.duration ?? 0);
  let t = 0;
  const boundaries = sections.slice(0, -1).map(s => { t += +s.out - +s.in; return round3(t); });
  const frames = [...new Set(boundaries.flatMap(b => [round3(Math.max(0, b - 1 / fps)), b]))].sort((a, b) => a - b);

  const edit = read(path.join(p, 'edit-resolved.json'));
  const trims = (edit?.rows ?? []).filter(r => r.resolved?.in_frame != null && r.resolved?.out_frame != null)
    .map(r => ({ clip: r.scene ?? r.id, in_frames: r.resolved.in_frame, out_frames: r.resolved.out_frames,
      source: `edit-resolved.json:${r.id}` }));
  const fc = (tl.outputs ?? []).find(o => o.kind === 'filmcraft');
  const savePath = rel(p, path.resolve(p, fc?.path ?? `finish/${tl.project ?? 'film'}.fcproj`));
  const seqExpect = { clip_order: scenes.map(s => s.id), duration_s: totalDur, tolerance_s: 0.05, gaps: 0, overlaps: 0 };
  const steps = [
    { seq: 1, tool: 'media_import', params: { paths: mediaPaths },
      verify: { kind: 'import_count', expect: mediaPaths.length } },
    { seq: 2, tool: 'command_run', id: 'file.newSequence', params: {
      name: tl.project ?? path.basename(p), width: fmt.width ?? 1920, height: fmt.height ?? 1080,
      fps: String(fps ?? 30), sampleRate: 48000, video: 3, audio: 3 },
      verify: { kind: 'sequence_inspect', expect: seqExpect } },
    ...trims.map((tr, i) => ({ seq: 3 + i, tool: 'command_run', id: 'clip.setBoundaries',
      params: { clip: tr.clip, in_frames: tr.in_frames, out_frames: tr.out_frames },
      verify: { kind: 'sequence_inspect', expect: { duration_s: totalDur, tolerance_s: 0.05 } } })),
    // sidecar captions become a real filmcraft caption track (whitelisted since v3,
    // never emitted until S11 - the agent should not hand-edit captions in the NLE)
    ...(captions.length ? [{ seq: 3 + trims.length, tool: 'command_run', id: 'captions.import',
      params: { path: captions[0].path },
      verify: { kind: 'file_exists_nonempty', expect: { min_bytes: 20 } } }] : []),
    { seq: 3 + trims.length + (captions.length ? 1 : 0), tool: 'command_run', id: 'file.saveAs', params: { path: savePath },
      verify: { kind: 'file_exists_nonempty', expect: { min_bytes: 2000 } } },
    { seq: 4 + trims.length + (captions.length ? 1 : 0), tool: 'render_preview', params: { seconds: frames },
      verify: { kind: 'frames_rendered', expect: { count: frames.length } } },
  ];
  const plan = {
    tool: 'filmcraft-assemble', version: 3, project: tl.project ?? path.basename(p),
    generated: new Date().toISOString().replace(/\..*/, 'Z'),
    ir_hash: sha256File(irPath), intermediates, ...(audio ? { audio } : {}),
    ...(captions.length ? { captions } : {}), ...(trims.length ? { trims } : {}),
    steps, review_matrix: { boundaries, frames },
    whitelist_note: 'steps reference only whitelisted tools/command ids; assemble check refuses anything else',
  };
  if (!planSchema(plan)) findings.push(make('assemble.schema', `generated plan violates its schema: ${JSON.stringify(planSchema.errors)}`));
  return { plan, findings };
}

/* ---- CHECK: report ⊨ plan. Read-only; no MCP, no writes. ---- */
function verifyOne(step, reported, p) {
  const exp = step.verify.expect, obs = reported.verify.observed;
  const bad = (why, evidence) => make('assemble.verify-fail', `step ${step.seq} (${step.verify.kind}): ${why}`,
    { at: String(step.seq), evidence: { expect: exp, observed: obs, ...(evidence ?? {}) } });
  switch (step.verify.kind) {
    case 'import_count': return Number(obs) === Number(exp) ? [] : [bad(`import count ${obs} != ${exp}`)];
    case 'file_exists_nonempty': {
      const f = path.resolve(p, obs?.path ?? '');
      const bytes = fs.existsSync(f) ? fs.statSync(f).size : 0;
      const min = Number.isFinite(+exp?.min_bytes) ? +exp.min_bytes : 1;
      return bytes >= min ? [] : [bad(`file ${obs?.path ?? '(none)'} has ${bytes} bytes (< ${min})`)];
    }
    case 'frames_rendered': return Number(obs?.count) === Number(exp?.count) ? [] : [bad(`frames ${obs?.count} != ${exp.count}`)];
    case 'sequence_inspect': {
      const out = [];
      if (obs?.clip_order && exp?.clip_order && F.canonicalJson(obs.clip_order) !== F.canonicalJson(exp.clip_order))
        out.push(bad('clip order differs', { diff: { expect: exp.clip_order, observed: obs.clip_order } }));
      const tol = Number.isFinite(+exp?.tolerance_s) ? +exp.tolerance_s : 0.05;
      if (Number.isFinite(+obs?.duration_s) && Number.isFinite(+exp?.duration_s)
        && Math.abs(+obs.duration_s - +exp.duration_s) > tol)
        out.push(bad(`duration ${obs.duration_s}s is outside ${exp.duration_s}s ±${tol}s`));
      for (const k of ['gaps', 'overlaps']) if (exp?.[k] !== undefined && obs?.[k] !== exp[k])
        out.push(bad(`${k} ${obs?.[k]} != ${exp[k]}`));
      return out;
    }
    case 'media_probe': {
      const f = obs?.path ? path.resolve(p, obs.path) : null;
      const actual = f && fs.existsSync(f) ? ffprobeJSON(f) : null;
      const stream = actual?.streams?.find(s => s.codec_type === 'video');
      const codec = stream?.codec_name ?? obs?.codec, pix = stream?.pix_fmt ?? obs?.pix_fmt;
      const out = [];
      if (codec && codec !== 'h264') out.push(bad(`codec ${codec} != h264`));
      if (pix && pix !== 'yuv420p') out.push(bad(`pix_fmt ${pix} != yuv420p`));
      return out;
    }
    default: return [bad(`unknown verify kind ${step.verify.kind}`)];
  }
}

export function checkReport(dir) {
  const p = path.resolve(dir);
  const findings = [], diffs = [];
  const planPath = path.join(p, 'finish/json', 'assemble-plan.json'), reportPath = path.join(p, 'finish/json', 'assemble-report.json');
  const plan = read(planPath);
  if (!plan) return { findings: [make('assemble.plan-missing', `no ${rel(p, planPath)}`)], green: false, diffs, plan: null, report: null };
  if (plan.version !== 3) return { findings: [make('assemble.plan-version', `plan version ${plan.version} is not 3 - v2 plans are read-only legacy`)], green: false, diffs, plan, report: null };
  if (!planSchema(plan)) findings.push(make('assemble.schema', `plan violates its schema: ${JSON.stringify(planSchema.errors)}`));
  const irPath = path.join(p, 'plan/json/timeline.json');
  if (fs.existsSync(irPath) && plan.ir_hash !== sha256File(irPath))
    findings.push(make('assemble.ir-hash', `plan_ir_hash ${String(plan.ir_hash).slice(0, 12)} != current IR ${sha256File(irPath).slice(0, 12)}`));
  for (const s of plan.steps ?? []) if (!TOOLS.has(s.tool) || (s.id && !COMMANDS.has(s.id)))
    findings.push(make('assemble.step-not-whitelisted', `plan step ${s.seq} references ${s.tool}${s.id ? '/' + s.id : ''}`, { at: String(s.seq) }));

  const report = read(reportPath);
  if (!report) { findings.push(make('assemble.report-missing', `no ${rel(p, reportPath)}`));
    return { findings, green: false, diffs, plan, report: null }; }
  if (!reportSchema(report)) findings.push(make('assemble.schema', `report violates its schema: ${JSON.stringify(reportSchema.errors)}`));
  if (report.plan_ir_hash !== plan.ir_hash) findings.push(make('assemble.ir-hash', `report plan_ir_hash != plan`));
  for (const s of report.steps ?? []) if (s.tool && !TOOLS.has(s.tool) || (s.id && !COMMANDS.has(s.id)))
    findings.push(make('assemble.step-not-whitelisted', `report step ${s.seq} references ${s.tool ?? '?'}${s.id ? '/' + s.id : ''}`, { at: String(s.seq) }));

  const bySeq = new Map((report.steps ?? []).map(s => [s.seq, s]));
  for (const step of plan.steps ?? []) {
    const r = bySeq.get(step.seq);
    if (!r) { findings.push(make('assemble.step-missing', `report has no step ${step.seq}`, { at: String(step.seq) })); continue; }
    if (r.ok !== true) findings.push(make('assemble.step-failed', `report step ${step.seq} ok=${r.ok}`, { at: String(step.seq) }));
    if (r.verify?.kind !== step.verify.kind) findings.push(make('assemble.verify-kind', `step ${step.seq} verify.kind ${r.verify?.kind} != ${step.verify.kind}`, { at: String(step.seq) }));
    diffs.push({ seq: step.seq, kind: step.verify.kind, expect: step.verify.expect, observed: r.verify?.observed, ok: r.verify?.ok === true });
    findings.push(...verifyOne(step, r, p));
    // heuristic applies to structured values only: a real import_count of 5
    // legitimately equals expect 5, but a copied inspect object/array is a tell
    const o = r.verify?.observed, e = step.verify.expect;
    if (o && e && typeof o === 'object' && typeof e === 'object' && F.canonicalJson(o) === F.canonicalJson(e))
      findings.push(make('assemble.suspicious-copy', `step ${step.seq}: observed equals plan.expect verbatim - record real MCP output`, { at: String(step.seq) }));
  }
  const artifacts = new Map((report.artifacts ?? []).map(a => [a.path, a.sha256]));
  for (const a of [...plan.intermediates ?? [], ...(plan.audio ? [plan.audio] : []), ...(plan.captions ?? [])]) {
    if (!a.sha256) continue;
    const actual = artifacts.get(a.path);
    if (actual !== a.sha256) findings.push(make('assemble.hash-mismatch', `${a.path}: plan ${String(a.sha256).slice(0, 12)} vs report ${String(actual).slice(0, 12)}`,
      { at: a.path, evidence: { expect: a.sha256, observed: actual ?? null } }));
  }
  const previews = report.previews ?? [];
  if (previews.length < (report.steps ?? []).filter(s => s.verify?.kind === 'frames_rendered').reduce((a, s) => a + (Number(s.verify.observed?.count) || 0), 0))
    findings.push(make('assemble.preview-missing', `report has ${previews.length} preview frame(s)`));
  const green = !findings.some(f => f.severity === 'error') && report.verdict === 'green';
  if (green) findings.push(make('assemble.verified', 'assemble report matches the plan: every step ok, verifies green, hashes and IR bound'));
  return { findings, green, diffs, plan, report };
}

function main() {
  const argv = process.argv.slice(2);
  const dir = argv.find(a => !a.startsWith('--'));
  const sub = argv[1] ?? 'plan';
  if (!dir || !['plan', 'check'].includes(sub)) {
    console.error('assemble: usage: filmcraft-assemble.mjs <project-dir> plan|check [--dry-run] [--json]'); return 2;
  }
  const project = read(path.join(path.resolve(dir), 'plan/json/timeline.json'))?.project ?? path.basename(path.resolve(dir));
  if (sub === 'plan') {
    const r = buildAssemblePlan(dir);
    if (r.plan && !argv.includes('--dry-run')) {
      fs.mkdirSync(path.join(path.resolve(dir), 'finish', 'json'), { recursive: true });
      fs.writeFileSync(path.join(path.resolve(dir), 'finish', 'json', 'assemble-plan.json'), JSON.stringify(r.plan, null, 2) + '\n');
      r.findings.push(make('assemble.ok', `assemble-plan.json written (${r.plan.steps.length} steps, v3)`));
    }
    F.emit('assemble', project, r.findings, { json: true,
      extra: { dry_run: argv.includes('--dry-run'), plan: r.plan, steps: r.plan?.steps.map(s => ({ seq: s.seq, tool: s.tool, id: s.id })) ?? [] } });
    return F.exitCode(r.findings);
  }
  const r = checkReport(dir);
  F.emit('assemble', project, r.findings, { json: argv.includes('--json'),
    extra: { verdict: r.green ? 'green' : 'red', diffs: r.diffs,
      plan_path: 'assemble-plan.json', report_path: 'finish/json/assemble-report.json' } });
  if (!argv.includes('--json')) console.log(`assemble check: ${r.green ? 'GREEN' : 'RED'} (${r.findings.filter(f => f.severity === 'error').length} error(s))`);
  return F.exitCode(r.findings);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
