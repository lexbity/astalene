#!/usr/bin/env node
// Look library (S11): starter .cube looks generated deterministically by
// engine/looks.py (numpy), adopted into a project for filmcraft's lut.import.
// Generation is pure python; adoption copies the cube into
// <project>/assets/looks/<name>.cube and pins IR color.look {name, path,
// sha256, intensity} - additive IR fields (open schema). The human still
// approves pixels at the look gate; filmcraft applies the cube (see
// skills/backends/filmcraft/SKILL.md "Color -> Finishing").
//   astalene look list [--json]
//   astalene look build <name> [--out <file.cube>] [--intensity 0..1] [--size 33]
//   astalene look adopt <project> <name> [--from <file.cube>] [--intensity 0..1] [--json]
// Exit: 0 ok | 1 unknown look / failed adoption | 2 usage. (Dispatcher holds
// the project lock around adopt - it mutates the IR.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { py, atomicWrite } from './ff.mjs';
import { sha256File } from './gates-lib.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const LOOKS_PY = path.join(ROOT, 'engine', 'looks.py');
const argv = process.argv.slice(2);
const json = argv.includes('--json');
const cmd = argv[0];
const pos = argv.slice(1).filter(a => !a.startsWith('--'));
const opt = n => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
const LOOK_RE = /^[a-z0-9][a-z0-9-]*$/;
const usage = () => {
  console.error('look: usage: astalene look <list [--json] | build <name> [--out <file>] [--intensity 0..1] [--size 33] | adopt <project> <name> [--from <file>] [--intensity 0..1] [--json]>');
  return 2;
};

function intensityFlags() {
  return opt('intensity') !== undefined ? ['--intensity', opt('intensity')] : [];
}

function build(name) {
  if (!name || !LOOK_RE.test(name)) {
    console.error('look: build needs a look name (a-z0-9-); see the library: astalene look list');
    return 2;
  }
  const target = opt('out') ?? `${name}.cube`;
  const args = ['build', name, '--out', target, ...intensityFlags()];
  if (opt('size') !== undefined) args.push('--size', opt('size'));
  const r = py(LOOKS_PY, args, { maxBuffer: 4 * 1024 * 1024 });
  if (r.code !== 0) {
    console.error(r.stderr.trim() || r.stdout.trim() || `look: build failed for ${name}`);
    return r.code || 1;
  }
  if (json) console.log(JSON.stringify({ tool: 'look', built: { name, out: path.resolve(target), sha256: sha256File(target) } }, null, 2));
  else console.log(r.stdout.trim());
  return 0;
}

function adopt(projectArg, name) {
  if (!projectArg || !name) return usage();
  if (!LOOK_RE.test(name)) { console.error('look: look name must match a-z0-9-'); return 2; }
  const project = path.resolve(projectArg);
  const irPath = path.join(project, 'plan/json/timeline.json');
  if (!fs.existsSync(irPath)) {
    console.error(`look: ${projectArg} has no plan/json/timeline.json - adopt into a project (astalene new <slug>)`);
    return 1;
  }
  const dest = path.join(project, 'assets', 'looks', `${name}.cube`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const from = opt('from');
  if (from) {
    if (!fs.existsSync(from)) { console.error(`look: --from ${from} does not exist`); return 1; }
    atomicWrite(dest, () => fs.readFileSync(from));
  } else {
    const r = py(LOOKS_PY, ['build', name, '--out', dest, ...intensityFlags()], { maxBuffer: 4 * 1024 * 1024 });
    if (r.code !== 0) {
      console.error(r.stderr.trim() || r.stdout.trim() || `look: build failed for ${name}`);
      return r.code || 1;
    }
  }
  const tl = JSON.parse(fs.readFileSync(irPath, 'utf8'));
  const intensity = opt('intensity');
  const look = {
    name,
    path: path.posix.join('assets', 'looks', `${name}.cube`),
    sha256: sha256File(dest),
    ...(intensity !== undefined ? { intensity: Math.max(0, Math.min(1, +intensity)) } : {}),
  };
  tl.color = { ...(tl.color ?? {}), look };
  atomicWrite(irPath, () => JSON.stringify(tl, null, 2) + '\n');
  if (json) console.log(JSON.stringify({ tool: 'look', adopted: look, project: tl.project ?? path.basename(project) }, null, 2));
  else console.log(`look: adopted ${name} -> ${look.path} (sha256 ${look.sha256.slice(0, 12)}…) in ${path.basename(project)}; apply in filmcraft with lut.import - the look gate reviews pixels`);
  return 0;
}

let code;
if (cmd === 'list') {
  const res = py(LOOKS_PY, json ? ['list', '--json'] : ['list'], { maxBuffer: 4 * 1024 * 1024 });
  if (res.code !== 0) { console.error(res.stderr.trim() || 'look: list failed'); code = res.code || 1; }
  else { console.log(res.stdout.trim()); code = 0; }
} else if (cmd === 'build') code = build(pos[0]);
else if (cmd === 'adopt') code = adopt(pos[0], pos[1]);
else code = usage();
process.exitCode = code;
