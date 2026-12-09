#!/usr/bin/env node
// Compile a timeline IR into a filmcraft assembly plan: the exact MCP command sequence
// an agent executes to build the NLE project (see probes/filmcraft/NOTES.md).
//   node engine/assemble-plan.mjs <project-dir> [--out assemble-plan.json]
// The plan is data, not execution: filmcraft is driven live over MCP by the agent,
// so the plan pins order, settings and paths, and the agent's run log stays auditable.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '.');
const outArgI = process.argv.indexOf('--out');
const outPath = path.resolve(outArgI >= 0 ? process.argv[outArgI + 1] : path.join(dir, 'assemble-plan.json'));
const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'));

const abs = p => (path.isAbsolute(p) ? p : path.join(dir, p));
const outputs = tl.outputs ?? [];
const fc = outputs.find(o => o.kind === 'filmcraft');
if (!fc) { console.error('assemble-plan: timeline.json has no {"kind":"filmcraft"} output'); process.exit(1); }

// intermediates: explicit list, else the single mp4 output, else the page render
const intermediates = outputs.filter(o => ['mp4', 'prores-alpha'].includes(o.kind) && o.filmcraft !== false)
  .map(o => abs(o.path));
if (!intermediates.length) console.error('assemble-plan: warning - no mp4/prores-alpha intermediates listed');

const captions = ['captions.srt', 'out/captions.srt'].map(abs).find(p => fs.existsSync(p));
const mix = tl.audio?.mix ? abs(tl.audio.mix) : null;
const audioFiles = [mix, ...outputs.filter(o => o.kind === 'audio').map(o => abs(o.path))].filter(p => p && fs.existsSync(p));

const fmt = tl.format ?? {};
const plan = {
  tool: 'filmcraft-assemble',
  generated: new Date().toISOString().replace(/\..*/, 'Z'),
  project: tl.project,
  ir_hash: crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'timeline.json'))).digest('hex').slice(0, 12),
  steps: [
    { seq: 1, tool: 'media_import', params: { paths: [...intermediates, ...audioFiles].filter(Boolean) } },
    { seq: 2, tool: 'command_run', id: 'file.newSequence', params: {
      name: tl.project, width: fmt.width ?? 1920, height: fmt.height ?? 1080,
      fps: String(fmt.fps ?? 30), sampleRate: 48000, video: 3, audio: 3,
      note: 'fromItems = imported intermediates in listed order' } },
    ...(captions ? [{ seq: 3, tool: 'command_run', id: 'captions.import', params: { path: captions } }] : []),
    { seq: 4, tool: 'command_run', id: 'file.saveAs', params: { path: abs(fc.path) } },
    { seq: 5, tool: 'sequence_inspect', verify: 'clips match intermediates order; duration within one frame of IR' },
    { seq: 6, tool: 'render_preview', verify: `spot-check frames at 25/50/75% of ${fmt.duration ?? '?'}s` },
  ],
};
fs.writeFileSync(outPath, JSON.stringify(plan, null, 2) + '\n');
console.log(`assemble-plan: ${outPath} (${plan.steps.length} steps, ${intermediates.length} intermediates${captions ? ', captions' : ''})`);
