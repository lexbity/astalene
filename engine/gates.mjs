#!/usr/bin/env node
// Human-gate runner over a project's timeline.json ledger (the pre-production spine).
//   node engine/gates.mjs <project-dir> status
//   node engine/gates.mjs <project-dir> approve <stage> [note]   # hashes the artifact, records approval
//   node engine/gates.mjs <project-dir> reject  <stage> [note]
//   node engine/gates.mjs <project-dir> require <stage>          # exit 1 unless approved (pipeline guards)
// Stages in order: brief -> concept -> board -> look -> final.
// approve <stage> requires a status=approved entry to NOT already exist unless --force; humans gate, agents record.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const STAGES = ['brief', 'concept', 'board', 'look', 'final'];
const ARTIFACTS = { brief: 'brief.md', concept: 'concepts.md', board: 'board.xlsx', look: 'stills', final: 'out/video.mp4' };

const [dir, cmd, stage, ...rest] = process.argv.slice(2);
if (!dir || !cmd) { console.error('gates: usage: gates.mjs <project-dir> status|approve|reject|require <stage> [note] [--force]'); process.exit(2); }
const tlPath = path.resolve(dir, 'timeline.json');
if (!fs.existsSync(tlPath)) { console.error(`gates: no timeline.json in ${dir}`); process.exit(2); }
const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
tl.gates ??= [];
const force = process.argv.includes('--force');
const note = rest.filter(r => r !== '--force').join(' ');

const entry = s => tl.gates.filter(g => g.stage === s).at(-1);
const hashFile = p => { const f = path.resolve(dir, p); return fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : null; };

if (cmd === 'status') {
  console.log(`gates: ${tl.project ?? dir}`);
  for (const s of STAGES) {
    const g = entry(s);
    const artifact = g?.artifact ?? ARTIFACTS[s];
    const exists = artifact && fs.existsSync(path.resolve(dir, artifact));
    console.log(`  ${g?.status === 'approved' ? '✓' : g?.status === 'rejected' ? '✗' : '·'} ${s.padEnd(8)} ${g?.status ?? 'pending'}${exists ? '' : '  (no artifact: ' + artifact + ')'}`);
  }
} else if (cmd === 'approve' || cmd === 'reject') {
  if (!STAGES.includes(stage)) { console.error(`gates: stage must be one of ${STAGES.join(', ')}`); process.exit(2); }
  const prev = entry(stage);
  if (prev?.status === 'approved' && !force) { console.error(`gates: ${stage} already approved (${prev.at}) - humans gate; use --force to re-gate`); process.exit(1); }
  const artifact = prev?.artifact ?? ARTIFACTS[stage];
  tl.gates = tl.gates.filter(g => g.stage !== stage);
  tl.gates.push({ stage, status: cmd === 'approve' ? 'approved' : 'rejected', artifact,
    hash: hashFile(artifact) ?? prev?.hash ?? 'none', at: new Date().toISOString().replace(/\..*/, 'Z'),
    by: 'human', note: note || prev?.note || '' });
  fs.writeFileSync(tlPath, JSON.stringify(tl, null, 2) + '\n');
  console.log(`gates: ${stage} ${cmd}d${note ? ` - ${note}` : ''}`);
} else if (cmd === 'require') {
  const g = entry(stage);
  if (g?.status !== 'approved') { console.error(`gates: BLOCKED - ${stage} is ${g?.status ?? 'pending'}; downstream stages must not run (use: node engine/gates.mjs ${dir} approve ${stage})`); process.exit(1); }
  const h = hashFile(g.artifact ?? ARTIFACTS[stage]);
  if (h && g.hash !== 'none' && h !== g.hash) { console.error(`gates: BLOCKED - artifact for ${stage} changed since approval (hash mismatch); re-gate`); process.exit(1); }
  console.log(`gates: ${stage} approved, artifact unmodified - cleared`);
} else { console.error('gates: unknown command'); process.exit(2); }
