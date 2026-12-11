// Workspace emission: the one command that makes a folder agent-ready. Tests the
// full front door: AGENTS.md doctrine, skill links into both agent dirs, marker,
// first project scaffold, and the refusal/--force semantics.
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

test('bare workspace exits 2 with usage', () => {
  const r = run('workspace');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/);
});

test('workspace emits doctrine + links + marker, and scaffolds the first project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'my-videos');
  const r = run('workspace', ws, '--project', 'promo-alpha');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /AGENTS\.md/);

  const agents = fs.readFileSync(path.join(ws, 'AGENTS.md'), 'utf8');
  assert.match(agents, new RegExp(`${ROOT.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}`), 'AGENTS.md records the platform path');
  assert.match(agents, /GATE 1/, 'doctrine carries the gate etiquette');
  assert.match(agents, /--attest/, 'agents may only attest');
  assert.match(agents, /never hand-edit/i, 'the cannot-cheat list is present');

  const marker = JSON.parse(fs.readFileSync(path.join(ws, '.astalene-workspace.json'), 'utf8'));
  assert.equal(marker.astalene.platform, ROOT);
  assert.equal(typeof marker.astalene.version, 'string');

  // skills linked into BOTH agent dirs, resolving to the canonical platform files
  for (const agentDir of ['.zcode/skills', '.claude/skills']) {
    assert.ok(fs.existsSync(path.join(ws, agentDir, 'core', 'SKILL.md')), `${agentDir}/core linked`);
    assert.ok(fs.existsSync(path.join(ws, agentDir, 'filmcraft', 'SKILL.md')), `${agentDir}/filmcraft linked`);
    assert.ok(fs.existsSync(path.join(ws, agentDir, 'motion-graphics', 'SKILL.md')), `${agentDir}/create pack linked`);
  }

  const tl = JSON.parse(fs.readFileSync(path.join(ws, 'projects', 'promo-alpha', 'plan/json/timeline.json'), 'utf8'));
  assert.equal(tl.project, 'promo-alpha');
});

test('existing dir refused without --force; --force fills in place and never overwrites doctrine', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const ws = path.join(dir, 'ws');
  assert.equal(run('workspace', ws).status, 0);

  const agents = fs.readFileSync(path.join(ws, 'AGENTS.md'), 'utf8');
  assert.equal(run('workspace', ws).status, 1, 'existing dir refused without --force');
  assert.equal(run('workspace', ws, '--force').status, 0, '--force fills in place');
  assert.equal(fs.readFileSync(path.join(ws, 'AGENTS.md'), 'utf8'), agents, '--force must not overwrite AGENTS.md');
  assert.equal(run('workspace', ws, '--force', '--project', 'second-film').status, 0);
  assert.ok(fs.existsSync(path.join(ws, 'projects', 'second-film', 'plan/json/timeline.json')), '--force can still scaffold new projects');
});

test('bad slug rejected', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-ws-'));
  const r = run('workspace', path.join(dir, 'ws'), '--project', 'Bad Slug');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /slug/);
});
