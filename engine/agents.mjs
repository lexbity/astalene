#!/usr/bin/env node
// Coding-agent support status: what this platform wires for each agent, and what
// is installed locally. The registry is config/agents.mjs (single source of truth,
// shared with workspace emission and the desktop manager).
//   node engine/agents.mjs [--json]
import { agentStatus } from '../config/agents.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const status = agentStatus();

if (argv.includes('--json')) {
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  console.log(JSON.stringify({ version, ...status }));
} else {
  console.log('astalene agent support (skills + instructions + MCP wiring):');
  for (const a of status.agents) {
    console.log(`  ${a.installed ? 'ok  ' : 'not-installed'} ${a.name.padEnd(12)} launch: ${a.launch}`);
    console.log(`       skills: ${a.skillDir}/  ·  instructions: ${a.instructions}`);
    console.log(`       mcp: ${a.mcpFile ?? a.mcpNote}`);
  }
  const fc = status.filmcraft;
  console.log(`  filmcraft mcp: ${fc ? (fc.transport === 'stdio' ? `stdio ${fc.command.join(' ')} (via ${fc.source})` : `http ${fc.url} (via ${fc.source})`) : 'not discovered'}`);
  console.log('wire a workspace: astalene workspace <dir> [--agent id ...] [--filmcraft-cmd "filmcraft-cli mcp"]');
}
