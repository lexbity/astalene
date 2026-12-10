// Agent registry: the single source of truth for coding-agent integrations.
// Consumed by engine/workspace.mjs (emission), the `agents` CLI command (machine
// status), the doctor (filmcraft/soundcraft/gridcraft checks) and the desktop
// manager (Agents tab).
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
// - Codex CLI: instructions AGENTS.md (native; its docs carry an AGENTS.md section).
//           Config ~/.codex/config.toml (TOML; project .codex/config.toml trusted-only)
//           -> [mcp_servers.<name>] tables: stdio {command, args, env}; http {url}.
//           A workspace skills dir is NOT verified -> no skill links emitted; the
//           doctrine reaches Codex through AGENTS.md. Facts: codex-docs.com
//           /en/docs/extend/mcp + /en/docs/config-file/config-reference (2026-12).
// - Mistral Vibe (CLI): instructions AGENTS.md (native, loaded per trusted dir).
//           Config ~/.vibe/config.toml + project .vibe/config.toml (TOML, merged;
//           project wins) -> [[mcp_servers]] array-of-tables:
//           {name, transport = "stdio", command, args} / {name, transport = "http", url}.
//           Skills load via `skill_paths` -> the project config points at
//           <platform>/skills (single source of truth, no copies).
//           Facts: docs.mistral.ai/vibe/code/cli mcp-servers + configuration (2026-12).
// MCP server registry (MCP_SERVERS): filmcraft, soundcraft, gridcraft. Discovery
// per server: AST_<ID>_CMD > AST_<ID>_URL > the agent configs the user already has
// ("import once in any agent, wire everywhere"). Config files are MERGED, never
// clobbered; unparseable files are left untouched with a warning.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const FILMCRAFT_SERVER = 'filmcraft';

// The craft-app MCP servers this platform wires, in spine order of use.
export const MCP_SERVERS = [
  { id: 'filmcraft', hint: 'filmcraft-cli mcp', why: 'video NLE: multi-scene master, edit genre, .fcproj handoff' },
  { id: 'soundcraft', hint: 'soundcraft-cli mcp', why: 'music/audio DAW: cue mix, SFX passes, bounce at -14 LUFS' },
  { id: 'gridcraft', hint: 'gridcraft-cli mcp', why: 'spreadsheets: board.xlsx authoring surface (human still gates it)' },
];
export const serverById = id => MCP_SERVERS.find(s => s.id === id);

// discover how ONE server's MCP is reachable on this machine.
// precedence: AST_<ID>_CMD > AST_<ID>_URL > zcode user config > ~/.agents/mcp.json.
export function discoverServer(id, { home = os.homedir(), env = process.env } = {}) {
  const up = id.toUpperCase();
  if (env[`AST_${up}_CMD`]) {
    return { transport: 'stdio', command: splitCmd(env[`AST_${up}_CMD`]), source: `AST_${up}_CMD` };
  }
  if (env[`AST_${up}_URL`]) {
    return { transport: 'http', url: env[`AST_${up}_URL`], source: `AST_${up}_URL` };
  }
  for (const [file, rootKey] of [['.zcode/cli/config.json', 'zcode'], ['.agents/mcp.json', 'agents']]) {
    const p = path.join(home, file);
    try {
      if (!fs.existsSync(p)) continue;
      const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
      const server = rootKey === 'zcode'
        ? doc?.mcp?.servers?.[id]
        : doc?.mcpServers?.[id];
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

export const discoverServers = (opts = {}) =>
  MCP_SERVERS.map(s => ({ id: s.id, ...discoverServer(s.id, opts) })).filter(d => d.transport);

// compat alias: filmcraft was the first wired server; doctor and older callers
// use this name.
export const discoverFilmcraft = (opts = {}) => discoverServer(FILMCRAFT_SERVER, opts);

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
  {
    id: 'codex',
    name: 'Codex CLI',
    skillDir: null, // workspace skills dir unverified - doctrine reaches it via AGENTS.md
    instructions: 'AGENTS.md (native)',
    mcp: { file: '.codex/config.toml', toml: 'table', note: 'TOML [mcp_servers.<name>] tables; project config is trusted-only' },
    launch: 'codex',
    detect: () => fs.existsSync(path.join(os.homedir(), '.codex')),
  },
  {
    id: 'mistral-vibe',
    name: 'Mistral Vibe',
    skillDir: '.vibe/skills', // informational; loading happens via skill_paths in .vibe/config.toml
    instructions: 'AGENTS.md (native)',
    mcp: { file: '.vibe/config.toml', toml: 'array', note: 'TOML [[mcp_servers]] array-of-tables (name/transport/command/args)' },
    launch: 'vibe',
    detect: () => fs.existsSync(path.join(os.homedir(), '.vibe')),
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
// agents with skillDir === null load doctrine via AGENTS.md only - skip cleanly.
export function linkSkills(agent, ws, skillDirs) {
  if (!agent.skillDir) return { linked: 0, copied: 0, note: 'skills dir unverified - doctrine via AGENTS.md' };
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

/* ---- TOML merge (codex + mistral-vibe): textual, minimal, idempotent ----
 * We do not parse TOML. We split the file into header-delimited blocks, find OUR
 * block, replace it in place (or append), and leave every other byte alone. A
 * block is one header line plus everything up to the next header - which is also
 * how TOML scopes subtables, so a Vibe `[mcp_servers.auth]` after an entry stays
 * attached to that entry's block. */
const tomlVal = v => Array.isArray(v)
  ? `[${v.map(x => JSON.stringify(x)).join(', ')}]`
  : JSON.stringify(v);

function tomlServerBlock(kind, name, entry) {
  const lines = [];
  if (kind === 'array') {
    lines.push('[[mcp_servers]]', `name = ${JSON.stringify(name)}`);
    for (const [k, v] of Object.entries(entry)) lines.push(`${k} = ${tomlVal(v)}`);
  } else {
    lines.push(`[mcp_servers.${name}]`);
    for (const [k, v] of Object.entries(entry)) lines.push(`${k} = ${tomlVal(v)}`);
  }
  return lines;
}
const normToml = lines => lines.map(l => l.trim()).filter(l => l && !l.startsWith('#')).join('\n');

// merge ONE server's block into a TOML config. Returns the mergeMcpServer verb set.
export function mergeTomlServer(ws, relFile, kind, serverName, entry) {
  const file = path.join(ws, relFile);
  const blockLines = tomlServerBlock(kind, serverName, entry);
  let existed = false;
  let blocks = [{ header: null, lines: [] }];
  if (fs.existsSync(file)) {
    existed = true;
    const raw = fs.readFileSync(file, 'utf8');
    // sanity: refuse to edit something that shows no TOML structure at all
    // (no header line and no `key =` assignment anywhere)
    if (raw.trim() && !/\[[^\]]*\]/.test(raw) && !/^[^\n]*=[^\n]*$/m.test(raw)) {
      return `skipped:existing ${relFile} does not look like TOML - left untouched`;
    }
    blocks = [];
    let cur = { header: null, lines: [] };
    for (const line of raw.split('\n')) {
      if (/^\s*\[\[?/.test(line)) { if (cur.lines.length) blocks.push(cur); cur = { header: line.trim(), lines: [line] }; }
      else cur.lines.push(line);
    }
    if (cur.lines.length) blocks.push(cur);
  }
  const idx = blocks.findIndex(b => kind === 'table'
    ? b.header === `[mcp_servers.${serverName}]`
    : b.header === '[[mcp_servers]]'
      && b.lines.some(l => new RegExp(`^\\s*name\\s*=\\s*["']${serverName}["']\\s*$`).test(l)));
  const what = idx >= 0
    ? (normToml(blocks[idx].lines) === normToml(blockLines) ? 'unchanged' : 'merged')
    : (existed ? 'merged' : 'created');
  if (what === 'unchanged') return what;
  if (idx >= 0) blocks[idx].lines = blockLines;
  else blocks.push({ header: null, lines: ['', ...blockLines] });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = blocks.map(b => b.lines.join('\n')).join('\n');
  fs.writeFileSync(file, (existed ? text : text.replace(/^\n+/, '')).replace(/\n*$/, '\n'));
  return what;
}

// Mistral Vibe loads skills from `skill_paths` in .vibe/config.toml — point it at
// the platform's skills dir (single source of truth, nothing copied). Duplicate
// keys are invalid TOML, so an existing array is extended, never re-declared.
export function mergeVibeSkillPaths(ws, platformRoot) {
  const file = path.join(ws, '.vibe', 'config.toml');
  const item = `"${path.join(platformRoot, 'skills')}"`;
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `skill_paths = [${item}]\n`);
    return `created (skill_paths -> ${path.join(platformRoot, 'skills')})`;
  }
  const raw = fs.readFileSync(file, 'utf8');
  if (raw.includes(item)) return `unchanged (skill_paths -> ${path.join(platformRoot, 'skills')})`;
  if (/^skill_paths\s*=\s*\[([\s\S]*?)\]/m.test(raw)) {
    const fixed = raw.replace(/^skill_paths\s*=\s*\[([\s\S]*?)\]/m, (_, inner) => {
      const items = inner.split(',').map(s => s.trim()).filter(Boolean);
      return `skill_paths = [${[...items, item].join(', ')}]`;
    });
    fs.writeFileSync(file, fixed);
    return `merged (skill_paths -> ${path.join(platformRoot, 'skills')})`;
  }
  fs.writeFileSync(file, `${raw}${raw.endsWith('\n') ? '' : '\n'}skill_paths = [${item}]\n`);
  return `merged (skill_paths -> ${path.join(platformRoot, 'skills')})`;
}


// build one agent's entry for ONE discovered/forced server transport. Returns the
// entry, or null when this agent cannot express that transport (honest skip).
function serverEntry(agent, mcp) {
  if (mcp.transport === 'stdio' && (agent.mcp.stdio || agent.mcp.toml)) {
    const [exe, ...args] = mcp.command;
    if (agent.mcp.toml === 'table') return { command: exe, ...(args.length ? { args } : {}) };
    if (agent.mcp.toml === 'array') return { transport: 'stdio', command: exe, ...(args.length ? { args } : []) };
    if (agent.mcp.stdio.commandArray) return { ...(agent.mcp.stdio.type ? { type: agent.mcp.stdio.type } : {}), command: [exe, ...args] };
    return { command: exe, ...(args.length ? { args } : {}) };
  }
  if (mcp.transport === 'http') {
    if (agent.mcp.toml === 'table') return { url: mcp.url };
    if (agent.mcp.toml === 'array') return { transport: 'http', url: mcp.url };
    if (agent.mcp.stdio) {
      // http for zcode would need an unverified entry shape - skip it there
      if (agent.id === 'zcode') return null;
      return agent.mcp.shape === 'mcpServers'
        ? { type: 'http', url: mcp.url }
        : { type: 'remote', url: mcp.url };
    }
  }
  return null;
}

// per-agent emission for one workspace. servers: array of discovered/forced
// transports [{id, transport, command|url, source}] (a bare legacy filmcraft
// transport object is accepted and wrapped). opts.platformRoot enables Vibe
// skill_paths. Returns a per-agent report { id, name, skills, instructions, mcp }.
export function emitAgent(agent, ws, skillDirs, servers, opts = {}) {
  let list = servers ?? [];
  if (list && !Array.isArray(list)) list = [{ id: FILMCRAFT_SERVER, ...list }];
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
  if (agent.id === 'mistral-vibe' && opts.platformRoot) {
    report.skills = mergeVibeSkillPaths(ws, opts.platformRoot);
  }
  const parts = [];
  for (const s of list) {
    const entry = serverEntry(agent, s);
    if (entry) {
      const what = s.transport === 'stdio' ? s.command.join(' ') : s.url;
      const merged = agent.mcp.toml
        ? mergeTomlServer(ws, agent.mcp.file, agent.mcp.toml, s.id, entry)
        : mergeMcpServer(ws, agent.mcp.file, agent.mcp.shape, s.id, entry,
          agent.id === 'opencode' ? { schema: 'https://opencode.ai/config.json' } : {});
      parts.push(`${merged} (${s.id} -> ${what} via ${s.source})`);
    } else {
      parts.push(`${s.id}: not emitted - ${agent.name} config shape for ${s.transport} is unverified`);
    }
  }
  report.mcp = parts.length ? parts.join(' · ') : 'not emitted - no craft MCP discovered (AST_FILMCRAFT_CMD / AST_SOUNDCRAFT_CMD / AST_GRIDCRAFT_CMD, or import in any agent)';
  return report;
}

// machine status for the manager: registry + local detection + per-server transports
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
    servers: MCP_SERVERS.map(s => ({ id: s.id, hint: s.hint, why: s.why, mcp: discoverServer(s.id, opts) })),
    filmcraft: discoverFilmcraft(opts), // compat: manager/tests read the filmcraft transport
  };
}
