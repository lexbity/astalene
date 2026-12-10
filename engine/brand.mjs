#!/usr/bin/env node
// Brand library (post-S10): the human's look as an OWNED ARTIFACT instead of
// per-project copies. Brands live in <ws>/brands/<name>/{brand.json,MOTION.json};
// the platform ships one in assets/brands/starter/. `astalene style adopt`
// copies a brand INTO a project and records provenance (style/adopted.json)
// that style lint checks for drift. The human still approves at the look gate.
//   astalene brand init <ws-dir> <name> [--force]
//   astalene brand list [--ws <dir>] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWrite } from './ff.mjs';
import { motionStub, brandStub } from './style-stubs.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PLATFORM_BRANDS = path.join(ROOT, 'assets', 'brands');
const argv = process.argv.slice(2);
const cmd = argv[0];
const pos = argv.slice(1).filter(a => !a.startsWith('--'));
const opt = n => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
const json = argv.includes('--json');
const brandStubCell = () => {
  const cells = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'tone-cells.json'), 'utf8'));
  return cells;
};

// every brand the machine can see: platform-shipped first, then the workspace's
export function listBrands(wsDir) {
  const out = [];
  const scan = (dir, source) => {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir).sort()) {
      const d = path.join(dir, name);
      if (!fs.statSync(d).isDirectory()) continue;
      if (!fs.existsSync(path.join(d, 'brand.json'))) continue;
      const raw = ['brand.json', 'MOTION.json']
        .map(f => fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), 'utf8') : '')
        .join('');
      out.push({ name, source, dir, filled: !raw.includes('ASK ME') });
    }
  };
  scan(PLATFORM_BRANDS, 'platform');
  if (wsDir) scan(path.join(path.resolve(wsDir), 'brands'), 'workspace');
  return out;
}

function emit(list) {
  if (json) console.log(JSON.stringify({ tool: 'brand', brands: list }, null, 2));
  else for (const b of list) console.log(`  ${b.filled ? 'filled    ' : 'ASK ME    '} ${b.name.padEnd(16)} (${b.source}) ${b.dir}`);
}

async function main() {
  if (cmd === 'init') {
    const [wsArg, name] = pos;
    if (!wsArg || !name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
      console.error('brand: usage: astalene brand init <ws-dir> <name> [--force]  (name: a-z0-9-)');
      return 2;
    }
    const dir = path.join(path.resolve(wsArg), 'brands', name);
    if (fs.existsSync(path.join(dir, 'brand.json')) && !argv.includes('--force')) {
      console.error(`brand: ${dir} already exists (use --force to rewrite the stubs)`);
      return 1;
    }
    fs.mkdirSync(dir, { recursive: true });
    const cells = brandStubCell();
    atomicWrite(path.join(dir, 'MOTION.json'), () => JSON.stringify(motionStub(cells), null, 2) + '\n');
    atomicWrite(path.join(dir, 'brand.json'), () => JSON.stringify(brandStub(), null, 2) + '\n');
    console.log(`brand: stubbed ${dir} — fill both files (no ASK ME left), then: astalene style adopt <project> --brand ${name} --ws ${path.resolve(wsArg)}`);
    return 0;
  }
  if (cmd === 'list') {
    const list = listBrands(opt('ws'));
    emit(list);
    return 0;
  }
  console.error('brand: usage: astalene brand <init <ws-dir> <name> [--force] | list [--ws <dir>] [--json]>;');
  return 2;
}

process.exitCode = await main();
