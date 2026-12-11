#!/usr/bin/env node
// Style adoption (brand library): copy a library brand INTO a project's style/
// and record provenance in style/adopted.json so style lint can detect drift
// (style.brand-drift). Adoption is the human's act; the look gate still reviews
// pixels. Waivers in an existing project MOTION.json are craft decisions - they
// are never silently deleted, adopt refuses without --force in that case.
//   astalene style adopt <project> --brand <name> [--ws <dir>] [--json] [--force]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as F from './findings.mjs';
import { sha256File } from './gates-lib.mjs';
import { atomicWrite } from './ff.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const json = argv.includes('--json'), force = argv.includes('--force');
const target = argv.find(a => !a.startsWith('--'));
const bi = argv.indexOf('--brand'), wi = argv.indexOf('--ws');
const brandName = bi >= 0 ? argv[bi + 1] : undefined;
const wsDir = wi >= 0 ? path.resolve(argv[wi + 1]) : undefined;

const findings = [];
const fail = (code, message, fix) => findings.push(F.finding(code, 'error', message, fix));

if (!target || !brandName) {
  console.error('style: usage: astalene style adopt <project> --brand <name> [--ws <dir>] [--json] [--force]');
  process.exit(2);
}
const project = path.resolve(target);
if (!fs.existsSync(path.join(project, 'plan/json/timeline.json'))) {
  fail('style.project-required', `${project} has no timeline.json - adopt into a project, not a random dir`,
    'create one first: astalene new <slug>');
}

// resolve the brand: workspace library first (the human's own), then platform
let source = null, brandDir = null;
for (const [dir, src] of wsDir ? [[path.join(wsDir, 'brands', brandName), `workspace:${brandName}`], [path.join(ROOT, 'assets', 'brands', brandName), `platform:${brandName}`]] : [[path.join(ROOT, 'assets', 'brands', brandName), `platform:${brandName}`]]) {
  if (fs.existsSync(path.join(dir, 'brand.json'))) { brandDir = dir; source = src; break; }
}
if (!brandDir && !findings.length) {
  fail('style.brand-unknown', `brand "${brandName}" not found${wsDir ? ` in ${path.join(wsDir, 'brands')} or ` : ' in '}assets/brands`,
    `create it: astalene brand init <ws-dir> ${brandName}`);
}

// waivers are craft: adoption must never silently delete them
const existingMotion = path.join(project, 'plan', 'style', 'MOTION.json');
if (!findings.length && fs.existsSync(existingMotion) && !force) {
  try {
    const doc = JSON.parse(fs.readFileSync(existingMotion, 'utf8'));
    if ((doc.waivers ?? []).length) {
      fail('style.brand-waivers', `project MOTION.json carries ${doc.waivers.length} waiver(s) - adoption would delete craft decisions`,
        're-run with --force after confirming, or move the waivers into the brand itself');
    }
  } catch { /* unreadable style is style lint's problem, not adoption's */ }
}

if (!findings.some(f => f.severity === 'error')) {
  fs.mkdirSync(path.join(project, 'plan/style'), { recursive: true });
  const files = {};
  for (const f of ['brand.json', 'MOTION.json']) {
    const src = path.join(brandDir, f);
    atomicWrite(path.join(project, 'plan', 'style', f), () => fs.readFileSync(src));
    files[f] = sha256File(path.join(project, 'plan', 'style', f));
  }
  atomicWrite(path.join(project, 'plan', 'style', 'adopted.json'), () => JSON.stringify({
    version: '1.0', brand: brandName, source,
    adopted_at: new Date().toISOString(),
    note: 'PROVENANCE: style lint fires style.brand-drift when these hashes stop matching.',
    files,
  }, null, 2) + '\n');
  findings.push(F.finding('style.adopted', 'info',
    `adopted brand "${brandName}" (${source}) into ${path.relative(project, path.join(project, 'plan', 'style'))}`,
    'review the look at the next gate; drift from these hashes fires style.brand-drift',
    { at: 'style/adopted.json', evidence: { brand: brandName, source, files } }));
}

if (json) F.emit('style-adopt', path.basename(project), findings, { json: true });
else {
  for (const f of findings) console.error(`${f.severity} ${f.code} ${f.message} → ${f.fix}`);
  if (!findings.some(f => f.severity === 'error')) console.log(`style adopt: OK (${project})`);
}
process.exitCode = F.exitCode(findings);
