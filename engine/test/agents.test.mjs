// Agent registry + `agents` command: the support matrix for zcode, claude-code,
// opencode, codex and mistral-vibe (paths verified against each agent's docs, 2026-12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const BIN = path.join(ROOT, 'bin', 'astalene.mjs');
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

const IDS = ['zcode', 'claude-code', 'opencode', 'codex', 'mistral-vibe'];

test('agents --json: contract with the manager (ids, dirs, launch, installed booleans, servers, filmcraft transport)', () => {
  const r = run('agents', '--json');
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout); // pure JSON on stdout
  assert.equal(typeof doc.version, 'string');
  assert.deepEqual(doc.agents.map(a => a.id), IDS);
  for (const a of doc.agents) {
    assert.equal(typeof a.installed, 'boolean');
    assert.ok(a.skillDir === null || /^\.[a-z/-]+skills$/.test(a.skillDir),
      `skillDir: ${a.skillDir} (null = doctrine via AGENTS.md, no verified dir)`);
    assert.equal(typeof a.launch, 'string');
    // mcpFile null (plugin-provided) or a relative workspace path
    assert.ok(a.mcpFile === null || !path.isAbsolute(a.mcpFile));
  }
  const byId = Object.fromEntries(doc.agents.map(a => [a.id, a]));
  assert.equal(byId['claude-code'].mcpFile, '.mcp.json');
  assert.equal(byId.opencode.mcpFile, 'opencode.json');
  assert.equal(byId.zcode.mcpFile, '.zcode/config.json', 'zcode workspace wiring exists (plugin is the alternative)');
  assert.equal(byId.codex.mcpFile, '.codex/config.toml');
  assert.equal(byId['mistral-vibe'].mcpFile, '.vibe/config.toml');
  assert.equal(byId.codex.skillDir, null, 'codex workspace skills dir unverified - doctrine via AGENTS.md');
  // server registry: filmcraft + soundcraft + gridcraft, each discovered-or-null
  assert.deepEqual(doc.servers.map(s => s.id), ['filmcraft', 'soundcraft', 'gridcraft']);
  for (const s of doc.servers) assert.ok(s.mcp === null || ['stdio', 'http'].includes(s.mcp.transport));
  // filmcraft transport depends on the machine (discovered or not) - shape, not value
  assert.ok(doc.filmcraft === null || ['stdio', 'http'].includes(doc.filmcraft.transport), `filmcraft: ${JSON.stringify(doc.filmcraft)}`);
  if (doc.filmcraft?.transport === 'stdio') {
    assert.ok(Array.isArray(doc.filmcraft.command) && doc.filmcraft.command.length >= 1);
    assert.equal(typeof doc.filmcraft.source, 'string');
  }
});

// HOME-isolated runs: discovery must not see the developer's real agent configs
const isolated = (mockHome, ...args) => spawnSync(process.execPath, [BIN, ...args], {
  encoding: 'utf8', env: { ...process.env, HOME: mockHome, AST_FILMCRAFT_CMD: undefined, AST_FILMCRAFT_URL: undefined },
});

function mockHomeWithFilmcraft(dir) {
  const home = path.join(dir, 'home');
  fs.mkdirSync(path.join(home, '.zcode', 'cli'), { recursive: true });
  fs.writeFileSync(path.join(home, '.zcode', 'cli', 'config.json'), JSON.stringify({
    mcp: { servers: { filmcraft: { command: 'filmcraft-cli', args: ['mcp'] } } },
  }));
  return home;
}

test('agents --json is pure JSON on stdout; human mode is a table', () => {
  assert.equal(JSON.parse(run('agents', '--json').stdout).agents.length, 5);
  const human = run('agents');
  for (const name of ['ZCode', 'Claude Code', 'OpenCode', 'Codex CLI', 'Mistral Vibe']) assert.match(human.stdout, new RegExp(name));
  assert.match(human.stdout, /soundcraft/);
  assert.match(human.stdout, /gridcraft/);
});

test('workspace: default wires ALL agents (skills dirs + instruction files)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  const r = run('workspace', ws, '--agent', 'all');
  assert.equal(r.status, 0, r.stderr);
  for (const dirName of ['.zcode/skills', '.claude/skills', '.opencode/skills']) {
    assert.ok(fs.existsSync(path.join(ws, dirName, 'core', 'SKILL.md')), `${dirName} linked`);
  }
  assert.ok(fs.existsSync(path.join(ws, 'CLAUDE.md')), 'claude-code pointer emitted');
  assert.match(fs.readFileSync(path.join(ws, 'CLAUDE.md'), 'utf8'), /AGENTS\.md/);
  const marker = JSON.parse(fs.readFileSync(path.join(ws, '.astalene-workspace.json'), 'utf8'));
  assert.deepEqual(marker.astalene.agents, IDS, 'marker records wired agents');
  assert.match(fs.readFileSync(path.join(ws, 'AGENTS.md'), 'utf8'), /Agents wired/);
});

test('workspace: --agent selects exactly the requested agents', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  const r = run('workspace', ws, '--agent', 'claude-code');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(ws, '.claude/skills/core/SKILL.md')));
  assert.ok(!fs.existsSync(path.join(ws, '.zcode')), 'unselected agent must not be wired');
  assert.ok(!fs.existsSync(path.join(ws, '.opencode')), 'unselected agent must not be wired');
  const marker = JSON.parse(fs.readFileSync(path.join(ws, '.astalene-workspace.json'), 'utf8'));
  assert.deepEqual(marker.astalene.agents, ['claude-code']);
});

test('workspace: unknown agent id exits 2 with guidance', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const r = run('workspace', path.join(dir, 'ws'), '--agent', 'cursor');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown agent/);
  assert.match(r.stderr, /zcode, claude-code, opencode, codex, mistral-vibe/);
});

test('workspace: --filmcraft-url emits native configs for every agent (JSON + TOML)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  const r = run('workspace', ws, '--filmcraft-url', 'http://127.0.0.1:7600/mcp');
  assert.equal(r.status, 0, r.stderr);
  const claude = JSON.parse(fs.readFileSync(path.join(ws, '.mcp.json'), 'utf8'));
  assert.deepEqual(claude.mcpServers.filmcraft, { type: 'http', url: 'http://127.0.0.1:7600/mcp' });
  const opencode = JSON.parse(fs.readFileSync(path.join(ws, 'opencode.json'), 'utf8'));
  assert.equal(opencode.$schema, 'https://opencode.ai/config.json');
  assert.deepEqual(opencode.mcp.servers.filmcraft, { type: 'remote', url: 'http://127.0.0.1:7600/mcp' });
  // codex: TOML [mcp_servers.filmcraft] with url
  const codex = fs.readFileSync(path.join(ws, '.codex', 'config.toml'), 'utf8');
  assert.match(codex, /\[mcp_servers\.filmcraft\]/);
  assert.match(codex, /url = "http:\/\/127\.0\.0\.1:7600\/mcp"/);
  // vibe: TOML [[mcp_servers]] array entry with name/transport/url, plus skill_paths
  const vibe = fs.readFileSync(path.join(ws, '.vibe', 'config.toml'), 'utf8');
  assert.match(vibe, /\[\[mcp_servers\]\]/);
  assert.match(vibe, /name = "filmcraft"/);
  assert.match(vibe, /transport = "http"/);
  assert.match(vibe, /skill_paths = \[/);
  assert.match(vibe, new RegExp(path.join(ROOT, 'skills').replace(/[\\/]/g, '[\\\\/]')));
});

test('workspace: no filmcraft discovered -> no mcp files, advisory in doctrine', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  const home = path.join(dir, 'empty-home');
  fs.mkdirSync(home);
  delete process.env.AST_FILMCRAFT_URL;
  const r = isolated(home, 'workspace', ws);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(ws, '.mcp.json')), 'nothing discovered -> nothing invented');
  assert.ok(!fs.existsSync(path.join(ws, '.zcode', 'config.json')));
  assert.ok(!fs.existsSync(path.join(ws, '.codex')), 'no codex TOML without discovery');
  // vibe: skill_paths is discovery-independent (the skills mechanism, not MCP),
  // so the file may exist but carries NO server entry
  const vibeEmpty = fs.existsSync(path.join(ws, '.vibe', 'config.toml'))
    ? fs.readFileSync(path.join(ws, '.vibe', 'config.toml'), 'utf8') : '';
  assert.doesNotMatch(vibeEmpty, /\[\[mcp_servers\]\]/, 'no server entries invented without discovery');
  assert.match(fs.readFileSync(path.join(ws, 'AGENTS.md'), 'utf8'), /not emitted - no craft MCP discovered/);
});

test('workspace: DISCOVERED stdio config lands in each agent native shape', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  const home = mockHomeWithFilmcraft(dir);
  const r = isolated(home, 'workspace', ws);
  assert.equal(r.status, 0, r.stderr);
  const zcode = JSON.parse(fs.readFileSync(path.join(ws, '.zcode', 'config.json'), 'utf8'));
  assert.deepEqual(zcode.mcp.servers.filmcraft, { command: 'filmcraft-cli', args: ['mcp'] });
  assert.equal(zcode.$schema, undefined, 'no foreign schema in the zcode config');
  const claude = JSON.parse(fs.readFileSync(path.join(ws, '.mcp.json'), 'utf8'));
  assert.deepEqual(claude.mcpServers.filmcraft, { command: 'filmcraft-cli', args: ['mcp'] });
  const opencode = JSON.parse(fs.readFileSync(path.join(ws, 'opencode.json'), 'utf8'));
  assert.equal(opencode.$schema, 'https://opencode.ai/config.json');
  assert.deepEqual(opencode.mcp.servers.filmcraft, { type: 'local', command: ['filmcraft-cli', 'mcp'] });
});

test('workspace: --filmcraft-cmd overrides discovery and splits quoted commands', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  const home = mockHomeWithFilmcraft(dir); // discovery WOULD find something - flag must win
  const r = isolated(home, 'workspace', ws, '--filmcraft-cmd', "'/opt/filmcraft/fc' --mcp --stdio");
  assert.equal(r.status, 0, r.stderr);
  const claude = JSON.parse(fs.readFileSync(path.join(ws, '.mcp.json'), 'utf8'));
  assert.deepEqual(claude.mcpServers.filmcraft, { command: '/opt/filmcraft/fc', args: ['--mcp', '--stdio'] }, 'quoted exe split, flag beats discovery');
});

test('workspace: --force merges an existing .mcp.json and never clobbers other servers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  assert.equal(run('workspace', ws, '--force').status, 0);
  fs.writeFileSync(path.join(ws, '.mcp.json'), JSON.stringify({ mcpServers: { other: { type: 'http', url: 'https://example.com/mcp' } } }));
  const r = run('workspace', ws, '--force', '--filmcraft-url', 'http://127.0.0.1:7600/mcp');
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(path.join(ws, '.mcp.json'), 'utf8'));
  assert.deepEqual(doc.mcpServers.other, { type: 'http', url: 'https://example.com/mcp' }, 'pre-existing server preserved');
  assert.ok(doc.mcpServers.filmcraft, 'filmcraft added');
});

test('workspace: unparseable existing .mcp.json is left untouched (never clobber user config)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  assert.equal(run('workspace', ws, '--force').status, 0);
  const raw = '{ "mcpServers": { "broken": }'; // invalid json
  fs.writeFileSync(path.join(ws, '.mcp.json'), raw);
  const r = run('workspace', ws, '--force', '--filmcraft-url', 'http://127.0.0.1:7600/mcp');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(ws, '.mcp.json'), 'utf8'), raw, 'file untouched');
  assert.match(r.stdout, /left untouched/);
});

/* ---- multi-server wiring (filmcraft + soundcraft + gridcraft) ---- */

test('workspace: --soundcraft-cmd wires the new server into every agent native shape', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  const home = path.join(dir, 'home'); // empty home: flag-driven, not discovered
  fs.mkdirSync(home);
  const r = isolated(home, 'workspace', ws, '--soundcraft-cmd', "'/opt/soundcraft/sc' mcp", '--gridcraft-url', 'http://127.0.0.1:7620/mcp');
  assert.equal(r.status, 0, r.stderr);
  const claude = JSON.parse(fs.readFileSync(path.join(ws, '.mcp.json'), 'utf8'));
  assert.deepEqual(claude.mcpServers.soundcraft, { command: '/opt/soundcraft/sc', args: ['mcp'] });
  assert.deepEqual(claude.mcpServers.gridcraft, { type: 'http', url: 'http://127.0.0.1:7620/mcp' });
  const codex = fs.readFileSync(path.join(ws, '.codex', 'config.toml'), 'utf8');
  assert.match(codex, /\[mcp_servers\.soundcraft\]/);
  assert.match(codex, /command = "\/opt\/soundcraft\/sc"/);
  assert.match(codex, /\[mcp_servers\.gridcraft\]/);
  const vibe = fs.readFileSync(path.join(ws, '.vibe', 'config.toml'), 'utf8');
  assert.match(vibe, /name = "soundcraft"/);
  assert.match(vibe, /transport = "stdio"/);
  assert.match(vibe, /name = "gridcraft"/);
  // flag beats discovery, per server: no filmcraft source -> no filmcraft entry anywhere
  assert.doesNotMatch(codex, /mcp_servers\.filmcraft/);
});

test('workspace: AST_SOUNDCRAFT_CMD discovery works like filmcraft discovery', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  const r = spawnSync(process.execPath, [BIN, 'workspace', ws], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, AST_SOUNDCRAFT_CMD: 'soundcraft-cli mcp', AST_FILMCRAFT_CMD: undefined, AST_FILMCRAFT_URL: undefined },
  });
  assert.equal(r.status, 0, r.stderr);
  const claude = JSON.parse(fs.readFileSync(path.join(ws, '.mcp.json'), 'utf8'));
  assert.deepEqual(claude.mcpServers.soundcraft, { command: 'soundcraft-cli', args: ['mcp'] });
  assert.equal(claude.mcpServers.filmcraft, undefined);
});

test('workspace: pre-existing TOML content is preserved when wiring codex/vibe', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  assert.equal(run('workspace', ws, '--force').status, 0);
  const existing = `# my codex config
model = "o5"
sandbox_mode = "workspace-write"

[mcp_servers.other]
command = "npx"
args = ["-y", "other-mcp"]
`;
  // host MCP discovery decides whether `workspace` created .codex/ already;
  // create it explicitly so this test is hermetic on a clean CI runner.
  fs.mkdirSync(path.join(ws, '.codex'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.codex', 'config.toml'), existing);
  const r = run('workspace', ws, '--force', '--filmcraft-url', 'http://127.0.0.1:7600/mcp');
  assert.equal(r.status, 0, r.stderr);
  const doc = fs.readFileSync(path.join(ws, '.codex', 'config.toml'), 'utf8');
  assert.match(doc, /# my codex config/);
  assert.match(doc, /model = "o5"/);
  assert.match(doc, /\[mcp_servers\.other\]/, 'pre-existing server preserved');
  assert.match(doc, /\[mcp_servers\.filmcraft\]/, 'filmcraft added');
});

test('workspace: TOML wiring is idempotent (second run leaves byte-identical files)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  assert.equal(run('workspace', ws, '--filmcraft-url', 'http://127.0.0.1:7600/mcp').status, 0);
  const codexBefore = fs.readFileSync(path.join(ws, '.codex', 'config.toml'), 'utf8');
  const vibeBefore = fs.readFileSync(path.join(ws, '.vibe', 'config.toml'), 'utf8');
  const r = run('workspace', ws, '--force', '--filmcraft-url', 'http://127.0.0.1:7600/mcp');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(ws, '.codex', 'config.toml'), 'utf8'), codexBefore, 'codex toml unchanged');
  assert.equal(fs.readFileSync(path.join(ws, '.vibe', 'config.toml'), 'utf8'), vibeBefore, 'vibe toml unchanged');
  assert.match(r.stdout, /unchanged/);
});

test('workspace: garbage existing TOML for codex is left untouched (never clobber user config)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  assert.equal(run('workspace', ws, '--force').status, 0);
  const raw = 'this is not toml {{{'; // no TOML structure at all
  fs.mkdirSync(path.join(ws, '.codex'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.codex', 'config.toml'), raw);
  const r = run('workspace', ws, '--force', '--filmcraft-url', 'http://127.0.0.1:7600/mcp');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(ws, '.codex', 'config.toml'), 'utf8'), raw, 'file untouched');
  assert.match(r.stdout, /left untouched|does not look like TOML/);
});

test('agents --json: servers registry carries the discovery source chain hints', () => {
  const doc = JSON.parse(run('agents', '--json').stdout);
  const ids = doc.servers.map(s => s.id);
  assert.ok(ids.includes('soundcraft') && ids.includes('gridcraft'));
  for (const s of doc.servers) assert.equal(typeof s.hint, 'string');
});
