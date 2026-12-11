#!/usr/bin/env node
// Style pack house-rules linter (S7, Q8, §8.6). Structure is linted, taste is not.
//   node engine/style-lint.mjs <project-dir> [--json] [--help]
// Inputs: timeline.json, style/{MOTION,brand}.json, root + scene page SOURCE,
// config/{tone-cells,house-rules}.json. NEVER imports/executes project JS - all
// checks are line-based regex scans; computed easing strings are a documented
// false-negative (the determinism prover is the semantic backstop).
// --json: findings envelope (style.* codes); exit 1 iff any error. Waivers in
// MOTION.json downgrade a finding to info with evidence.waived_by, never a silent pass.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import * as F from './findings.mjs';
import { sha256File } from './gates-lib.mjs';

const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(ENGINE);
const HOUSE = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'house-rules.json'), 'utf8'));
const CELLS = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'tone-cells.json'), 'utf8'));
const SCHEMA_DIR = path.join(ROOT, 'schemas');
const ajv = new Ajv2020({ allErrors: true, strict: false });
const motionSchema = ajv.compile(JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, 'motion-language.schema.json'), 'utf8')));
const brandSchema = ajv.compile(JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, 'brand.schema.json'), 'utf8')));
const SEV = Object.fromEntries(HOUSE.rules.map(r => [r.code, r.severity]));
const FIX = Object.fromEntries(HOUSE.rules.map(r => [r.code, r.fix]));
const rel = (dir, p) => path.relative(dir, p).split(path.sep).join('/');

function usage() {
  console.log(`style lint <project-dir> [--json] [--help]`);
  console.log('House rules (structure only; taste stays with the human / fresh critic):');
  for (const r of HOUSE.rules) console.log(`  ${r.severity.padEnd(5)} ${r.code.padEnd(26)} ${r.check}`);
  console.log('\nPrecision policy (Q8): line-based regex static scans of timeline.json, plan/style/*.json');
  console.log('and root/scene page source. Computed easing strings built at runtime are a');
  console.log('known false negative; the determinism prover is the semantic backstop.');
  console.log('Waivers: style/MOTION.json waivers[] = {rule, reason>=8 chars}. A waived finding');
  console.log('becomes info with evidence.waived_by and is listed in the envelope.');
  console.log('The linter never executes project code (no require/import/eval of project paths).');
}

/* ---- one source of truth for findings: codes/severities/fixes from house-rules.json ---- */
const make = (code, message, extra = {}) => F.finding(code, SEV[code] ?? 'warn', message, FIX[code] ?? 'see style lint --help', extra);

function readJson(p) {
  try { return { doc: JSON.parse(fs.readFileSync(p, 'utf8')), raw: fs.readFileSync(p, 'utf8') }; }
  catch (e) { return { error: e.message }; }
}
function stringsIn(value, at, out = []) {
  if (typeof value === 'string') out.push([at, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => stringsIn(v, `${at}[${i}]`, out));
  else if (value && typeof value === 'object') for (const k of Object.keys(value)) stringsIn(value[k], `${at}.${k}`, out);
  return out;
}
function pagesOf(dir, tl) {
  const out = [];
  const root = path.join(dir, tl?.source?.page ?? 'scenes/index.html');
  if (fs.existsSync(root)) out.push(root);
  const scenes = path.join(dir, 'scenes');
  if (fs.existsSync(scenes)) for (const d of fs.readdirSync(scenes).sort()) {
    const p = path.join(scenes, d, 'index.html');
    if (fs.existsSync(p)) out.push(p);
  }
  return out;
}
const windowAt = (lines, i, n = 3) => lines.slice(i, i + n).join('\n'); // <=3-line logical statement
// brace/paren balance over <=3 lines: a gsap call's own statement, not the next tween
function statementAt(lines, i, max = 3) {
  let s = '', depth = 0;
  for (let k = i; k < Math.min(lines.length, i + max); k++) {
    s += (k > i ? '\n' : '') + lines[k];
    for (const c of lines[k]) { if ('({['.includes(c)) depth++; else if (')}]'.includes(c)) depth--; }
    if (depth <= 0 && /[;)]\s*$/.test(lines[k].trim())) break;
  }
  return s;
}

/* ---- tone cell merge (§6.4): unknown override keys are errors, merged bounds ajv-checked ---- */
function mergeTone(motion) {
  const tone = motion?.tone ?? CELLS.default;
  const cell = CELLS.cells[tone] ?? {};
  const vocabulary = tone === 'custom'
    ? [...new Set(Object.values(CELLS.cells).filter(Boolean).flatMap(c => Object.keys(c)))]
    : Object.keys(cell);
  const overrides = motion?.tone_overrides ?? {};
  const unknown = Object.keys(overrides).filter(k => !vocabulary.includes(k));
  const effective = { ...cell, ...overrides };
  return { tone, cell, vocabulary, effective, unknown };
}

/* ---- rule detectors: each returns findings; `at` is a path:line or JSON path ---- */
function askMe(findings, style) {
  for (const [name, doc] of Object.entries(style.docs)) {
    for (const [at, s] of stringsIn(doc, name))
      if (/^\s*ASK ME(\s|:|$)/.test(s)) findings.push(make('style.ask-me-open', `${name}${at.slice(name.length)} is still "${s}"`, { at: `plan/style/${at}` }));
  }
}
function schemas(findings, style) {
  for (const [name, validate, doc] of [['MOTION.json', motionSchema, style.motion], ['brand.json', brandSchema, style.brand]]) {
    if (!doc) continue;
    if (validate(doc)) continue;
    const errors = (validate.errors ?? [])
      // waiver reason length is reported as style.waiver-bad-reason, not twice
      .filter(e => !(/\/waivers\/\d+\/reason$/.test(e.instancePath) && e.keyword === 'minLength'))
      .map(e => `${e.instancePath || '/'} ${e.message}`);
    if (errors.length) findings.push(make('style.schema', `style/${name} violates its schema: ${errors.join('; ')}`,
      { at: `plan/style/${name}`, evidence: { errors } }));
  }
  for (const [name, x] of Object.entries(style.reads)) if (x.error && !x.missing)
    findings.push(make('style.schema', `style/${name} is not valid JSON: ${x.error}`, { at: `plan/style/${name}` }));
}
function toneKeys(findings, motion, merged) {
  for (const k of merged.unknown) findings.push(make('style.tone-unknown-key',
    `tone_overrides.${k} is not a ${merged.tone} tone-cell key (allowed: ${merged.vocabulary.join(', ')})`,
    { at: `style/MOTION.json.tone_overrides.${k}`, evidence: { allowed: merged.vocabulary } }));
  if (!motion) return;
  // unknown keys already have their own finding; validate only cell-vocabulary bounds
  const bounds = Object.fromEntries(Object.entries(merged.effective).filter(([k]) => merged.vocabulary.includes(k)));
  const check = { version: '1.0', tone: motion.tone, ...bounds };
  if (motionSchema(check)) return;
  const errors = (motionSchema.errors ?? []).map(e => `${e.instancePath || '/'} ${e.message}`);
  findings.push(make('style.schema', `merged tone cell is out of bounds: ${errors.join('; ')}`,
    { at: 'style/MOTION.json.tone_overrides', evidence: { errors } }));
}
function weightContrast(findings, brand) {
  const t = brand?.type;
  if (!t) return;
  const span = Number.isFinite(t.display_weight) && Number.isFinite(t.data_weight)
    ? Math.abs(t.display_weight - t.data_weight) : t.weight_contrast;
  if (!Number.isFinite(span) || span >= 500) return;
  findings.push(make('style.weight-contrast', `brand type weights span ${span} (< 500): dramatic contrast needs 300 vs 900, not 400 vs 700`,
    { at: 'style/brand.json.type', evidence: { display_weight: t.display_weight ?? null, data_weight: t.data_weight ?? null, span } }));
}
function enterLinear(findings, sources) {
  for (const [file, text] of sources) {
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (!/\.(from|fromTo)\s*\(/.test(line)) return;
      const win = statementAt(lines, i);
      const m = /ease:\s*['"](none|linear)['"]/.exec(win);
      // instant toggles (cursor blinks) are not entrance easing; no tween to linearize
      if (!m || /duration:\s*0\.0[0-2]\b/.test(win)) return;
      findings.push(make('style.enter-linear', `${file}:${i + 1} entrance tween uses ease "${m[1]}"`,
        { at: `${file}:${i + 1}`, evidence: { ease: m[1], statement: win.trim().slice(0, 160) } }));
    });
  }
}
function displayNoneVis(findings, sources) {
  for (const [file, text] of sources) {
    const hidden = new Set();
    for (const m of text.matchAll(/([^{}]+)\{([^}]*display\s*:\s*none[^}]*)\}/gi))
      for (const s of m[1].matchAll(/[.#][A-Za-z0-9_-]+/g)) hidden.add(s[0]);
    if (!hidden.size) continue;
    const ids = new Map();
    for (const m of text.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*document\.getElementById\(\s*['"]([^'"]+)['"]/g))
      ids.set(m[1], '#' + m[2]);
    const lines = text.split('\n'), seen = new Set();
    lines.forEach((line, i) => {
      if (!/\bM\.(vis|apply)\s*\(/.test(line)) return;
      const win = windowAt(lines, i);
      for (const m of win.matchAll(/['"]([.#]?[A-Za-z0-9_-]+)['"]|\bM\.(?:vis|apply)\(\s*([A-Za-z_$][\w$]*)/g)) {
        const tok = m[1] ? (m[1][0] === '#' || m[1][0] === '.' ? m[1] : '#' + m[1]) : ids.get(m[2]);
        if (!tok || !hidden.has(tok)) continue;
        if (seen.has(tok)) continue;
        seen.add(tok);
        findings.push(make('style.display-none-vis', `${file}:${i + 1} CSS display:none on ${tok} while M.vis/M.apply manages it`,
          { at: `${file}:${i + 1}`, evidence: { selector: tok } }));
      }
    });
  }
}
const FAMILY = { power: 'power', expo: 'expo', back: 'back', elastic: 'elastic', sine: 'sine', spring: 'spring', steps: 'steps' };
const familyOf = e => FAMILY[/^([a-z]+)/i.exec(e ?? '')?.[1]?.toLowerCase()] ?? null;
function easingFamilies(findings, dir, sources, declared) {
  const used = new Set();
  for (const [, text] of sources) for (const m of text.matchAll(/ease:\s*['"]([^'"]+)['"]/gi)) {
    const f = familyOf(m[1]);
    if (f) used.add(f);
  }
  const decl = (declared ?? []).filter(x => FAMILY[x]);
  if (used.size <= 2 && [...used].every(f => decl.includes(f))) return;
  findings.push(make('style.easing-families', `pages use ${used.size} easing families (${[...used].sort().join(', ')}) vs declared ${decl.join(', ') || 'none'}`,
    { at: rel(dir, path.join(dir, 'scenes', 'index.html')), evidence: { used: [...used].sort(), declared: decl } }));
}
function leftTopText(findings, sources) {
  for (const [file, text] of sources) {
    if (!/<h[1-6]|<p\b|textContent|innerHTML|M\.text|data-text/i.test(text)) continue;
    const lines = text.split('\n'), seen = new Set();
    lines.forEach((line, i) => {
      const win = statementAt(lines, i);
      const m = /\.(?:to|from|fromTo)\([^)]*\{[^}]*\b(left|top)\s*:|\.style\.(left|top)\s*=/.exec(win);
      const prop = m?.[1] ?? m?.[2];
      if (!prop || seen.has(prop)) return;
      seen.add(prop);
      findings.push(make('style.left-top-text', `${file}:${i + 1} animates layout property "${prop}" in a page with text`,
        { at: `${file}:${i + 1}`, evidence: { property: prop } }));
    });
  }
}
function bannedDefaults(findings, sources, style) {
  const tokens = HOUSE.banned_defaults.map(d => ({ rule: d.rule, match: d.match, pair_with: d.pair_with, where: d.where, fix: d.fix }));
  for (const s of style.motion?.banned_defaults ?? [])
    if (typeof s === 'string' && s && s !== 'ASK ME')
      tokens.push({ rule: 'style.project-default', match: s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), where: ['page', 'brand'], fix: FIX['style.banned-default'] });
  const files = [...sources.map(([f, text]) => [f, text, 'page'])];
  if (style.brand) files.push(['plan/style/brand.json', style.reads['brand.json']?.raw ?? '', 'brand']);
  for (const [file, text, where] of files) for (const t of tokens) {
    if (!t.where.includes(where)) continue;
    let re;
    try { re = new RegExp(t.match, 'i'); } catch { continue; }
    if (!re.test(text)) continue;
    if (t.pair_with && !new RegExp(t.pair_with, 'i').test(text)) continue;
    findings.push(make('style.banned-default', `${file} contains banned default token ${t.rule}`,
      { at: file, evidence: { token_rule: t.rule } }));
  }
}
function holdBudget(findings, dir) {
  const xlsx = path.join(dir, 'plan/board.xlsx');
  if (!fs.existsSync(xlsx) || !fs.existsSync(path.join(dir, 'plan/json/board.json'))) return;
  // single source: re-emit board-import's ceiling warning, never recompute the arithmetic
  const r = spawnSync(process.execPath, [path.join(ENGINE, 'board-import.mjs'), xlsx, dir, '--check', '--json'],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  let env;
  try { env = JSON.parse(r.stdout); } catch { return; }
  for (const f of (env?.findings ?? []).filter(x => x.code === 'board.ceiling'))
    findings.push(make('style.hold-budget', f.message, { at: f.at ?? 'plan/board.xlsx', evidence: { source: 'board-import' } }));
}

/* ---- waivers: named, machine-listed, downgraded to info, never silent ---- */
function applyWaivers(findings, applied) {
  const out = findings.map(f => {
    const hit = applied.find(w => w.rule === f.code || w.rule === f.evidence?.token_rule);
    if (!hit) return f;
    hit.waived_by.push(f.code);
    return { ...f, severity: 'info', message: `${f.message} (waived: ${hit.reason})`,
      evidence: { ...(f.evidence ?? {}), waived_by: hit.reason } };
  });
  return { findings: out };
}

export function lintStyle(dir) {
  const p = path.resolve(dir);
  const tlPath = path.join(p, 'plan/json/timeline.json');
  const tl = fs.existsSync(tlPath) ? JSON.parse(fs.readFileSync(tlPath, 'utf8')) : {};
  const readStyle = name => {
    const f = path.join(p, 'plan', 'style', name);
    return fs.existsSync(f) ? readJson(f) : { missing: true };
  };
  const reads = { 'MOTION.json': readStyle('MOTION.json'), 'brand.json': readStyle('brand.json') };
  const style = { reads, motion: reads['MOTION.json'].doc ?? null, brand: reads['brand.json'].doc ?? null, docs: {} };
  for (const [name, x] of Object.entries(reads)) if (x.doc) style.docs[name] = x.doc;
  const findings = [];
  if (!style.motion && !style.brand) findings.push(make('style.adoption-missing', `${tl.project ?? path.basename(p)} has no style/ directory - platform tone cell and house rules apply`,
    { at: 'style/' }));

  const merged = mergeTone(style.motion);
  schemas(findings, style);
  askMe(findings, style);
  toneKeys(findings, style.motion, merged);
  weightContrast(findings, style.brand);

  const sources = pagesOf(p, tl).map(f => [rel(p, f), fs.readFileSync(f, 'utf8')]);
  const declared = style.motion?.easing_family ?? merged.effective.easing_family ?? [];
  enterLinear(findings, sources);
  displayNoneVis(findings, sources);
  easingFamilies(findings, p, sources, declared);
  leftTopText(findings, sources);
  bannedDefaults(findings, sources, style);
  holdBudget(findings, p);

  // waivers are validated by hand first (schema's minLength is filtered out in schemas())
  const applied = [];
  for (const w of style.motion?.waivers ?? []) {
    if (typeof w?.reason !== 'string' || w.reason.trim().length < 8 || typeof w?.rule !== 'string') {
      findings.push(make('style.waiver-bad-reason', `waiver ${JSON.stringify(w?.rule ?? null)} needs a real reason (min 8 chars)`,
        { at: 'style/MOTION.json.waivers', evidence: { rule: w?.rule ?? null } }));
      continue;
    }
    applied.push({ rule: w.rule, reason: w.reason, waived_by: [] });
  }
  const waived = applyWaivers([...findings], applied);
  for (const w of applied) waived.findings.push(make('style.waiver', `waiver ${w.rule}: ${w.reason}`,
    { at: 'style/MOTION.json.waivers', evidence: { rule: w.rule, waived_by: w.waived_by } }));

  // brand library provenance: adopted.json pins the hashes the human adopted;
  // drift between those hashes and the live files is a warn, never silent.
  const adoptedPath = path.join(p, 'plan', 'style', 'adopted.json');
  if (fs.existsSync(adoptedPath)) {
    try {
      const adopted = JSON.parse(fs.readFileSync(adoptedPath, 'utf8'));
      for (const [f, hash] of Object.entries(adopted.files ?? {})) {
        const fp = path.join(p, 'plan', 'style', f);
        const cur = fs.existsSync(fp) ? sha256File(fp) : null;
        if (cur !== hash) waived.findings.push(make('style.brand-drift',
          `style/${f} drifted from adopted brand "${adopted.brand}" (${String(hash).slice(0, 12)}…)`,
          { at: `style/${f}`, evidence: { brand: adopted.brand ?? null, expected: hash, actual: cur } }));
      }
    } catch {
      waived.findings.push(make('style.brand-drift', 'style/adopted.json is unreadable - re-run: astalene style adopt',
        { at: 'style/adopted.json' }));
    }
  }
  return { findings: waived.findings, waivers_applied: [...applied], tone: merged.tone,
    effective: merged.effective, files: sources.map(([f]) => f), project: tl.project ?? path.basename(p) };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help')) { usage(); return 0; }
  const dir = argv.find(a => !a.startsWith('--'));
  if (!dir || !fs.existsSync(path.join(path.resolve(dir), 'plan/json/timeline.json'))) {
    console.error(`style-lint: usage: style-lint.mjs <project-dir> [--json] [--help] (no timeline.json in ${dir ?? '.'})`);
    return 2;
  }
  const r = lintStyle(dir);
  const json = argv.includes('--json');
  F.emit('style', r.project, r.findings, { json,
    extra: { tone: r.tone, effective: r.effective, files: r.files, waivers_applied: r.waivers_applied } });
  if (!json) console.log(`style lint: ${r.findings.filter(f => f.severity === 'error').length} error(s), ${r.findings.filter(f => f.severity === 'warn').length} warn(s), ${r.waivers_applied.length} waiver(s)`);
  return F.exitCode(r.findings);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
