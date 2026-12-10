#!/usr/bin/env node
// Cue contract v1 (Q1/Q2/Q16): board.xlsx#sound -> cues.json intent -> engine
// resolution (4 anchors) -> post-render verification bound to the master hash.
//   astalene cues <dir> resolve|verify|check|migrate [--json] [--force] [--dry-run]
//   node engine/cues.mjs <dir> migrate --ir   # internal: IR 0.3->0.4 + cues migrate
// Everything is additive over v0.3 projects: board.json.audio_cues is deprecated
// and one-shot migrated; IR carries only audio.sync + audio.cues_ref.
// Local-first: no network, no new deps (xlsx, ajv, python3/numpy already here).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as XLSXns from 'xlsx';
import Ajv2020 from 'ajv/dist/2020.js';
import * as F from './findings.mjs';
import { atomicWrite, py, sh } from './ff.mjs';

const XLSX = XLSXns.default ?? XLSXns;
const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(ENGINE);
const DEFAULTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'genre-defaults.json'), 'utf8'));
const cueSchema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'cues.schema.json'), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateCues = ajv.compile(cueSchema);
const ONSETS_PY = path.join(ENGINE, 'onsets.py');
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const cueError = (code, message) => Object.assign(new Error(`${code}: ${message}`), { code });

/* ---- IR + artifact IO ---- */
export const irPath = dir => path.join(dir, 'timeline.json');
export const readIR = dir => JSON.parse(fs.readFileSync(irPath(dir), 'utf8'));
// board-import tests (and standalone sheet conversions) may have no IR at all
export const readIROrEmpty = dir => fs.existsSync(irPath(dir)) ? readIR(dir) : {};
export const fpsOf = tl => {
  const f = tl.format?.fps ?? 30;
  if (typeof f === 'string' && f.includes('/')) { const [a, b] = f.split('/').map(Number); return b ? a / b : 30; }
  return +f || 30;
};
export function syncDefault(tl, genre) {
  const base = DEFAULTS.backends[tl.backend ?? 'hyperframes'] ?? DEFAULTS.backends.hyperframes;
  const g = DEFAULTS.genres[genre ?? tl.genre];
  const sync = { ...base, ...(g ?? {}) };
  if (sync.grid !== 'beat') delete sync.bpm;
  return sync;
}
// §6.1: audio.sync may come from board.json audio_intent/grid hints, else backend/genre default
export function syncFromHints(tl, dir) {
  const sync = tl.audio?.sync ?? syncDefault(tl);
  const bp = path.join(dir, 'board.json');
  const hint = fs.existsSync(bp) ? (JSON.parse(fs.readFileSync(bp, 'utf8')).audio_intent ?? {}) : {};
  if (!tl.audio?.sync) {
    if (hint.grid) sync.grid = String(hint.grid);
    if (hint.bpm) sync.bpm = +hint.bpm;
    if (hint.tolerance_frames != null) sync.tolerance_frames = +hint.tolerance_frames;
  }
  if (sync.grid !== 'beat') delete sync.bpm;
  return sync;
}
export const gridOf = tl => {
  const s = tl.audio?.sync ?? syncDefault(tl);
  return { kind: s.grid, ...(s.bpm ? { bpm: s.bpm } : {}), fps: fpsOf(tl), tolerance_frames: s.tolerance_frames ?? 2 };
};
export const cuesPath = dir => {
  let ref = 'cues.json';
  try { ref = readIR(dir).audio?.cues_ref ?? 'cues.json'; } catch { /* no IR: default */ }
  return path.join(dir, ref);
};
export function loadCues(dir) {
  const p = cuesPath(dir);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
}
export const masterPath = (dir, tl) => path.join(dir, tl.outputs?.find(o => o.kind === 'mp4')?.path ?? 'out/video.mp4');
const writeCues = (dir, doc) => atomicWrite(cuesPath(dir), () => JSON.stringify(doc, null, 2) + '\n');

/* ---- sound sheet -> cue INTENT (single source for board-import + cues check) ---- */
const norm = sheet => XLSX.utils.sheet_to_json(sheet, { defval: '' })
  .map(r => { const o = {}; for (const [k, v] of Object.entries(r)) o[String(k).trim().toLowerCase()] = typeof v === 'string' ? v.trim() : v; return o; })
  .filter(r => Object.values(r).some(v => v !== ''));
export function soundSheet(file) {
  const wb = XLSX.readFile(file);
  return wb.Sheets.sound ? norm(wb.Sheets.sound) : [];
}
const DELETE_ME = r => Object.values(r).some(v => typeof v === 'string' && /DELETE ME/i.test(v));
function anchorFromRow(r) {
  const raw = r.anchor ?? r.anchor_type;
  let a = null;
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try { a = JSON.parse(raw); } catch { a = null; }
  }
  if (!a && raw) a = { type: String(raw).trim() };
  if (!a) return null;
  for (const [k, coerce] of [['ref', String], ['near_t', Number], ['delta_frames', Number],
    ['search_ms', Number], ['index', Number], ['regex', String]]) {
    if (r[k] !== undefined && r[k] !== '' && !Number.isNaN(coerce(r[k]))) a[k] = coerce(r[k]);
  }
  return a.type ? a : null;
}
function assetFromRow(r) {
  const p = r.asset_path ?? r.asset;
  if (!p) return null;
  const a = { path: String(p) };
  for (const k of ['sha256', 'gain_db', 'license', 'source'])
    if (r[k] !== undefined && r[k] !== '') a[k] = k === 'gain_db' ? +r[k] : String(r[k]);
  return a;
}
export function soundIntent(file) {
  return soundSheet(file)
    .filter(r => !DELETE_ME(r) && r.t !== undefined && r.t !== '' && r.kind)
    .map((r, i) => {
      const c = {
        id: `c${i + 1}`, t: +r.t, kind: String(r.kind),
        event: r.event ?? '', spec: r.spec ?? '', sync_to: r.sync_to ?? '',
      };
      const anchor = anchorFromRow(r), asset = assetFromRow(r);
      if (anchor) c.anchor = anchor;
      if (asset) c.asset = asset;
      return c;
    });
}
export const intentOf = doc => (doc?.cues ?? []).map(c => { const intent = { ...c }; delete intent.resolved; return intent; });

// board-import writes INTENT here (not board.json.audio_cues); enrichment and
// resolution blocks survive by id only while their cue's intent is unchanged.
export function writeCuesIntent(dir, boardFile) {
  const tl = readIROrEmpty(dir), grid = gridOf(tl);
  const cues = soundIntent(boardFile);
  const old = loadCues(dir);
  const byId = new Map((old?.cues ?? []).map(c => [c.id, c]));
  const merged = cues.map(c => {
    const prev = byId.get(c.id);
    const same = prev && F.canonicalJson(intentOf({ cues: [prev] })[0]) === F.canonicalJson(c);
    return same && prev.resolved ? { ...c, resolved: prev.resolved } : c;
  });
  const doc = {
    version: '1.0', generated_from: 'board.xlsx#sound',
    note: 'GENERATED — edit the spreadsheet, run: astalene board <dir>. Resolution and enrichment are engine-written and overwritten on the next resolve.',
    grid, cues: merged, ...(old?.enrichment ? { enrichment: old.enrichment } : {}),
  };
  const p = cuesPath(dir);
  const changed = !fs.existsSync(p) || F.canonicalJson(JSON.parse(fs.readFileSync(p, 'utf8'))) !== F.canonicalJson(doc);
  if (changed) writeCues(dir, doc);
  return { changed, count: cues.length };
}

/* ---- checks / linter (Q2 mitigation, §6.2 rules, Q16 grid cross-check) ---- */
const platformManifest = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'sfx', 'manifest.json'), 'utf8'));
function assetLicenseFindings(doc) {
  const out = [];
  const manifest = platformManifest();
  const bundled = new Set(manifest.bundled.map(b => b.file));
  for (const c of doc.cues ?? []) {
    const a = c.asset;
    if (!a?.path) continue;
    if (/:\/\//.test(a.path)) {
      out.push(F.finding('cues.asset-license', 'error', `cue ${c.id}: asset ${a.path} is a URL`,
        'cue assets are local-only: vendor a file into the project or assets/sfx/', { at: c.id }));
      continue;
    }
    if (a.path.startsWith('assets/sfx/')) {
      const rel = a.path.slice('assets/sfx/'.length);
      if (!bundled.has(rel) && !fs.existsSync(path.join(ROOT, 'assets', 'sfx', rel)))
        out.push(F.finding('cues.asset-unknown', 'warn', `cue ${c.id}: ${a.path} is not in assets/sfx/manifest (license coverage unknown)`,
          'use a manifest-listed asset or declare license + source on the cue', { at: c.id }));
      continue;
    }
    if (!a.license || !a.source)
      out.push(F.finding('cues.asset-license', 'error', `cue ${c.id}: asset ${a.path} escapes assets/sfx/ without license + source`,
        `add "license" and "source" to cue ${c.id}'s asset (or move it under assets/sfx/)`, { at: c.id }));
  }
  return out;
}
export function checkCues(dir, { boardFile } = {}) {
  const findings = [];
  const doc = loadCues(dir);
  const tl = readIROrEmpty(dir);
  const bx = boardFile ?? path.join(dir, 'board.xlsx');
  const hasSound = fs.existsSync(bx) && !!XLSX.readFile(bx).Sheets.sound;
  if (!doc) {
    if (hasSound) findings.push(F.finding('cues.missing', 'info', 'no cues.json for a project with a sound sheet',
      'run: astalene board <dir> (or astalene cues <dir> migrate for legacy board.json.audio_cues)'));
    return findings;
  }
  findings.push(...assetLicenseFindings(doc));
  if (!validateCues(doc)) findings.push(F.finding('cues.schema', 'error',
    `cues.json violates schemas/cues.schema.json: ${(validateCues.errors ?? []).map(e => `${e.instancePath || '/'} ${e.message}`).join('; ')}`,
    'fix the schema violations (codes, anchors, asset license/source) or regenerate the intent'));
  const grid = gridOf(tl);
  if (doc.grid?.kind !== grid.kind) findings.push(F.finding('cues.grid-mismatch', 'error',
    `cues.json grid ${doc.grid?.kind} != IR audio.sync.grid ${grid.kind}`,
    'set IR audio.sync.grid (astalene migrate) or regenerate cues.json from the sheet', { evidence: { cues: doc.grid?.kind, ir: grid.kind } }));
  if (hasSound) {
    const expected = soundIntent(bx);
    if (F.canonicalJson(intentOf(doc)) !== F.canonicalJson(expected))
      findings.push(F.finding('cues.stale', 'error',
        'cues.json intent does not match board.xlsx#sound (canonical compare)',
        'regenerate the intent: astalene board <dir>', { evidence: { cues: doc.cues.length, sheet: expected.length } }));
  }
  for (const c of doc.cues ?? [])
    if (!c.anchor) findings.push(F.finding('cues.anchor-less', 'info',
      `cue ${c.id} has no anchor: its t is treated as absolute (legacy)`,
      'add an anchor (beat/onset/word) if this cue should follow upstream timings', { at: c.id }));
  const verify = doc.enrichment?.verify;
  const mp = masterPath(dir, tl);
  const currentMaster = fs.existsSync(mp) ? sha256(fs.readFileSync(mp)) : null;
  if (verify?.master_sha256 && verify.master_sha256 !== currentMaster)
    findings.push(F.finding('cues.verify-stale', 'warn',
      'verification binds to a different master_sha256 - it counts as absent',
      're-run: astalene cues <dir> verify --force'));
  return findings;
}

/* ---- resolution (§8.1) ---- */
export function resolveCue(cue, ctx) {
  const anchor = cue.anchor ?? { type: 'absolute' };
  let t;
  switch (anchor.type) {
    case 'beat': {
      if (!ctx.grid.bpm) throw cueError('cues.bpm-missing', `cue ${cue.id}: beat anchor but audio.sync/grid has no bpm`);
      const near = anchor.near_t ?? cue.t;
      t = Math.round((near * ctx.grid.bpm) / 60) * (60 / ctx.grid.bpm);
      break;
    }
    case 'onset': {
      const win = (anchor.search_ms ?? 250) / 1000;
      const center = anchor.near_t ?? cue.t;
      const cands = ctx.onsets.filter(o => Math.abs(o.t - center) <= win);
      if (!cands.length) throw cueError('cues.anchor-unresolved',
        `cue ${cue.id}: no onset within ±${win}s of ${center} (${anchor.ref ?? 'audio.bed'})`);
      t = cands.sort((a, b) => a.strength !== b.strength ? b.strength - a.strength : Math.abs(a.t - center) - Math.abs(b.t - center))[0].t;
      break;
    }
    case 'word': {
      if (anchor.index == null && !anchor.regex)
        throw cueError('cues.bad-anchor', `cue ${cue.id}: word anchor needs index or regex (an empty regex would match the first word)`);
      const m = ctx.words.find(w => anchor.index != null ? w.i === anchor.index
        : new RegExp(anchor.regex, 'i').test(w.text));
      if (!m) throw cueError('cues.anchor-unresolved', `cue ${cue.id}: word ${anchor.regex ?? anchor.index} not found`);
      t = m.start; break;
    }
    default: t = cue.t;
  }
  const frame = Math.round(t * ctx.fps) + (anchor.delta_frames ?? 0);
  return { frame, t: frame / ctx.fps };
}
function loadOnsets(dir, ref) {
  const r = String(ref ?? 'audio.bed');
  const rel = r.startsWith('audio.') ? `audio/${r.slice('audio.'.length)}` : r;
  const jsonRel = rel.endsWith('.onsets.json') ? rel : rel.replace(/\.(wav|mp3|flac|ogg|mp4)$/, '') + '.onsets.json';
  const jp = path.join(dir, jsonRel);
  const wavRel = jsonRel.replace(/\.onsets\.json$/, '') + '.wav';
  if (fs.existsSync(jp)) {
    const raw = fs.readFileSync(jp, 'utf8');
    return { onsets: JSON.parse(raw).onsets ?? [], sha: sha256(raw),
      bed: { path: wavRel, sha256: fs.existsSync(path.join(dir, wavRel)) ? sha256(fs.readFileSync(path.join(dir, wavRel))) : null, onsets_ref: jsonRel } };
  }
  // the wav for measurement is jsonRel with the onsets suffix swapped for .wav —
  // recomputing from `rel` here dropped the extension (audio.alt → audio/alt),
  // so measuring from a wav that had no cached onsets.json could never work.
  const wav = wavRel;
  const wp = path.join(dir, wav);
  if (!fs.existsSync(wp)) return { onsets: [], sha: null, bed: null };
  const res = py(ONSETS_PY, [wp, '--json', '--top', '200', '--min-gap', '0.05']);
  if (res.code) return { onsets: [], sha: null, bed: null };
  const raw = JSON.stringify(JSON.parse(res.stdout), null, 2) + '\n';
  atomicWrite(jp, () => raw); // cache the measurement as a generated artifact
  return { onsets: JSON.parse(raw).onsets ?? [], sha: sha256(raw),
    bed: { path: wav, sha256: sha256(fs.readFileSync(wp)), onsets_ref: jsonRel } };
}
function loadWords(dir) {
  const d = path.join(dir, 'audio');
  const files = fs.existsSync(d) ? fs.readdirSync(d).filter(f => f.endsWith('.words.json')).sort() : [];
  const words = [], hashes = [];
  let seq = 0;
  for (const f of files) {
    const raw = fs.readFileSync(path.join(d, f), 'utf8');
    hashes.push(sha256(raw));
    for (const w of JSON.parse(raw).words ?? [])
      words.push({ ...w, i: w.i ?? seq++, text: String(w.text), start: +w.start, end: +w.end });
  }
  return { words, sha: sha256(F.canonicalJson(hashes)) };
}
export function resolveCues(dir, { dryRun = false } = {}) {
  const doc = loadCues(dir);
  if (!doc) return { findings: [F.finding('cues.missing', 'error', 'no cues.json - run: astalene board <dir>',
    'generate the cue intent from board.xlsx#sound')], written: false, changed: false };
  const tl = readIR(dir), grid = gridOf(tl), fps = fpsOf(tl);
  const findings = checkCues(dir);
  if (findings.some(f => f.severity === 'error')) return { findings, written: false, changed: false };

  let changed = false;
  if (F.canonicalJson(doc.grid) !== F.canonicalJson(grid)) { doc.grid = grid; changed = true; }
  // per-ref onset sets: cues may reference different audio files; resolving all
  // of them against cue #1's ref silently misresolved every other ref (defect #5)
  const onsetCues = (doc.cues ?? []).filter(c => c.anchor?.type === 'onset');
  const refs = [...new Set(onsetCues.map(c => String(c.anchor?.ref ?? 'audio.bed')))];
  const onsetsByRef = new Map(refs.map(ref => [ref, loadOnsets(dir, ref)]));
  const bedRes = onsetsByRef.get('audio.bed') ?? onsetsByRef.get(refs[0]) ?? { onsets: [], sha: null, bed: null };
  const wordsRes = loadWords(dir);
  for (const ref of refs) if (!onsetsByRef.get(ref).onsets.length)
    findings.push(F.finding('cues.onsets-missing', 'error', `onset anchor ref ${ref}: no onsets could be measured`,
      `add audio for ${ref} (or a measured ${ref.replace(/\.(wav|mp3|flac|ogg|mp4)$/, '')}.onsets.json) and re-run resolve`));
  if (bedRes.bed && F.canonicalJson(doc.enrichment?.music?.bed) !== F.canonicalJson(bedRes.bed)) {
    doc.enrichment ??= {}; doc.enrichment.music = { bed: bedRes.bed }; changed = true;
  }
  let wouldResolve = 0;
  for (const c of doc.cues ?? []) {
    const ref = c.anchor?.type === 'onset' ? String(c.anchor.ref ?? 'audio.bed') : null;
    if (ref && refs.length && !onsetsByRef.get(ref)?.onsets.length) continue; // per-ref error already raised
    const res = ref ? onsetsByRef.get(ref) : { onsets: [], sha: null };
    const ctx = { fps, grid, words: wordsRes.words, onsets: res?.onsets ?? [] };
    const intent = { ...c }; delete intent.resolved;
    const hash = sha256(F.canonicalJson({ intent, grid, fps, onsets_ref_sha: res?.sha ?? null, words_sha: wordsRes.sha }));
    if (c.resolved?.by_input_hash === hash) continue;
    try {
      const r = resolveCue(c, ctx);
      c.resolved = { frame: r.frame, t: r.t, resolved_by: 'engine/cues.mjs', at: new Date().toISOString(), by_input_hash: hash };
      changed = true; wouldResolve++;
    } catch (e) {
      findings.push(F.finding(e.code ?? 'cues.anchor-unresolved', 'error', e.message,
        e.code === 'cues.bpm-missing' ? 'set audio.sync.bpm (grid=beat) then astalene migrate'
          : e.code === 'cues.bad-anchor' ? 'set anchor.regex or anchor.index in board.xlsx#sound, then resolve again'
            : 'fix the anchor regex/ref/search_ms or the referenced audio, then resolve again', { at: c.id }));
    }
  }
  if (dryRun) findings.push(F.finding('cues.dry-run', 'info',
    `dry-run: ${wouldResolve} cue(s) would resolve; no files written`, 'run without --dry-run to execute',
    { evidence: { would_resolve: wouldResolve } }));
  const written = !dryRun && changed && !findings.some(f => f.severity === 'error');
  if (written) writeCues(dir, doc);
  const resolved = (doc.cues ?? []).filter(c => c.resolved).length;
  findings.push(F.finding('cues.resolved', 'info',
    `cues: ${doc.cues?.length ?? 0} cues · ${resolved} resolved${written ? ' · written' : dryRun ? ' · dry-run' : ' · unchanged'}`,
    'review the resolved frames against the sheet before rendering'));
  return { findings, written, changed, doc };
}

/* ---- post-render verification (§8.1 tolerance table) ---- */
export function verifyCues(dir, master, { force = false } = {}) {
  const doc = loadCues(dir);
  if (!doc) return { findings: [F.finding('cues.missing', 'error', 'no cues.json to verify',
    'run: astalene board <dir>')], results: null, written: false };
  const tl = readIR(dir);
  const mp = master ?? masterPath(dir, tl);
  const hash = fs.existsSync(mp) ? sha256(fs.readFileSync(mp)) : null;
  if (!fs.existsSync(mp)) return { findings: [F.finding('cues.master-missing', 'error', `master not found: ${mp}`,
    'render the master first, or pass an explicit --master')], results: null, written: false };
  const prior = doc.enrichment?.verify;
  if (prior?.master_sha256 && prior.master_sha256 !== hash && !force)
    return { findings: [F.finding('cues.verify-stale', 'warn',
      `verify block is bound to master ${String(prior.master_sha256).slice(0, 12)} but the master is ${hash.slice(0, 12)} - verification counts as absent`,
      're-run: astalene cues <dir> verify --force')], results: null, written: false };

  const tmp = path.join(dir, 'out', `.cues-verify-${process.pid}.wav`);
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  try {
    const conv = sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp, '-vn', '-ac', '1', '-ar', '48000', tmp]);
    if (conv.code) return { findings: [F.finding('cues.audio-extract', 'error', 'could not extract 48k mono wav from the master',
      'check the master has an audio stream')], results: null, written: false };
    const res = py(ONSETS_PY, [tmp, '--json', '--top', '400', '--min-gap', '0.02']);
    if (res.code) return { findings: [F.finding('cues.onsets-missing', 'error', 'onsets.py --json failed on the master audio',
      'check python3 + numpy (config/env-doctor.mjs)')], results: null, written: false };
    // Only STRONG onsets count as an acoustic signature (Q2/D9 lineage): a pad's
    // micro-rises must not make a deliberately misplaced cue look aligned.
    const allOnsets = JSON.parse(res.stdout).onsets ?? [];
    const maxStrength = Math.max(0, ...allOnsets.map(o => o.strength ?? 0));
    const onsets = allOnsets.filter(o => (o.strength ?? 0) >= 0.25 * maxStrength);
    const fps = fpsOf(tl), tolFrames = doc.grid?.tolerance_frames ?? 2;
    const findings = [], results = [];
    for (const c of doc.cues ?? []) {
      const a = c.anchor ?? { type: 'absolute' };
      // word/absolute cues have no declared acoustic signature: honest manual scope
      if (c.kind !== 'sfx' && a.type !== 'onset') {
        results.push({ id: c.id, ok: null, found_t: null, off_frames: null, verify: 'manual' });
        continue;
      }
      if (!c.resolved) findings.push(F.finding('cues.unresolved', 'error', `cue ${c.id} is not resolved`,
        'run: astalene cues <dir> resolve', { at: c.id }));
      const expected = c.resolved?.t ?? c.t;
      let tol = tolFrames;
      if (c.kind === 'music' && a.type === 'beat') tol = 1;
      if (a.type === 'word') tol = 0;
      let best = null;
      for (const o of onsets) if (!best || Math.abs(o.t - expected) < Math.abs(best.t - expected)) best = o;
      const off = best ? Math.round((best.t - expected) * fps) : null;
      const ok = best !== null && Math.abs(off) <= tol;
      results.push({ id: c.id, ok, found_t: best?.t ?? null, off_frames: off, verify: 'acoustic' });
      if (!ok) {
        const delta = a.delta_frames ?? 0;
        const fix = best
          ? `shift ${c.id} delta_frames by ${off >= 0 ? '+' : ''}${off}f (currently ${delta}; measured onset ${best.t.toFixed(3)}s)`
          : `no acoustic onset found near ${expected}s - check the cue asset landed in the mix`;
        findings.push(F.finding('cues.miss', 'error',
          `cue ${c.id}: expected ${expected.toFixed(3)}s, nearest onset ${best ? best.t.toFixed(3) + 's' : 'none'} (off ${off} frames, tolerance ±${tol})`,
          fix, { at: String(c.resolved?.frame ?? c.t), evidence: { id: c.id, expected_t: expected, found_t: best?.t ?? null, off_frames: off, tolerance_frames: tol } }));
      }
    }
    doc.enrichment ??= {};
    doc.enrichment.verify = { ran_at: new Date().toISOString(), master_sha256: hash, results };
    writeCues(dir, doc);
    const verified = results.filter(r => r.ok === true).length;
    const miss = results.filter(r => r.ok === false).length;
    const manual = results.filter(r => r.verify === 'manual').length;
    findings.push(F.finding('cues.verified', 'info',
      `cues: ${doc.cues.length} cues · ${verified} verified · ${miss} miss · ${manual} manual`,
      'manual cues are human-checked at the final gate; each miss carries its fix hint',
      { evidence: { verified, miss, manual, master_sha256: hash, strong_onsets: onsets.length } }));
    return { findings, results, written: true, counts: { verified, miss, manual } };
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

/* ---- migration: board.json.audio_cues -> cues.json, IR 0.3 -> 0.4 ---- */
export function migrateCues(dir) {
  const findings = [];
  if (loadCues(dir)) {
    findings.push(F.finding('cues.migrate-noop', 'info', 'cues.json already exists - nothing to migrate',
      'run: astalene cues <dir> check'));
    return { findings, written: false };
  }
  const bp = path.join(dir, 'board.json');
  const board = fs.existsSync(bp) ? JSON.parse(fs.readFileSync(bp, 'utf8')) : {};
  const legacy = board.audio_cues;
  if (!Array.isArray(legacy) || !legacy.length) {
    findings.push(F.finding('cues.migrate-nothing', 'info', 'no legacy board.json.audio_cues to migrate',
      'run: astalene board <dir> to generate cues.json from the sound sheet'));
    return { findings, written: false };
  }
  const cues = legacy.map((c, i) => ({
    id: `c${i + 1}`, t: +c.t, kind: String(c.kind),
    event: c.event ?? '', spec: c.spec ?? '', sync_to: c.sync_to ?? '',
  }));
  const roundTrip = cues.map(({ t, kind, event, spec, sync_to }) => ({ t, kind, event, spec, sync_to }));
  if (F.canonicalJson(roundTrip) !== F.canonicalJson(legacy)) {
    findings.push(F.finding('cues.migrate-diff', 'error',
      `legacy audio_cues do not round-trip (extra/odd fields): ${F.canonicalJson(legacy).slice(0, 240)}`,
      'normalize board.json.audio_cues by hand (or run: astalene board <dir>) before migrating'));
    return { findings, written: false };
  }
  const doc = {
    version: '1.0', generated_from: 'board.json#audio_cues (migrated)',
    note: 'GENERATED — edit the spreadsheet, run: astalene board <dir>. Resolution and enrichment are engine-written.',
    grid: gridOf(readIROrEmpty(dir)), cues,
  };
  writeCues(dir, doc);
  const clean = { ...board };                 // deprecated field: strip only after a clean round-trip
  delete clean.audio_cues;
  atomicWrite(bp, () => JSON.stringify(clean, null, 2) + '\n');
  findings.push(F.finding('cues.migrated', 'info', `migrated ${cues.length} cues to ${path.basename(cuesPath(dir))}; board.json.audio_cues removed`,
    'run: astalene cues <dir> resolve'));
  return { findings, written: true };
}
export function migrateIR(dir) {
  const findings = [];
  const p = irPath(dir), tl = readIR(dir);
  const scenes = tl.scenes ?? [];
  const done = tl.version === '0.4' && tl.audio?.sync && tl.audio?.cues_ref && scenes.every(s => s.transition);
  if (done) findings.push(F.finding('migrate.noop', 'info', 'IR is already v0.4 (additive fields present)',
    'run: astalene status <dir>'));
  else {
    tl.version = '0.4';
    tl.audio ??= {};
    tl.audio.sync ??= syncFromHints(tl, dir);
    tl.audio.cues_ref ??= 'cues.json';
    for (const s of scenes) s.transition ??= { type: 'cut' };
    atomicWrite(p, () => JSON.stringify(tl, null, 2) + '\n');
    findings.push(F.finding('migrate.ir', 'info', `IR ${p} -> v0.4 (sync ${tl.audio.sync.grid}, cues_ref ${tl.audio.cues_ref}, ${scenes.length} scene transitions)`,
      'run: astalene cues <dir> check'));
  }
  findings.push(...migrateCues(dir).findings); // idempotent, offered never forced
  return { findings };
}

/* ---- CLI (FR-1: --json envelope, exit 1 iff error; human text preserved) ---- */
function main(argv = process.argv.slice(2)) {
  const [dir, sub, ...rest] = argv;
  const json = rest.includes('--json'), force = rest.includes('--force'), dryRun = rest.includes('--dry-run');
  const master = (() => { const i = rest.indexOf('--master'); return i >= 0 ? rest[i + 1] : undefined; })();
  if (!dir || !sub || !['resolve', 'verify', 'check', 'migrate'].includes(sub)) {
    console.error('cues: usage: cues.mjs <project-dir> resolve|verify|check|migrate [--json] [--force] [--dry-run] [--master f] [--ir]');
    return 2;
  }
  const project = path.basename(path.resolve(dir));
  let findings = [], extra = {};
  if (sub === 'resolve') {
    const r = resolveCues(dir, { dryRun });
    findings = r.findings;
  } else if (sub === 'verify') {
    const r = verifyCues(dir, master, { force });
    findings = r.findings;
    extra = { results: r.results, counts: r.counts ?? null };
  } else if (sub === 'check') {
    findings = checkCues(dir);
  } else {
    findings = (rest.includes('--ir') ? migrateIR(dir) : migrateCues(dir)).findings;
  }
  if (json) F.emit('cues', project, findings, { json: true, extra });
  else {
    console.log(`cues ${sub}: ${project}`);
    F.emit('cues', project, findings, { json: false });
  }
  return F.exitCode(findings);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
