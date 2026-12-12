#!/usr/bin/env node
// Board import: spreadsheet -> board.json. Humans plan in Excel/CSV, never in JSON.
//   node engine/board-import.mjs <board.xlsx|board.csv> <project-dir> [--check] [--json]
// Primary sheet: named "board" or the first sheet. Columns (case-insensitive):
//   id, in, out, text, intent            required
//   cut, motion, refs, vo                optional (motion/refs pipe-separated)
// Doctrine validation: overlapping windows = error; gaps, reading-time budgets and the
// 5s ceiling = warnings (from skills/core doctrine). Pacing (S11, skills/create/
// attention-pacing): a declared IR `pacing` band violated by the planned ASL = board.asl
// warn; runs of >=6 near-identical section lengths = board.pacing-flat warn (mechanical
// rhythm - the board IS the film's rhythm, so it is checked at planning time).
// Preserves non-section keys (look, audio_intent...) if board.json already exists. Marks output as generated.
// --check: validate + staleness check only (no write) - exit 0 if board.json matches
// the spreadsheet, 1 if stale or invalid. Staleness uses canonicalJson (D8), never
// JSON.stringify of parsed rows (key-order luck). Cues intent staleness is covered
// by checkCues() (cues.mjs) - the compare lives in ONE place, not duplicated here.
// Used by `gates require board`, `gates request board` and status.
// --json: findings envelope (board.* codes); exit 1 iff any error.
// S3: the sound sheet writes cues.json intent, NOT board.json.audio_cues (deprecated).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as XLSXns from 'xlsx';
import { canonicalJson, emit, exitCode, finding } from './findings.mjs';
import { checkCues, writeCuesIntent } from './cues.mjs';

const XLSX = XLSXns.default ?? XLSXns;

export function main(argv = process.argv.slice(2)) {
  const check = argv.includes('--check'), json = argv.includes('--json');
  const [file, dir] = argv.filter(a => !a.startsWith('--'));
  if (!file || !dir || !fs.existsSync(file)) {
    console.error('board-import: usage: board-import.mjs <board.xlsx|csv> <project-dir> [--check] [--json]');
    return 2;
  }
  const say = s => { if (!json) console.log(s); };
  const serr = s => { if (!json) console.error(s); };

  const wb = XLSX.readFile(file);
  const sheetName = wb.Sheets.board ? 'board' : wb.SheetNames[0];
  const norm = sheet => XLSX.utils.sheet_to_json(sheet, { defval: '' })
    .map(r => { const o = {}; for (const [k, v] of Object.entries(r)) o[String(k).trim().toLowerCase()] = typeof v === 'string' ? v.trim() : v; return o; })
    .filter(r => Object.values(r).some(v => v !== ''));
  const rows = norm(wb.Sheets[sheetName]);

  const findings = [];
  const err = (code, message, fix, extra = {}) => findings.push(finding(code, 'error', message, fix, extra));
  const warn = (code, message, fix, extra = {}) => findings.push(finding(code, 'warn', message, fix, extra));
  const need = ['id', 'in', 'out', 'text'];
  const out = [];
  for (const [i, r] of rows.entries()) {
    for (const k of need) if (r[k] === undefined || r[k] === '') {
      err('board.missing-column', `row ${i + 2}: missing '${k}'`, `add the '${k}' column to the board sheet`, { at: String(i + 2) });
    }
    const tin = +r.in, tout = +r.out;
    if (!Number.isFinite(tin) || !Number.isFinite(tout) || tout <= tin)
      err('board.bad-window', `row ${i + 2} (${r.id}): bad in/out '${r.in}'-'${r.out}'`,
        'in/out must be finite numbers with out > in', { at: String(r.id) });
    const words = String(r.text).split(/\s+/).filter(Boolean).length;
    const dur = tout - tin;
    // reading-time doctrine (skills/core): rough budget table
    const budget = words === 0 ? 1.5 : words <= 3 ? 2 : words <= 10 ? 3 : words <= 20 ? 4 : words <= 35 ? 6 : 8;
    if (dur > 5 && !/hold/i.test(String(r.intent ?? '')))
      warn('board.ceiling', `row ${i + 2} (${r.id}): ${dur.toFixed(1)}s > 5s ceiling (name a reason, e.g. 'hold', in intent)`,
        "shorten the section or name the 'hold' reason in intent", { at: String(r.id), evidence: { dur: +dur.toFixed(3) } });
    else if (dur + 0.01 < budget)
      warn('board.budget', `row ${i + 2} (${r.id}): ${words} words in ${dur.toFixed(1)}s — budget suggests ≥${budget}s`,
        `give this section ≥${budget}s or shorten its text`, { at: String(r.id), evidence: { words, dur: +dur.toFixed(3), budget } });
    out.push({
      id: String(r.id), in: tin, out: tout,
      cut: r.cut || undefined,
      text: String(r.text), intent: r.intent || '',
      motion: r.motion ? String(r.motion).split('|').map(s => s.trim()) : [],
      refs: r.refs ? String(r.refs).split('|').map(s => s.trim()) : [],
      ...(r.vo ? { vo: String(r.vo) } : {}),
    });
  }
  for (const a of out.slice(0, -1).keys()) {
    const cur = out[a], next = out[a + 1];
    if (next.in < cur.out - 1e-6)
      err('board.overlap', `overlap: ${cur.id} ends ${cur.out} after ${next.id} starts ${next.in}`,
        `move ${next.id}.in to ${cur.out} or shorten ${cur.id}.out`, { at: String(cur.id), evidence: { cur: cur.id, next: next.id } });
    else if (next.in > cur.out + 1e-6)
      warn('board.gap', `gap: ${cur.out} → ${next.in} between ${cur.id} and ${next.id}`,
        `close the gap (${cur.id}.out = ${next.id}.in) or name the hold`, { at: String(cur.id), evidence: { cur: cur.id, next: next.id } });
  }

  // ---- pacing checks (S11 attention-pacing): the board IS the film's rhythm
  if (out.length >= 2) {
    const durs = out.map(s => s.out - s.in);
    const mean = durs.reduce((a, b) => a + b, 0) / durs.length;
    const tlPath = path.resolve(dir, 'plan/json/timeline.json');
    let band = null;
    try { band = JSON.parse(fs.readFileSync(tlPath, 'utf8'))?.pacing ?? null; } catch { /* unreadable IR is lint's problem */ }
    if (band && Number.isFinite(band.asl_min) && Number.isFinite(band.asl_max) &&
        (mean < band.asl_min || mean > band.asl_max))
      warn('board.asl', `planned ASL ${mean.toFixed(2)}s outside the declared band [${band.asl_min}, ${band.asl_max}]`,
        're-shape the board (merge/split sections) or adjust the IR pacing block to the genre\'s real band',
        { evidence: { asl: +mean.toFixed(3), asl_min: band.asl_min, asl_max: band.asl_max, sections: durs.length } });
    const FLAT = 0.1, RUN = 6;
    for (let i = 0; i + RUN <= durs.length; i++) {
      const w = durs.slice(i, i + RUN);
      const wm = w.reduce((a, b) => a + b, 0) / RUN;
      if (Math.max(...w) <= wm * (1 + FLAT) && Math.min(...w) >= wm * (1 - FLAT)) {
        warn('board.pacing-flat', `sections ${out[i].id}… are near-identical in length (~${wm.toFixed(2)}s each) — mechanical rhythm`,
          'vary section lengths deliberately (skills/create/attention-pacing): stretch the beat that matters, compress the rest',
          { at: out[i].id, evidence: { run_mean: +wm.toFixed(3), sections: RUN } });
        break; // one flat-rhythm warning per board
      }
    }
  }

  const project = path.basename(path.resolve(dir));
  const finish = () => {
    if (json) emit('board-import', project, findings, { json: true });
    return exitCode(findings);
  };
  const printWarnings = () => {
    for (const f of findings.filter(f => f.severity === 'warn')) say(`  warn  ${f.message} [${f.code}]`);
  };

  // hard doctrine errors refuse to write anything (check or import)
  if (findings.some(f => f.severity === 'error')) {
    if (!json) {
      const errs = findings.filter(f => f.severity === 'error');
      serr('board-import FAILED:\n  ' + errs.map(f => `${f.message} [${f.code}]`).join('\n  '));
      printWarnings();
    }
    return finish();
  }

  const boardPath = path.resolve(dir, 'plan/json/board.json');
  const prev = fs.existsSync(boardPath) ? JSON.parse(fs.readFileSync(boardPath, 'utf8')) : {};

  if (check) {
    if (!json) printWarnings();
    const stale = !prev.sections || canonicalJson(prev.sections) !== canonicalJson(out);
    if (stale) {
      const msg = `board-import: STALE - board.json does not match ${path.basename(file)}; re-run: astalene board ${dir}`;
      err('board.stale', msg, `re-run: astalene board ${dir}`);
      if (!json) serr(`${msg} [board.stale]`);
    } else say(`board-import: check OK - board.json matches ${path.basename(file)} (${out.length} sections)`);
    findings.push(...checkCues(dir, { boardFile: file })); // single source for cues intent staleness
    return finish();
  }

  const board = {
    ...prev,
    generated_from: path.basename(file),
    note: 'GENERATED by board-import.mjs — edit the spreadsheet, not this file',
    sections: out,
  };
  const cueInfo = writeCuesIntent(dir, file); // S3 canonical path: cues.json intent
  if (canonicalJson(prev.sections) !== canonicalJson(out) || prev.generated_from !== board.generated_from) {
    fs.writeFileSync(boardPath, JSON.stringify(board, null, 2) + '\n');
    say(`board-import: ${boardPath} (${out.length} sections, ${out.at(-1)?.out}s total, ${cueInfo.count} audio cues) from ${board.generated_from}`);
  } else say('board-import: unchanged');
  if (cueInfo.changed) say(`board-import: cues.json (${cueInfo.count} cues) from ${path.basename(file)}#sound`);
  if (!json) printWarnings();
  return finish();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
