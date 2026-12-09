#!/usr/bin/env node
// Scene builder for scenes[] projects: render each scene to its own intermediate,
// sheet each scene, tile one combined per-scene review sheet (the single look gate artifact).
//   node engine/scene-build.mjs <project-dir> <draft|master>
// Scene kinds (IR scenes[] entries):
//   { id, page: "scenes/s1/index.html", backend?: "hyperframes"|"seek" }  -> composition scene
//     (backend defaults to the project backend; the scene folder is self-contained: vendor/, fonts)
//   { id, asset: "assets/gen/b-roll-1.mp4", in?, out? }                    -> external asset scene
//     (ComfyUI clips etc.; copied as the scene intermediate, trimmed at concat)
//   { id, path } only                                                      -> pre-rendered intermediate
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ENGINE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.dirname(ENGINE);
const HF = path.join(ROOT, 'node_modules', '.bin', 'hyperframes');
const [dir, mode] = [path.resolve(process.argv[2] ?? '.'), process.argv[3] ?? 'draft'];
const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'));
const scenes = tl.scenes ?? [];
if (!scenes.length) { console.error('scene-build: no scenes[] in timeline.json'); process.exit(2); }
const fmt = tl.format ?? {};
const outDir = path.join(dir, 'out', 'scenes');
fs.mkdirSync(outDir, { recursive: true });
const sh = (c, args, cwd) => { const r = spawnSync(c, args, { stdio: 'inherit', cwd }); return r.status ?? 1; };
const fail = m => { console.error('scene-build: ' + m); process.exit(1); };

for (const s of scenes) {
  const dest = path.join(outDir, `${s.id}.mp4`);
  s.path ??= path.relative(dir, dest);

  if (s.asset) {
    const a = path.resolve(dir, s.asset);
    if (!fs.existsSync(a)) fail(`scene ${s.id}: missing asset ${s.asset}`);
    fs.copyFileSync(a, dest);
    console.log(`scene-build: ${s.id} <- asset ${s.asset}`);
    continue;
  }
  if (!s.page) continue; // pre-rendered intermediate (path only)

  const sceneDir = path.resolve(dir, path.dirname(s.page));
  const backend = s.backend ?? tl.backend ?? 'hyperframes';
  if (backend === 'hyperframes') {
    if (!fs.existsSync(HF)) fail('hyperframes CLI not installed');
    if (sh(HF, ['lint'], sceneDir)) fail(`scene ${s.id}: lint failed`);
    const args = ['render', '-o', dest, '-q', mode === 'draft' ? 'draft' : 'looks', '--fps', String(fmt.fps ?? 30)];
    if (sh(HF, args, sceneDir)) fail(`scene ${s.id}: render failed`);
  } else {
    const page = path.join(sceneDir, path.basename(s.page));
    if (mode === 'draft') {
      if (sh('node', [path.join(ENGINE, 'check.mjs'), page])) fail(`scene ${s.id}: check failed`);
      if (sh('node', [path.join(ENGINE, 'seek-render.mjs'), page, dest, '--fast', '--fps', String(fmt.fps ?? 30),
        '--duration', String(s.duration ?? fmt.duration ?? 8)])) fail(`scene ${s.id}: render failed`);
    } else {
      if (sh('node', [path.join(ENGINE, 'seek-render.mjs'), page, dest, '--fps', String(fmt.fps ?? 30),
        '--duration', String(s.duration ?? fmt.duration ?? 8), '--subframes', '4'])) fail(`scene ${s.id}: render failed`);
    }
  }
  if (sh('node', [path.join(ENGINE, 'contact-sheet.mjs'), dest, path.join(outDir, `${s.id}.sheet.jpg`), '--frames', '6'])) fail(`scene ${s.id}: sheet failed`);
  console.log(`scene-build: ${s.id} -> ${s.path}`);
}
fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(tl, null, 2) + '\n');

// combined per-scene review sheet (the single look gate reviews THIS).
// Sheets may differ in height (per-scene frame counts vary): normalize each to a fixed
// cell (scale + pad) so the tile grid never blanks or scrambles.
const sheets = scenes.map(s => path.join(outDir, `${s.id}.sheet.jpg`)).filter(p => fs.existsSync(p));
if (sheets.length) {
  const cols = 2, rows = Math.ceil(sheets.length / cols);
  const CELL_W = 560, CELL_H = 1500;
  const fc = sheets.map((p, i) => `[${i}:v]scale=${CELL_W}:-1,pad=${CELL_W}:${CELL_H}:(ow-iw)/2:(oh-ih)/2:black[s${i}]`).join(';');
  const layout = [];
  for (let i = 0; i < sheets.length; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    layout.push(`${c * CELL_W}_${r * CELL_H}`);
  }
  const args = ['-y', '-loglevel', 'error'];
  for (const p of sheets) args.push('-i', p);
  args.push('-filter_complex', `${fc};${[...Array(sheets.length).keys()].map(i => `[s${i}]`).join('')}xstack=inputs=${sheets.length}:layout=${layout.join('|')}`,
    '-frames:v', '1', '-q:v', '3', path.join(dir, 'out', 'scenes.sheet.jpg'));
  if (sh('ffmpeg', args)) fail('combined sheet failed');
  console.log(`scene-build: combined review sheet -> out/scenes.sheet.jpg (${sheets.length} scenes)`);
}
