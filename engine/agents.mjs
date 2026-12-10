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
    console.log(`       skills: ${a.skillDir ? `${a.skillDir}/` : '(doctrine via AGENTS.md)'}  ·  instructions: ${a.instructions}`);
    console.log(`       mcp: ${a.mcpFile ?? a.mcpNote}`);
  }
  console.log('  craft MCP servers (discovered once, wired everywhere):');
  for (const s of status.servers) {
    const d = s.mcp;
    console.log(`    ${d ? 'ok  ' : 'not-discovered'} ${s.id.padEnd(11)} ${d ? (d.transport === 'stdio' ? `stdio ${d.command.join(' ')} (via ${d.source})` : `http ${d.url} (via ${d.source})`) : s.hint}`);
  }
  console.log('wire a workspace: astalene workspace <dir> [--agent id ...] [--filmcraft-cmd "filmcraft-cli mcp"] [--soundcraft-cmd ...] [--gridcraft-cmd ...]');
}
