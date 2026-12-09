// Agent registry: the single source of truth for coding-agent integrations.
// Consumed by engine/workspace.mjs (emission), the `agents` CLI command (machine
// status), the doctor (filmcraft check) and the desktop manager (Agents tab).
// Facts, verified 2026-12 against each agent's docs:
// - ZCode:  workspace skills .zcode/skills/, instructions AGENTS.md (native),
//           workspace MCP .zcode/config.json -> mcp.servers; stdio entry shape
//           {"command", "args"} (as used by the user's own filmcraft config).
//           Remote/http entry shape UNVERIFIED -> http is not emitted for zcode.
// - Claude Code: skills .claude/skills/, instructions CLAUDE.md (AGENTS.md support
//           unconfirmed -> emit a pointer, never duplicate content), project MCP
//           .mcp.json -> mcpServers; stdio {"command","args"} / http {"type":"http","url"}.
// - OpenCode: skills .opencode/skills/ (also reads .claude/skills as a compat
//           path), instructions AGENTS.md (native), config opencode.json ->
//           mcp.servers; stdio {"type":"local","command":[exe,...args]} /
//           http {"type":"remote","url"}.
// filmcraft wiring: stdio transport is the norm (`filmcraft-cli mcp`). The command
// is DISCOVERED (explicit env/flag first, then the agent configs the user already
// has) so "import once in any agent, wire everywhere". Existing config files are
// MERGED, never clobbered; unparseable files are left untouched with a warning.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const FILMCRAFT_SERVER = 'filmcraft';

// discover how filmcraft MCP is reachable on this machine.
// precedence: AST_FILMCRAFT_CMD > AST_FILMCRAFT_URL > zcode user config > ~/.agents/mcp.json.
export function discoverFilmcraft({ home = os.homedir(), env = process.env } = {}) {
  if (env.AST_FILMCRAFT_CMD) {
    return { transport: 'stdio', command: splitCmd(env.AST_FILMCRAFT_CMD), source: 'AST_FILMCRAFT_CMD' };
  }
  if (env.AST_FILMCRAFT_URL) {
    return { transport: 'http', url: env.AST_FILMCRAFT_URL, source: 'AST_FILMCRAFT_URL' };
  }
  for (const [file, rootKey] of [['.zcode/cli/config.json', 'zcode'], ['.agents/mcp.json', 'agents']]) {
    const p = path.join(home, file);
    try {
      if (!fs.existsSync(p)) continue;
      const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
      const server = rootKey === 'zcode'
        ? doc?.mcp?.servers?.[FILMCRAFT_SERVER]
        : doc?.mcpServers?.[FILMCRAFT_SERVER];
      if (!server) continue;
      if (server.command) {
        return { transport: 'stdio', command: [server.command, ...(server.args ?? [])], source: file };
      }
      if (server.url) {
        return { transport: 'http', url: server.url, source: file };
      }
    } catch { /* unreadable/unparseable - keep looking */ }
  }
  return null;
}

// split a command line into [exe, ...args]; honors single/double quotes.
export function splitCmd(line) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (const m of line.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

export const AGENTS = [
  {
    id: 'zcode',
    name: 'ZCode',
    skillDir: '.zcode/skills',
    instructions: 'AGENTS.md (native)',
    mcp: { file: '.zcode/config.json', shape: 'mcp.servers', stdio: { command: 'command', args: 'args' }, note: 'filmcraft also ships as a ZCode plugin - a workspace entry is optional duplication' },
    launch: 'zcode',
    detect: () => fs.existsSync(path.join(os.homedir(), '.zcode')),
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    skillDir: '.claude/skills',
    instructions: 'CLAUDE.md (pointer to AGENTS.md)',
    mcp: { file: '.mcp.json', shape: 'mcpServers', stdio: { command: 'command', args: 'args' }, note: 'project-scoped; Claude Code asks once for approval' },
    launch: 'claude',
    detect: () => fs.existsSync(path.join(os.homedir(), '.claude')),
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    skillDir: '.opencode/skills',
    instructions: 'AGENTS.md (native)',
    mcp: { file: 'opencode.json', shape: 'mcp.servers', stdio: { type: 'local', commandArray: true }, note: 'opencode.json merged; $schema added when creating' },
    launch: 'opencode',
    detect: () => fs.existsSync(path.join(os.homedir(), '.config', 'opencode')) || fs.existsSync(path.join(os.homedir(), '.opencode')),
  },
];

export const agentById = id => AGENTS.find(a => a.id === id);

// resolveAgents(['all'] | ['zcode', ...]) -> validated agent list
export function resolveAgents(ids) {
  const list = ids?.length ? ids : ['all'];
  if (list.includes('all')) return list.length === 1 ? AGENTS : null;
  const found = list.map(agentById);
  const bad = list.filter((id, i) => !found[i]);
  if (bad.length) throw new Error(`unknown agent${bad.length > 1 ? 's' : ''}: ${bad.join(', ')} (known: ${AGENTS.map(a => a.id).join(', ')}, or "all")`);
  return [...new Set(found)];
}

// link this platform's skills into one agent's workspace skill dir.
// symlink preferred (single source of truth), copy when the FS refuses.
export function linkSkills(agent, ws, skillDirs) {
  let linked = 0, copied = 0;
  for (const [name, sp] of skillDirs) {
    const link = path.join(ws, agent.skillDir, name);
    fs.mkdirSync(path.dirname(link), { recursive: true });
    if (fs.existsSync(link)) continue;
    try { fs.symlinkSync(sp, link, 'dir'); linked++; }
    catch { fs.cpSync(sp, link, { recursive: true }); copied++; }
  }
  return { linked, copied };
}

// merge-config helper: read JSON (tolerating comments for jsonc), merge a server
// entry, write pretty. Returns 'merged' | 'created' | 'skipped:<reason>'.
export function mergeMcpServer(ws, relFile, rootKey, serverName, entry, opts = {}) {
  const file = path.join(ws, relFile);
  let doc = {};
  let existed = false;
  if (fs.existsSync(file)) {
    existed = true;
    const raw = fs.readFileSync(file, 'utf8');
    try {
      doc = JSON.parse(raw.replace(/^\uFEFF/, '').replace(/(^|\s)\/\/.*$/gm, '$1').replace(/,\s*([}\]])/g, '$1'));
    } catch {
      return `skipped:existing ${relFile} is not parseable JSON - left untouched`;
    }
  }
  if (rootKey === 'mcpServers') {
    doc.mcpServers ??= {};
    doc.mcpServers[serverName] = entry;
  } else {
    doc.$schema ??= opts.schema;
    doc.mcp ??= {};
    doc.mcp.servers ??= {};
    doc.mcp.servers[serverName] = entry;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
  return existed ? 'merged' : 'created';
}

// build one agent's filmcraft MCP entry from a discovered/forced transport.
// returns the entry, or null when this agent cannot express that transport.
function filmcraftEntry(agent, mcp) {
  if (mcp.transport === 'stdio' && agent.mcp.stdio) {
    const [exe, ...args] = mcp.command;
    if (agent.mcp.stdio.commandArray) return { ...(agent.mcp.stdio.type ? { type: agent.mcp.stdio.type } : {}), command: [exe, ...args] };
    return { command: exe, ...(args.length ? { args } : {}) };
  }
  if (mcp.transport === 'http' && agent.mcp.stdio) {
    // http for zcode would need an unverified entry shape - skip it there
    if (agent.id === 'zcode') return null;
    return agent.mcp.shape === 'mcpServers'
      ? { type: 'http', url: mcp.url }
      : { type: 'remote', url: mcp.url };
  }
  return null;
}

// per-agent emission for one workspace. mcp: discovered/forced filmcraft transport or null.
// returns a per-agent report { id, name, skills, instructions, mcp }
export function emitAgent(agent, ws, skillDirs, mcp) {
  const report = { id: agent.id, name: agent.name, skills: null, instructions: null, mcp: 'n/a' };
  report.skills = linkSkills(agent, ws, skillDirs);
  if (agent.id === 'claude-code') {
    const claude = path.join(ws, 'CLAUDE.md');
    if (!fs.existsSync(claude)) {
      fs.writeFileSync(claude, `# CLAUDE.md - read AGENTS.md first

This is a astalene workspace. The doctrine entry point is AGENTS.md (same
folder); skills are linked under ${agent.skillDir}/. Claude Code reads this file,
but AGENTS.md is the canonical instruction source - keep all project rules there.
`);
      report.instructions = 'created CLAUDE.md (pointer)';
    } else report.instructions = 'CLAUDE.md exists';
  } else {
    report.instructions = 'AGENTS.md (native)';
  }
  const entry = mcp ? filmcraftEntry(agent, mcp) : null;
  if (entry) {
    const what = mcp.transport === 'stdio' ? mcp.command.join(' ') : mcp.url;
    // only opencode's config carries the opencode $schema
    const mergeOpts = agent.id === 'opencode' ? { schema: 'https://opencode.ai/config.json' } : {};
    report.mcp = `${mergeMcpServer(ws, agent.mcp.file, agent.mcp.shape, FILMCRAFT_SERVER, entry, mergeOpts)} (${agent.mcp.file}: filmcraft -> ${what})`;
  } else if (mcp && !entry) {
    report.mcp = `not emitted - ${agent.name} config shape for ${mcp.transport} is unverified; configure filmcraft via the agent's own settings`;
  } else {
    report.mcp = 'not emitted - no filmcraft MCP discovered (import it in any agent, or set AST_FILMCRAFT_CMD / AST_FILMCRAFT_URL)';
  }
  return report;
}

// machine status for the manager: registry + local detection + filmcraft transport
export function agentStatus(opts) {
  return {
    agents: AGENTS.map(a => ({
      id: a.id,
      name: a.name,
      skillDir: a.skillDir,
      instructions: a.instructions,
      mcpFile: a.mcp.file,
      mcpNote: a.mcp.note,
      launch: a.launch,
      installed: a.detect(),
    })),
    filmcraft: discoverFilmcraft(opts),
  };
}
