#!/usr/bin/env node
// videocraft dispatcher. Commands take a project dir (or page) as first arg.
// Backend is read from timeline.json `backend` ("hyperframes" default | "seek") —
// one IR, two backends; the QC layer (probe/sheet/gates) is backend-agnostic.
//   videocraft new <slug> [--backend hyperframes|seek] [--aspect 16:9] [--fps 30] [--duration 16]
//   videocraft lint <project-dir>          hyperframes structural gate (backend: hyperframes)
//   videocraft check <project-dir>         determinism gate (backend: seek)
//   videocraft stills <dir> [times...]     keyframe stills + sheet (backend: seek)
//   videocraft draft <dir>                 backend draft render + motion sheet (review loop)
//   videocraft master <dir>                GATED master render + probe + final sheet
//   (human gate review = play out/draft.mp4 in any player; sheets are the agent's eyes)
//   videocraft probe <dir|file> [--expect ...]
//   videocraft sheet <file-or-dir>
//   videocraft gates <dir> <cmd> [stage]   human gate ledger
//   videocraft plan <dir>                  filmcraft assembly plan
//   videocraft doctor                      environment check
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'engine');
const ROOT = path.dirname(ENGINE);
const HF = path.join(ROOT, 'node_modules', '.bin', 'hyperframes');
const die = m => { console.error('videocraft: ' + m); process.exit(2); };
const run = (script, args) => { const r = spawnSync('node', [path.join(ENGINE, script), ...args], { stdio: 'inherit' }); process.exit(r.status ?? 1); };
const hf = (args, opts = {}) => {
  const r = spawnSync(HF, args, { stdio: 'inherit', cwd: opts.cwd });
  return r.status ?? 1;
};

const [cmd, target, ...rest] = process.argv.slice(2);
const tl = dir => { const p = path.resolve(dir, 'timeline.json'); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const backendOf = dir => tl(dir)?.backend ?? 'hyperframes';
const pageOf = dir => path.join(path.resolve(dir), tl(dir)?.source?.page ?? 'index.html');

switch (cmd) {
  case 'new': case 'init': run('init.mjs', process.argv.slice(3));
  case 'doctor': run('env-doctor.mjs', process.argv.slice(3));
  case 'gates': {
    if (!target) die('gates <project-dir> <status|approve|reject|require> [stage]');
    run('gates.mjs', [target, ...rest]);
  }
  case 'plan': run('assemble-plan.mjs', target ? [target, ...rest] : process.argv.slice(3));
  case 'board': {
    // spreadsheet -> board.json. Usage: videocraft board <project-dir> [file.xlsx|csv]
    if (!target) die('board <project-dir> [board.xlsx|board.csv]');
    const file = rest[0] ?? path.join(target, 'board.xlsx');
    if (!fs.existsSync(file)) die(`board: no spreadsheet at ${file} (edit board.xlsx in Excel/LibreOffice, or pass a path)`);
    run('board-import.mjs', [file, target]);
  }
  case 'check': {
    if (!target) die('check <project-dir>');
    if (backendOf(target) !== 'seek') die(`check is the seek-backend gate; for hyperframes projects use: videocraft lint ${target}`);
    run('check.mjs', [pageOf(target)]);
  }
  case 'lint': {
    if (!target) die('lint <project-dir>');
    if (!fs.existsSync(HF)) die('hyperframes CLI not installed (npm i -D hyperframes)');
    process.exit(hf(['lint'], { cwd: path.resolve(target) }));
  }
  case 'stills': {
    if (!target) die('stills <project-dir> [t1 t2-t3 ...]');
    if (backendOf(target) !== 'seek') die('stills is seek-backend; for hyperframes projects render a draft and sheet it');
    run('stills.mjs', [pageOf(target), path.join(target, 'stills'), ...rest]);
  }
  case 'sheet': run('contact-sheet.mjs', target ? [target, ...rest] : process.argv.slice(3));
  case 'probe': run('probe.mjs', target ? [target, ...rest] : process.argv.slice(3));

  case 'draft': case 'master': {
    if (!target) die(`${cmd} <project-dir>`);
    const t = tl(target) ?? die(`${cmd}: no timeline.json in ${target}`);
    const dir = path.resolve(target);
    const fmt = t.format ?? {};
    const outName = cmd === 'draft' ? 'out/draft.mp4' : (t.outputs?.find(o => o.kind === 'mp4')?.path ?? 'out/video.mp4');
    fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
    const outPath = path.resolve(dir, outName);

    if (backendOf(target) === 'hyperframes') {
      if (!fs.existsSync(HF)) die('hyperframes CLI not installed');
      // structural gate first - render refuses bad structure on principle
      const lint = hf(['lint'], { cwd: dir });
      if (lint) process.exit(lint);
      const args = ['render', '-o', outPath];
      if (cmd === 'draft') args.push('-q', 'draft'); else args.push('-q', 'looks');
      args.push('--fps', String(fmt.fps ?? 30));
      if (rest.length) args.push(...rest);
      const r = hf(args, { cwd: dir });
      if (r) process.exit(r);
    } else {
      // seek backend
      const page = pageOf(target);
      if (cmd === 'draft') {
        const r1 = spawnSync('node', [path.join(ENGINE, 'check.mjs'), page], { stdio: 'inherit' });
        if (r1.status) process.exit(r1.status);
        const r2 = spawnSync('node', [path.join(ENGINE, 'seek-render.mjs'), page, outPath, '--fast',
          ...(fmt.fps ? ['--fps', String(fmt.fps)] : []), ...(fmt.duration ? ['--duration', String(fmt.duration)] : [])], { stdio: 'inherit' });
        if (r2.status) process.exit(r2.status);
      } else {
        const look = spawnSync('node', [path.join(ENGINE, 'gates.mjs'), target, 'require', 'look'], { stdio: 'inherit' });
        if (look.status) process.exit(look.status);                    // GATE 3 guard
        const audioPath = path.resolve(dir, t.audio?.mix ?? 'audio.wav');
        const r = spawnSync('node', [path.join(ENGINE, 'seek-render.mjs'), page, outPath,
          '--fps', String(fmt.fps ?? 30), '--duration', String(fmt.duration ?? 16),
          '--subframes', '4', ...(fs.existsSync(audioPath) ? ['--audio', audioPath] : [])], { stdio: 'inherit' });
        if (r.status) process.exit(r.status);
      }
    }

    // shared QC: audio mux for masters (hyperframes renders silent unless the composition
    // declares <audio>; our mix is attached at the mux pass), probe, sheet
    if (cmd === 'master') {
      const audioPath = path.resolve(dir, t.audio?.mix ?? 'audio.wav');
      if (fs.existsSync(audioPath)) {
        // hyperframes renders silent unless the composition declares <audio>;
        // our mix is attached at the mux pass (backend-agnostic, loudnorm to target)
        const a = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', outPath, '-i', audioPath,
          '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11',
          '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest', '-movflags', '+faststart',
          outPath + '.a.mp4'], { stdio: 'inherit' });
        if (a.status) process.exit(a.status);
        fs.renameSync(outPath + '.a.mp4', outPath);
      }
      const hasAudio = fs.existsSync(audioPath);
      const fmt2 = t.format ?? {};
      const p = spawnSync('node', [path.join(ENGINE, 'probe.mjs'), outPath, '--expect',
        `width:${fmt2.width ?? 1920},height:${fmt2.height ?? 1080},fps:${fmt2.fps ?? 30},dur:${fmt2.duration ?? 16},faststart:yes${hasAudio ? ',audio:yes,lufs:-14' : ''}`], { stdio: 'inherit' });
      if (p.status) process.exit(p.status);
    }
    run('contact-sheet.mjs', [outPath, '--frames', '12']);
  }
  default:
    die(`unknown command "${cmd ?? ''}" - new | lint | check | stills | draft | master | probe | sheet | gates | plan | doctor`);
}
