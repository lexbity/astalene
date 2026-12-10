#!/usr/bin/env node
// Deprecation shim (S9): legacy plan v2 loader. The plan generator moved to
// engine/filmcraft-assemble.mjs (v3, relative paths, verify blocks, whitelist).
// This shim ONLY reads an existing v2 assemble-plan.json and reports
// `assemble.legacy-plan`; it never executes MCP calls and never writes.
//   node engine/assemble-plan.mjs <project-dir> [--json]
// DEPRECATED — remove when no external caller remains (internal callers are gone).
import fs from 'node:fs';
import path from 'node:path';
import * as F from './findings.mjs';

const argv = process.argv.slice(2);
const dir = argv.find(a => !a.startsWith('--'));
if (!dir) { console.error('assemble-plan: usage: assemble-plan.mjs <project-dir> [--json] (legacy v2 read-only)'); process.exit(2); }
const p = path.resolve(dir);
const file = path.join(p, 'assemble-plan.json');
const tl = fs.existsSync(path.join(p, 'timeline.json')) ? JSON.parse(fs.readFileSync(path.join(p, 'timeline.json'), 'utf8')) : {};
const findings = [];
if (!fs.existsSync(file)) findings.push(F.finding('assemble.plan-missing', 'error', 'no assemble-plan.json to load',
  'run: astalene assemble <dir> plan'));
else {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  findings.push(F.finding('assemble.legacy-plan', 'info',
    `loaded legacy plan v${doc.version} (${doc.steps?.length ?? 0} steps) read-only — regenerate with: astalene assemble ${dir} plan`,
    'v3 adds relative paths, verify blocks and whitelisted steps', { evidence: { version: doc.version, steps: doc.steps?.length ?? 0 } }));
}
F.emit('assemble-plan', tl.project ?? path.basename(p), findings, { json: argv.includes('--json') });
process.exitCode = F.exitCode(findings);
