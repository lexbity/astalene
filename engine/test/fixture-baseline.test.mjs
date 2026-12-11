// S6 / FR-11: the hyperframes pin is an accept/reject oracle over real renders.
// Renders BOTH fixtures (seek path unchanged, fixture-hf via the hyperframes CLI),
// asserts byte-stability against docs/upgrades/baselines-0.10.28.json, then
// re-runs the prover, lint, probe floors and the 5-order determinism check.
// Baselines are environment-specific (chromium/fonts/ffmpeg all touch pixels and
// the encoder), so strict equality is asserted only for a recorded fingerprint;
// on any other machine the test still proves repeat-render determinism + floors
// and says so out loud (never a silent pass). AST_BASELINE_RECORD=<file> records
// a candidate environment entry instead of comparing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertEnvelope, ROOT_DIR } from './helpers.mjs';
const ensureLayout = d => { for (const sub of ['plan', 'plan/json', 'plan/style', 'plan/packets', 'finish', 'finish/json', 'bin', 'scenes']) fs.mkdirSync(path.join(d, sub), { recursive: true }); return d; };

const ENGINE = path.join(ROOT_DIR, 'engine');
const HF = path.join(ROOT_DIR, 'node_modules', '.bin', 'hyperframes');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
const BASELINES = path.join(ROOT_DIR, 'docs', 'upgrades', 'baselines-0.10.28.json');
const FIXTURE = path.join(ROOT_DIR, 'examples', 'fixture');
const FIXTURE_HF = path.join(ROOT_DIR, 'examples', 'fixture-hf');
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
const firstLine = s => (s ?? '').trim().split('\n')[0] ?? '';
const hasFF = sh('ffmpeg', ['-version']).status === 0 && sh('ffprobe', ['-version']).status === 0;
const chrome = [process.env.AST_CHROME, '/usr/sbin/chromium', '/usr/bin/chromium'].find(p => p && fs.existsSync(p));
const hfChrome = (() => {
  const base = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome');
  if (!fs.existsSync(base)) return null;
  for (const d of fs.readdirSync(base).sort().reverse()) {
    const p = path.join(base, d, 'chrome-linux64', 'chrome');
    if (fs.existsSync(p)) return p;
  }
  return null;
})();
const can = hasFF && !!chrome && fs.existsSync(HF);
const tmp = () => ensureLayout(fs.mkdtempSync(path.join(os.tmpdir(), 'ast-baseline-')));
// same procedure as the pre-bump capture: copy the fixture (incl. .hyperframes),
// remove generated out/ so every render starts from identical authored state.
const fresh = src => {
  const d = tmp();
  fs.cpSync(src, d, { recursive: true });
  fs.rmSync(path.join(d, 'finish'), { recursive: true, force: true });
  return d;
};

function envDetails() {
  return {
    node: process.versions.node,
    ffmpeg: firstLine(sh('ffmpeg', ['-version']).stdout),
    chromium_seek: chrome ? `${chrome} ${firstLine(sh(chrome, ['--version']).stdout)}` : 'none',
    chromium_hyperframes: hfChrome ? firstLine(sh(hfChrome, ['--version']).stdout) : 'none',
    fonts: firstLine(sh('fc-list', [':', 'family']).stdout) ? sh('fc-list', [':', 'family']).stdout.trim().split('\n').length : 0,
    hyperframes: JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'node_modules', 'hyperframes', 'package.json'), 'utf8')).version,
  };
}
const fingerprint = details => crypto.createHash('sha256').update(JSON.stringify(details)).digest('hex');

// argv built from the temp copy; `out` is the output file, `cwd` the project dir.
const RENDERS = [
  { id: 'fixture-hf/hf-looks', fixture: FIXTURE_HF, file: d => path.join(d, 'finish', 'video.mp4'),
    argv: d => [HF, 'render', '-o', path.join(d, 'finish', 'video.mp4'), '-q', 'looks', '--fps', '30'],
    cwd: d => path.join(d, 'scenes') },
  { id: 'fixture-hf/hf-draft', fixture: FIXTURE_HF, file: d => path.join(d, 'bin', 'draft.mp4'),
    argv: d => [HF, 'render', '-o', path.join(d, 'bin', 'draft.mp4'), '-q', 'draft', '--fps', '30'],
    cwd: d => path.join(d, 'scenes') },
  // --workers 1: default 4-worker --fast (JPEG) capture is NOT byte-stable across
  // runs on this host (surfaced in the upgrade record); the baseline oracle needs
  // a deterministic command, and the renderer itself stays frozen (S6 non-goal).
  { id: 'fixture/seek-draft', fixture: FIXTURE, file: d => path.join(d, 'bin', 'draft.mp4'),
    argv: d => [process.execPath, path.join(ENGINE, 'seek-render.mjs'), path.join(d, 'scenes', 'index.html'),
      path.join(d, 'bin', 'draft.mp4'), '--fast', '--fps', '30', '--duration', '6', '--workers', '1',
      '--audio', path.join(d, 'assets', 'music', 'audio.wav')], cwd: d => d },
];

test('FR-11: hyperframes pin, companion pins and baseline file agree on 0.10.28', () => {
  assert.equal(PKG.dependencies.hyperframes, '0.10.28');
  assert.equal(fs.existsSync(BASELINES), true, 'docs/upgrades/baselines-0.10.28.json must ship on a clean clone');
  const doc = JSON.parse(fs.readFileSync(BASELINES, 'utf8'));
  assert.equal(doc.version, 1);
  assert.equal(doc.hyperframes, '0.10.28');
  assert.deepEqual(doc.companion_pins, { '@hyperframes/shader-transitions': PKG.dependencies['@hyperframes/shader-transitions'] });
  assert.ok(doc.environments.length >= 1, 'at least one recorded environment is the upgrade oracle');
  assert.deepEqual(Object.keys(doc.renders).sort(), RENDERS.map(r => r.id).sort());
});

test('FR-11: both fixtures render, repeat byte-identically, and match the 0.10.28 baselines', t => {
  if (!can) return t.skip('ffmpeg, chromium and the hyperframes CLI are needed');
  const doc = JSON.parse(fs.readFileSync(BASELINES, 'utf8'));
  const details = envDetails();
  assert.equal(details.hyperframes, '0.10.28', 'installed hyperframes must be the pinned version');
  const fp = fingerprint(details);
  const recorded = doc.environments.find(e => e.fingerprint === fp);
  const hashes = {};
  for (const r of RENDERS) {
    const d = fresh(r.fixture);
    fs.mkdirSync(path.join(d, 'finish'), { recursive: true });
    const argv = r.argv(d);
    const run = () => sh(argv[0], argv.slice(1), { cwd: r.cwd(d), env: { ...process.env, AST_CHROME: chrome } });
    const a = run();
    assert.equal(a.status, 0, `${r.id}: ${a.stderr || a.stdout}`);
    const first = sha(r.file(d));
    const b = run();
    assert.equal(b.status, 0, `${r.id} repeat: ${b.stderr || b.stdout}`);
    assert.equal(sha(r.file(d)), first, `${r.id}: repeat render must be byte-identical (determinism)`);
    hashes[r.id] = first;
    // probe floors come from the IR, not a hardcoded expectation string
    const tl = JSON.parse(fs.readFileSync(path.join(d, 'plan/json/timeline.json'), 'utf8'));
    const f = tl.format ?? {};
    const expect = `width:${f.width},height:${f.height},fps:${f.fps},dur:${f.duration},faststart:yes`;
    const p = sh(process.execPath, [path.join(ENGINE, 'probe.mjs'), r.file(d), '--expect', expect, '--json']);
    const env = assertEnvelope(p.stdout, `${r.id} probe`);
    assert.equal(env.findings.filter(x => x.severity === 'error').length, 0, JSON.stringify(env.findings));
    assert.equal(p.status, 0, `${r.id} probe: ${p.stderr}`);
    t.diagnostic(`${r.id}: ${first} (${fs.statSync(r.file(d)).size} bytes)`);
  }
  if (process.env.AST_BASELINE_RECORD) {
    fs.writeFileSync(process.env.AST_BASELINE_RECORD, JSON.stringify({ fingerprint: fp, details, hashes }, null, 2) + '\n');
    t.diagnostic(`recorded candidate environment to ${process.env.AST_BASELINE_RECORD}`);
    return;
  }
  if (!recorded) {
    // honest absence: no oracle for this toolchain. Determinism + floors above
    // are still proven; the upgrade verdict for this environment is NOT claimed.
    t.diagnostic(`no baseline for fingerprint ${fp} (${JSON.stringify(details)}); strict sha256 comparison skipped`);
    return;
  }
  for (const id of Object.keys(hashes))
    assert.equal(hashes[id], recorded.hashes[id], `${id} drifted from the 0.10.28 baseline`);
});

test('FR-11: hyperframes lint, the 5-order prover and probe floors stay green', t => {
  if (!can) return t.skip('ffmpeg, chromium and the hyperframes CLI are needed');
  const d = fresh(FIXTURE_HF);
  const lint = sh(HF, ['lint'], { cwd: path.join(d, 'scenes') });
  assert.equal(lint.status, 0, lint.stdout + lint.stderr);
  assert.match(lint.stdout, /0 error\(s\)/);
  const s = fresh(FIXTURE);
  const prover = sh(process.execPath, [path.join(ENGINE, 'check.mjs'), path.join(s, 'scenes', 'index.html'), '--json'],
    { env: { ...process.env, AST_CHROME: chrome } });
  const env = assertEnvelope(prover.stdout, '5-order prover');
  assert.equal(env.findings.filter(f => f.severity === 'error').length, 0, JSON.stringify(env.findings));
  assert.equal(prover.status, 0, prover.stderr);
});
