#!/usr/bin/env node
// Automatic setup layer. Doctor approach: the node/python ecosystem is fixed
// automatically (npm ci, playwright chromium, pip numpy); system packages stay
// ADVISORY - the doctor prints the command, the human runs it. Never sudo here.
//   node engine/setup.mjs [--dry-run] [--only npm,chromium,numpy]
// Ends by re-running the doctor; exit 1 iff required gaps remain (warnings ok).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { runChecks, printHuman, ROOT, DISTRO } from '../config/env-doctor.mjs';

const IS_WIN = process.platform === 'win32';
const argv = process.argv.slice(2);
const DRY = argv.includes('--dry-run');
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;

const byId = c => Object.fromEntries(c.checks.map(x => [x.id, x]));
const pwVersion = () => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'playwright-core', 'package.json'), 'utf8')).version; }
  catch { return 'latest'; }
};

// actions in dependency order; each is node/python layer (no sudo, ever)
async function plan(checks) {
  const b = byId(checks);
  const acts = [];
  if (b['playwright-core']?.status !== 'ok' || b.hyperframes?.status !== 'ok')
    acts.push({ id: 'npm', command: [IS_WIN ? 'npm.cmd' : 'npm', ['ci']], cwd: ROOT, why: 'platform npm dependencies (playwright-core, hyperframes, ...)' });
  if (b.chromium?.status !== 'ok')
    acts.push({ id: 'chromium', command: [IS_WIN ? 'npx.cmd' : 'npx', ['-y', `playwright@${pwVersion()}`, 'install', 'chromium']], why: 'playwright-managed chromium (a system chromium also satisfies the doctor)' });
  if (b.python?.status === 'ok' && b.numpy?.status === 'miss')
    acts.push({
      id: 'numpy', command: [IS_WIN ? 'python' : 'python3', ['-m', 'pip', 'install', '--user', 'numpy']],
      why: 'numpy for synth-music.py / onsets.py',
      // PEP 668 (externally-managed env) refuses pip on some distros - fall back to advisory
      onFail: { layer: 'system', command: { arch: 'sudo pacman -S python-numpy', debian: 'sudo apt-get install -y python3-numpy', fedora: 'sudo dnf install -y python3-numpy', darwin: 'python3 -m pip install --user numpy' }[DISTRO] ?? 'install numpy via your package manager' },
    });
  return only ? acts.filter(a => only.includes(a.id)) : acts;
}

const report0 = await runChecks();
const acts = await plan(report0);

if (DRY) {
  console.log('setup: dry-run - would run:');
  for (const a of acts) console.log(`  [${a.id}] ${a.command[0]} ${a.command[1].join(' ')}   # ${a.why}`);
  if (!acts.length) console.log('  (nothing - environment already satisfies the automatic layer)');
  process.exit(0);
}

for (const a of acts) {
  console.log(`setup: [${a.id}] ${a.why}`);
  const r = spawnSync(a.command[0], a.command[1], { stdio: 'inherit', cwd: a.cwd ?? undefined });
  if (r.status !== 0 && r.status !== null) {
    console.error(`setup: [${a.id}] failed (exit ${r.status})`);
    if (a.onFail) console.error(`setup: [${a.id}] system-layer fallback: ${a.onFail.command}`);
    process.exit(r.status);
  }
}
if (!acts.length) console.log('setup: nothing to do (automatic layer already satisfied)');

const report1 = await runChecks();
printHuman(report1);
process.exit(report1.ok ? 0 : 1);
