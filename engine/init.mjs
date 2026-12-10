#!/usr/bin/env node
// Scaffold a new video project: the template the convention was missing.
//   node engine/init.mjs <slug> [--dir projects] [--aspect 16:9] [--fps 30] [--duration 16]
// Creates <dir>/<slug>/ with brief/concepts/board stubs, timeline.json (gates pending),
// a seek(t) page skeleton with the contract pre-wired, and vendored motion-kit.js.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { draftPackBanner } from './gates-lib.mjs';
import * as XLSXns from 'xlsx';
const XLSX = XLSXns.default ?? XLSXns;

const ENGINE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(ENGINE);
const argv = process.argv.slice(2);
const slug = argv.find(a => !a.startsWith('--'));
if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) { console.error('init: usage: init.mjs <slug> [--dir projects] [--aspect 16:9] [--fps 30] [--duration 16]'); process.exit(2); }
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const dirArg = opt('dir', 'projects');
const ASPECTS = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350], '21:9': [1920, 822] };
const aspect = opt('aspect', '16:9');
if (!ASPECTS[aspect]) { console.error(`init: aspect must be one of ${Object.keys(ASPECTS).join(', ')}`); process.exit(2); }
const [w, h] = ASPECTS[aspect];
const fps = opt('fps', '30'), duration = opt('duration', '16');
if (!Number.isFinite(+fps) || !Number.isFinite(+duration)) { console.error('init: --fps and --duration must be numbers'); process.exit(2); }
const backend = opt('backend', 'hyperframes');
if (!['hyperframes', 'seek'].includes(backend)) { console.error('init: --backend must be hyperframes or seek'); process.exit(2); }
const genre = opt('genre', '');
const GENRE_DEFAULTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'genre-defaults.json'), 'utf8'));
const TONE_CELLS = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'tone-cells.json'), 'utf8'));
const sync = { ...GENRE_DEFAULTS.backends[backend], ...(GENRE_DEFAULTS.genres[genre] ?? {}) };
if (sync.grid !== 'beat') delete sync.bpm; // bpm required iff grid=beat (IR v0.4 schema)
if (genre && !GENRE_DEFAULTS.genres[genre]) console.log(`init: genre "${genre}" has no sync default - using ${backend} backend default (${sync.grid})`);
// S10: draft packs warn but never block a pilot (EVALS philosophy).
const packBanner = draftPackBanner(genre);
if (packBanner) console.log(packBanner);
const dir = path.resolve(ROOT, dirArg, slug);
if (fs.existsSync(dir)) { console.error(`init: ${dir} already exists`); process.exit(1); }
fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
fs.mkdirSync(path.join(dir, 'stills'), { recursive: true });
fs.copyFileSync(path.join(ENGINE, 'motion-kit.js'), path.join(dir, 'motion-kit.js'));

fs.writeFileSync(path.join(dir, 'brief.md'), `# Brief: ${slug}

- **Subject**: (what is this film about?)
- **Audience**: (who watches, where does it play?)
- **Goal**: (the one thing viewers should know/feel/do)
- **Duration**: ${duration} s · ${w}x${h} @ ${fps} fps · ${aspect}
- **CTA**: (end card text)
- **Tone**: (three adjectives)
- **Constraints**: local-only assets; synthesized audio; ${aspect}
- **Proof points**: (2-3 claims the film can actually support)
- **Scene contract**: skills/core/SCENE-CONTRACT.md — after the board gate: astalene new -> astalene board -> astalene compile; author ONE scenes/<id>/ folder per agent, never shared files
`);
fs.writeFileSync(path.join(dir, 'concepts.md'), `# Concepts (stage 2 — GATE 1 pending)

## A — (name)
(mechanism in 2-3 sentences; what makes it distinct; main risk)

## B — (name)
(...)

## C — (name)
(...)
`);
// board.xlsx is the human planning surface (Excel/LibreOffice); board.json is generated
const boardRows = [
  ['id', 'in', 'out', 'text', 'intent', 'cut', 'motion', 'refs', 'vo'],
  ['s1', 0, 3, 'example: $ astalene new promo', 'cold open: prompt types on', 'hard', 'type-on|cursor blink', '', ''],
  ['s2', 3, 6, 'example: gate 1/3 HUMAN APPROVED', 'pipeline answers; >5s needs hold in intent', 'hard', 'type-on|highlight', '', ''],
];
const wbT = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wbT, XLSX.utils.aoa_to_sheet(boardRows), 'board');
XLSX.utils.book_append_sheet(wbT, XLSX.utils.aoa_to_sheet([
  ['t', 'kind', 'event', 'spec', 'sync_to', 'anchor', 'ref', 'near_t', 'delta_frames', 'search_ms', 'index', 'regex', 'asset'],
  [0, 'music', 'bed starts', 'DELETE ME: mood + instrumentation spec', 'film start', 'absolute', '', '', '', '', '', '', ''],
  [4, 'sfx', 'act turn', 'DELETE ME: sound description', 'cut at 4s', 'beat', '', '', '', '', '', '', ''],
]), 'sound');
XLSX.utils.book_append_sheet(wbT, XLSX.utils.aoa_to_sheet([
  ['board.xlsx — the human planning sheet (edit THIS, never board.json)'],
  [''],
  ['required columns', 'id, in, out, text, intent'],
  ['optional columns', 'cut (hard | shader:<name>), motion (| separated), refs, vo'],
  ['reading budgets', '0 words ≥1.5s · ≤3 words ≥2s · ≤10 words ≥3s · ≤20 words ≥4s · ≤35 words ≥6s · else split'],
  ['ceiling', '>5s per section needs a named reason ("hold") in intent'],
  ['sound sheet', 'columns: t, kind (music|sfx|ambience|vo), event, spec, sync_to + optional anchor/ref/near_t/delta_frames/search_ms/index/regex/asset'],
  ['sound sheet examples', 'the two DELETE ME rows are examples - delete them, then: astalene board <project-dir> writes cues.json intent'],
  ['cue anchors', 'beat | onset | word | absolute; see Q2 of the v0.4 spec'],
  ['convert', 'astalene board <project-dir>'],
]), 'notes');
XLSX.writeFile(wbT, path.join(dir, 'board.xlsx'));

// Q7/S7: canonical style is JSON; MOTION.md is a one-way render for humans.
// ASK ME placeholders are schema-valid so style lint can report them as errors
// (style.ask-me-open) until the brand intake is filled.
fs.mkdirSync(path.join(dir, 'style'), { recursive: true });
const cell = TONE_CELLS.cells[TONE_CELLS.default];
fs.writeFileSync(path.join(dir, 'style', 'MOTION.json'), JSON.stringify({
  version: '1.0',
  note: 'EDIT THIS: canonical motion language (Q7). Run: astalene style <dir> render for the human MOTION.md.',
  tone: 'ASK ME', tone_overrides: {},
  base_unit_ms: cell.base_unit_ms, easing_family: ['ASK ME'],
  enter_policy: 'ASK ME', transition_family: 'ASK ME',
  stagger_rhythm_ms: cell.stagger_rhythm_ms, hold_discipline: 'ASK ME',
  overshoot_budget: cell.overshoot_budget, damping_min: cell.damping_min,
  banned_defaults: [], waivers: [],
}, null, 2) + '\n');
fs.writeFileSync(path.join(dir, 'style', 'brand.json'), JSON.stringify({
  version: '1.0', note: 'EDIT THIS: brand intake (palette, type pair, voice, banned visuals).',
  palette: {
    bg: { hex: '#0d0f14', usage: 'ASK ME' },
    ink: { hex: '#eef2f5', usage: 'ASK ME' },
    accent: { hex: '#8a7cf6', usage: 'ASK ME' },
  },
  type: { display: 'ASK ME', data: 'ASK ME', display_weight: 400, data_weight: 700 },
  logos: [], voice: ['ASK ME', 'ASK ME', 'ASK ME'], banned_visuals: [],
}, null, 2) + '\n');

const tl = {
  version: '0.4', project: slug,
  backend,
  ...(genre ? { genre } : {}),
  format: { width: w, height: h, fps: +fps, duration: +duration, aspect },
  color: { working: 'srgb', output: 'bt709', loudness: { target: -14, tp: -1.5, lra: 11 } },
  source: { page: 'index.html', contract: backend },
  // v0.4: declared sync substrate + generated cue artifact (Q16/Q1)
  audio: { sync, cues_ref: 'cues.json' },
  outputs: [
    { kind: 'mp4', path: 'out/video.mp4', crf: 18, subframes: 4 },
    { kind: 'filmcraft', path: `out/${slug}.fcproj` },
  ],
  // v0.4: no gates[] here - the approval ledger is append-only events in
  // gates.log.jsonl + packets/ review bundles (engine/gates-lib.mjs)
};
fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(tl, null, 2) + '\n');

if (backend === 'hyperframes') {
  const gsapSrc = path.join(ROOT, 'node_modules', 'gsap', 'dist', 'gsap.min.js');
  if (fs.existsSync(gsapSrc)) {
    fs.mkdirSync(path.join(dir, 'vendor'), { recursive: true });
    fs.copyFileSync(gsapSrc, path.join(dir, 'vendor', 'gsap.min.js'));
  }
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html>
<!-- ${slug}: hyperframes composition (backend: hyperframes).
     Rules (skills/backends/hyperframes/SKILL.md): scenes tile end-to-end; framework owns
     clip visibility (no autoAlpha on .scene); deterministic tweens only; runtime is
     injected at render - only gsap is vendored locally. -->
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${w}, height=${h}" />
<script src="vendor/gsap.min.js"></script>
<style>
  :root {
    --bg: #0d0f14; --ink: #eef2f5; --accent: #8a7cf6; --muted: #7d8a94;
    --font-display: "DejaVu Sans", sans-serif; --font-data: "DejaVu Sans Mono", monospace;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${w}px; height: ${h}px; overflow: hidden; background: var(--bg);
               color: var(--ink); font-family: var(--font-display); }
  .scene { position: absolute; inset: 0; overflow: hidden; }
  .scene-content { width: 100%; height: 100%; padding: ${Math.round(h * 0.13)}px ${Math.round(w * 0.08)}px;
                   display: flex; flex-direction: column; justify-content: center; gap: 28px; }
  .display { font-weight: 800; line-height: 1.05; letter-spacing: -2px; }
</style>
</head>
<body>
  <div id="main" data-composition-id="main" data-width="${w}" data-height="${h}" data-start="0" data-duration="${duration}">
    <div class="scene clip" id="s1" data-start="0" data-duration="${Math.max(2, Math.round(+duration / 2))}" data-track-index="0">
      <div class="scene-content">
        <h1 id="s1-title" class="display">${slug}</h1>
      </div>
    </div>
    <div class="scene clip" id="s2" data-start="${Math.max(2, Math.round(+duration / 2))}" data-duration="${Math.max(2, +duration - Math.max(2, Math.round(+duration / 2)))}" data-track-index="0" style="visibility:hidden;">
      <div class="scene-content">
        <h2 id="s2-title" class="display">scene 2</h2>
      </div>
    </div>
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
    tl.from("#s1-title", { y: 60, autoAlpha: 0, duration: 0.7, ease: "expo.out" }, 0.2);
    tl.to("#s1-title", { scale: 1.02, duration: 2.2, ease: "none" }, 0.9);
    tl.from("#s2-title", { y: 40, autoAlpha: 0, duration: 0.6, ease: "power3.out" }, ${Math.max(2, Math.round(+duration / 2))} + 0.2);
    window.__timelines = { main: tl };
  </script>
</body>
</html>
`);
  console.log(`init: ${dir} (backend: hyperframes, gsap vendored)`);
} else {
  fs.copyFileSync(path.join(ENGINE, 'motion-kit.js'), path.join(dir, 'motion-kit.js'));

fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html>
<!-- ${slug}: seek(t) page. Contract: pure function of t; harness waits for fonts + READY.
     Rules (skills/core/SKILL.md): no Math.random/Date/performance.now in seek paths;
     visibility via M.vis + M.apply (never CSS display:none); transforms only. -->
<html><head><meta charset="utf-8"><style>
  html,body{margin:0;background:#0d0f14}
  #stage{position:relative;width:${w}px;height:${h}px;background:#0d0f14;overflow:hidden;
         font-family:'DejaVu Sans',sans-serif;color:#e8ecef}
  #stage *{margin:0}
  #card{position:absolute;left:${Math.round(w / 6)}px;top:${Math.round(h / 3)}px;font-size:${Math.round(h / 9)}px;font-weight:800}
</style></head><body>
<div id="stage"><div id="card">${slug}</div></div>
<script src="motion-kit.js"></script>
<script>
'use strict';
const DUR = ${duration}, FPS = ${fps};
const card = document.getElementById('card');
window.seek = t => {
  const v = M.vis(t, 0.4, DUR - 1);
  M.apply(card, v) && (card.style.transform = \`translateY(\${((1 - v.a) * 30).toFixed(1)}px)\`);
};
window.DURATION = DUR; window.FPS = FPS;
document.fonts.ready.then(() => { window.seek(0); window.READY = true; });
window.seek(0);
</script></body></html>
`);
  console.log(`init: ${dir} (backend: seek, motion-kit vendored)`);
}

console.log(`  gates: ledger empty (gates.log.jsonl) - fill brief.md, then: astalene gates ${dirArg}/${slug} request brief`);
spawnSync('node', [path.join(ENGINE, 'board-import.mjs'), path.join(dir, 'board.xlsx'), dir], { stdio: 'inherit' });
console.log(`  next:  node bin/astalene.mjs gates ${dirArg}/${slug} status`);
console.log(`  loop:  ${backend === 'hyperframes' ? 'lint -> draft -> sheet -> master -> probe' : 'check -> stills -> sheet -> draft -> sheet -> master -> probe'}`);
console.log(`  style: style/{MOTION,brand}.json scaffolded (ASK ME) - fill before look gate; astalene style ${dirArg}/${slug} render`);
