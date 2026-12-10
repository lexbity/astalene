#!/usr/bin/env node
// Word-anchored edit resolution (S9, Q11). Intent lives in board.xlsx#edit and
// stays human; resolution lives in generated edit-resolved.json. Transcripts are
// EXTERNAL artifacts (audio/<scene>.words.json) with recorded sha256; the engine
// never transcribes. Resolution failures are errors, never silent timings.
//   node engine/edit-resolve.mjs <dir> resolve|check [--json] [--force]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSXns from 'xlsx';
import * as F from './findings.mjs';
import { sha256File } from './gates-lib.mjs';
import { atomicWrite } from './ff.mjs';

const XLSX = XLSXns.default ?? XLSXns;
const FIX = {
  'edit.word-not-found': 'fix the regex or re-transcribe the scene (audio/<scene>.words.json)',
  'edit.bad-grammar': "use word:'regex'[±Nf], onset:<t>[±Nf], beat:[±N], or <seconds>",
  'edit.transcript-missing': 'add audio/<scene>.words.json (external transcript, per-render artifact)',
  'edit.transcript-stale': 're-transcribe; timings are per-render artifacts (hash mismatch)',
  'edit.onsets-missing': 'add audio/<scene>.onsets.json for an onset anchor (or use word/beat/seconds)',
  'edit.bpm-missing': 'declare audio.sync.bpm in timeline.json (IR v0.4)',
  'edit.stale': 're-run: astalene edit <dir> resolve',
  'edit.missing-sheet': 'add an "edit" sheet to board.xlsx (id, asset, scene, in, out, note)',
  'edit.ok': 'none needed', 'edit.noop': 'none needed', 'edit.check-ok': 'none needed',
};
const SEV = { 'edit.ok': 'info', 'edit.noop': 'info', 'edit.check-ok': 'info' };
const make = (code, message, extra = {}) => F.finding(code, SEV[code] ?? 'error', message, FIX[code], extra);

/* ---- grammar: word:'re'±Nf | onset:t±Nf | beat:±N | seconds ---- */
export function parseAnchor(expr) {
  const s = String(expr ?? '').trim();
  const delta = d => d ? parseInt(d, 10) : 0;
  let m = /^word:'([^']+)'([+-]\d+f)?$/.exec(s);
  if (m) return { type: 'word', regex: m[1], delta: delta(m[2]) };
  m = /^onset:([0-9]+(?:\.[0-9]+)?)([+-]\d+f)?$/.exec(s);
  if (m) return { type: 'onset', t: +m[1], delta: delta(m[2]) };
  m = /^beat:([+-]?\d+)$/.exec(s);
  if (m) return { type: 'beat', delta: +m[1] };
  m = /^([0-9]+(?:\.[0-9]+)?)$/.exec(s);
  if (m) return { type: 'absolute', t: +m[1] };
  throw new Error(`bad grammar: ${s}`);
}

function editRows(dir) {
  const xlsx = path.join(dir, 'board.xlsx');
  if (!fs.existsSync(xlsx)) return null;
  const wb = XLSX.readFile(xlsx);
  if (!wb.Sheets.edit) return null;
  return XLSX.utils.sheet_to_json(wb.Sheets.edit, { defval: '' }).map(r => {
    const o = {}; for (const [k, v] of Object.entries(r)) o[String(k).trim().toLowerCase()] = typeof v === 'string' ? v.trim() : v;
    return o;
  }).filter(r => Object.values(r).some(v => v !== ''));
}

function loadWords(dir, scene) {
  const p = path.join(dir, 'audio', `${scene}.words.json`);
  if (!fs.existsSync(p)) return null;
  return { words: (JSON.parse(fs.readFileSync(p, 'utf8')).words ?? []).map(w => ({ ...w, start: +w.start })),
    path: `audio/${scene}.words.json`, sha256: sha256File(p) };
}
function loadOnsets(dir, scene) {
  for (const rel of [`audio/${scene}.onsets.json`, 'audio/bed.onsets.json']) {
    const p = path.join(dir, rel);
    if (fs.existsSync(p)) return (JSON.parse(fs.readFileSync(p, 'utf8')).onsets ?? []).map(o => ({ ...o, t: +o.t }));
  }
  return null;
}

/* ---- resolution ---- */
export function resolveEdit(dir) {
  const p = path.resolve(dir);
  const rows = editRows(p);
  if (!rows) return { doc: null, findings: [make('edit.missing-sheet', 'board.xlsx has no edit sheet')] };
  const tl = fs.existsSync(path.join(p, 'timeline.json')) ? JSON.parse(fs.readFileSync(path.join(p, 'timeline.json'), 'utf8')) : {};
  const fps = +tl.format?.fps || 30;
  const findings = [], transcripts = {}, resolvedRows = [];
  const scenes = rows.map(r => r.scene).filter(Boolean);
  const defaultScene = scenes[0] ?? 's2';
  const docs = new Map();
  for (const scene of new Set(scenes.length ? scenes : [defaultScene])) {
    const w = loadWords(p, scene);
    if (!w) { findings.push(make('edit.transcript-missing', `no audio/${scene}.words.json`, { at: scene })); continue; }
    docs.set(scene, w); transcripts[scene] = { path: w.path, sha256: w.sha256 };
  }
  for (const r of rows) {
    const scene = r.scene ?? defaultScene;
    const onsets = loadOnsets(p, scene);
    const per = {};
    for (const side of ['in', 'out']) {
      const expr = r[side];
      let a;
      try { a = parseAnchor(expr); }
      catch { findings.push(make('edit.bad-grammar', `row ${r.id} ${side}: invalid grammar "${expr}"`, { at: String(r.id) })); continue; }
      if (a.type === 'word') {
        const w = docs.get(scene);
        if (!w) { findings.push(make('edit.transcript-missing', `row ${r.id} ${side}: no transcript for ${scene}`, { at: String(r.id) })); continue; }
        let re;
        try { re = new RegExp(a.regex, 'i'); }
        catch { findings.push(make('edit.bad-grammar', `row ${r.id} ${side}: invalid regex ${a.regex}`, { at: String(r.id) })); continue; }
        const hit = w.words.find(x => re.test(x.text));
        if (!hit) { findings.push(make('edit.word-not-found', `row ${r.id} ${side}: word '${a.regex}' not found in ${w.path}`,
          { at: String(r.id), evidence: { regex: a.regex, scene } })); continue; }
        per[`${side}_frame`] = Math.round(hit.start * fps) + a.delta;
      } else if (a.type === 'onset') {
        if (!onsets?.length) { findings.push(make('edit.onsets-missing', `row ${r.id} ${side}: no onset source for ${scene}`, { at: String(r.id) })); continue; }
        const near = onsets.reduce((best, o) => Math.abs(o.t - a.t) < Math.abs(best.t - a.t) ? o : best);
        per[`${side}_frame`] = Math.round(near.t * fps) + a.delta;
      } else if (a.type === 'beat') {
        const bpm = +tl.audio?.sync?.bpm;
        if (!bpm) { findings.push(make('edit.bpm-missing', `row ${r.id} ${side}: no bpm for beat anchor`, { at: String(r.id) })); continue; }
        per[`${side}_frame`] = Math.round(a.delta * 60 / bpm * fps);
      } else per[`${side}_frame`] = Math.round(a.t * fps);
    }
    if (per.in_frame == null || per.out_frame == null) continue;
    if (per.out_frame <= per.in_frame) findings.push(make('edit.bad-grammar', `row ${r.id}: out_frame <= in_frame`, { at: String(r.id) }));
    resolvedRows.push({ id: r.id, asset: r.asset ?? '', scene,
      intent: { in: r.in, out: r.out, sync_to: r.sync_to ?? '', note: r.note ?? '' },
      resolved: { in_frame: per.in_frame, out_frame: per.out_frame, fps } });
  }
  const doc = { version: '1.0', generated_from: 'board.xlsx#edit', note: 'GENERATED — edit the spreadsheet, run: astalene edit <dir> resolve',
    fps, transcripts, rows: resolvedRows };
  if (findings.some(f => f.severity === 'error')) return { doc: null, findings };
  const file = path.join(p, 'edit-resolved.json');
  if (fs.existsSync(file) && F.canonicalJson(JSON.parse(fs.readFileSync(file, 'utf8'))) === F.canonicalJson(doc)) {
    findings.push(make('edit.noop', 'edit-resolved.json intent and resolutions unchanged'));
  } else {
    atomicWrite(file, () => JSON.stringify(doc, null, 2) + '\n');
    findings.push(make('edit.ok', `edit-resolved.json written (${resolvedRows.length} rows)`));
  }
  return { doc, findings };
}

/* ---- check: intent staleness + transcript hashes (never re-resolves) ---- */
export function checkEdit(dir) {
  const p = path.resolve(dir), file = path.join(p, 'edit-resolved.json');
  const doc = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  if (!doc) return [make('edit.stale', 'no edit-resolved.json - run: astalene edit <dir> resolve')];
  const findings = [];
  const rows = editRows(p);
  if (!rows) findings.push(make('edit.missing-sheet', 'board.xlsx has no edit sheet'));
  else {
    const intent = rows.map(r => ({ id: r.id, in: r.in, out: r.out, sync_to: r.sync_to ?? '', note: r.note ?? '' }));
    const stored = (doc.rows ?? []).map(r => ({ id: r.id, ...r.intent }));
    if (F.canonicalJson(intent) !== F.canonicalJson(stored)) findings.push(make('edit.stale', 'edit-resolved.json intent differs from board.xlsx#edit (canonical compare)'));
  }
  for (const [scene, meta] of Object.entries(doc.transcripts ?? {})) {
    const cur = loadWords(p, scene);
    if (!cur || cur.sha256 !== meta.sha256) findings.push(make('edit.transcript-stale', `${scene}: transcript sha256 changed since resolution`,
      { at: scene, evidence: { pinned: meta.sha256, current: cur?.sha256 ?? null } }));
  }
  if (!findings.length) findings.push(make('edit.check-ok', 'edit intent and transcripts match'));
  return findings;
}

function main() {
  const argv = process.argv.slice(2);
  const dir = argv.find(a => !a.startsWith('--')), sub = argv[1];
  if (!dir || !['resolve', 'check'].includes(sub)) {
    console.error('edit: usage: edit-resolve.mjs <project-dir> resolve|check [--json] [--force]'); return 2;
  }
  const findings = sub === 'resolve' ? resolveEdit(dir).findings : checkEdit(dir);
  const project = JSON.parse(fs.readFileSync(path.join(path.resolve(dir), 'timeline.json'), 'utf8')).project ?? path.basename(path.resolve(dir));
  F.emit('edit', project, findings, { json: argv.includes('--json') });
  return F.exitCode(findings);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
