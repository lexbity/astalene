#!/usr/bin/env node
// Compile a timeline IR into a filmcraft assembly plan (v2: scenes[]-aware).
//   node engine/assemble-plan.mjs <project-dir> [--out assemble-plan.json]
// - scenes[] present: intermediates are per-scene files; the plan carries expected
//   boundaries and a review matrix (filmcraft render_preview at every boundary).
// - no scenes[]: single-intermediate assembly (as before).
// Also computes the local concat gate (machine-checkable) the dispatcher runs for
// backend=assembly: ffmpeg concat -> probe duration tolerance.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? '.');
const outArgI = process.argv.indexOf('--out');
const outPath = path.resolve(outArgI >= 0 ? process.argv[outArgI + 1] : path.join(dir, 'assemble-plan.json'));
const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'));

const abs = p => (path.isAbsolute(p) ? p : path.join(dir, p));
const fc = (tl.outputs ?? []).find(o => o.kind === 'filmcraft');
if (!fc) { console.error('assemble-plan: timeline.json has no {"kind":"filmcraft"} output'); process.exit(1); }

const scenes = tl.scenes ?? [];
const fmt = tl.format ?? {};
const fps = typeof fmt.fps === 'string' && fmt.fps.includes('/') ? +fmt.fps.split('/')[0] / +fmt.fps.split('/')[1] : (+fmt.fps ?? 30);

// intermediates: scenes[] wins, else the mp4 outputs
const intermediates = scenes.length ? scenes.map(s => abs(s.path)) : (tl.outputs ?? []).filter(o => ['mp4', 'prores-alpha'].includes(o.kind)).map(o => abs(o.path));
if (!intermediates.length) console.error('assemble-plan: warning - no intermediates listed');

const probeDur = file => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file], { encoding: 'utf8' });
  return +JSON.parse(r.stdout || '{}').format?.duration || 0;
};

// expected boundaries (seconds on the assembled timeline)
const boundaries = [];
if (scenes.length) {
  let t = 0;
  for (const s of scenes) {
    const dur = (s.in !== undefined && s.out !== undefined) ? s.out - s.in : probeDur(abs(s.path));
    t += dur;
    boundaries.push(+t.toFixed(3));
  }
  boundaries.pop(); // the end of the film is not a cut
} else {
  const dur = fmt.duration ?? 0;
  boundaries.push(...[0.25, 0.5, 0.75].map(f => +(dur * f).toFixed(3))); // spot checks
}

const captions = ['captions.srt', 'out/captions.srt'].map(abs).find(p => fs.existsSync(p));
const mix = tl.audio?.mix ? abs(tl.audio.mix) : null;
const audioFiles = [mix, ...(tl.outputs ?? []).filter(o => o.kind === 'audio').map(o => abs(o.path))].filter(p => p && fs.existsSync(p));

const tol = (1.5 / fps).toFixed(3);
const plan = {
  tool: 'filmcraft-assemble',
  version: 2,
  generated: new Date().toISOString().replace(/\..*/, 'Z'),
  project: tl.project,
  ir_hash: crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'timeline.json'))).digest('hex').slice(0, 12),
  intermediates,
  local_concat_gate: scenes.length ? {
    method: 'ffmpeg concat demuxer over scenes[] in order (dispatcher runs it for backend=assembly)',
    expect_duration: +(boundaries.at(-1) ?? fmt.duration ?? 0),
    tolerance: `${tol}s (1.5 frames)`,
  } : null,
  review_matrix: {
    note: 'after saveAs: sequence_inspect (duration within tolerance), then render_preview at each boundary and at boundary-1/fps - both frames must show the correct side of the cut',
    boundaries,
    frames: [...new Set(boundaries.flatMap(b => [b, Math.max(0, b - 1 / fps)]))].sort((a, b) => a - b),
  },
  steps: [
    { seq: 1, tool: 'media_import', params: { paths: [...intermediates, ...audioFiles].filter(Boolean) } },
    { seq: 2, tool: 'command_run', id: 'file.newSequence', params: {
      name: tl.project, width: fmt.width ?? 1920, height: fmt.height ?? 1080,
      fps: String(fmt.fps ?? 30), sampleRate: 48000, video: 3, audio: 3,
      note: 'fromItems = imported intermediates in listed order' } },
    ...(captions ? [{ seq: 3, tool: 'command_run', id: 'captions.import', params: { path: captions } }] : []),
    { seq: 4, tool: 'command_run', id: 'file.saveAs', params: { path: abs(fc.path) } },
    { seq: 5, tool: 'sequence_inspect', verify: `clips match intermediates order; duration within ${tol}s of ${fmt.duration ?? '?'}s` },
    { seq: 6, tool: 'render_preview', verify: `review matrix: frames at ${boundaries.join(', ')} (+/-1 frame)` },
  ],
};
fs.writeFileSync(outPath, JSON.stringify(plan, null, 2) + '\n');
console.log(`assemble-plan: ${outPath} (${plan.steps.length} steps, ${intermediates.length} intermediates${scenes.length ? `, ${scenes.length} scenes, ${boundaries.length} boundaries` : ''}${captions ? ', captions' : ''})`);
