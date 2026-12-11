// S5 plan/execute split: parity (AST_STEP_LOG ≡ dry-run steps), dry-run purity,
// gate pre-flight, and scene-build batch semantics (Q15 + D3/D4/D13/D14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertEnvelope, hasCode, ROOT_DIR } from './helpers.mjs';
import * as G from '../gates-lib.mjs';
const ensureLayout = d => { for (const sub of ['plan', 'plan/json', 'plan/style', 'plan/packets', 'finish', 'finish/json', 'bin', 'scenes']) fs.mkdirSync(path.join(d, sub), { recursive: true }); return d; };

const BIN = path.join(ROOT_DIR, Object.values(JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')).bin)[0]);
const ENGINE = path.join(ROOT_DIR, 'engine');
const FIXTURE = path.join(ROOT_DIR, 'examples', 'fixture');
const NET_FIXTURE = path.join(ROOT_DIR, 'examples', 'fixture-net');
const hasFF = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0;
const chrome = [process.env.AST_CHROME, '/usr/sbin/chromium', '/usr/bin/chromium'].find(p => p && fs.existsSync(p));
const can = hasFF && !!chrome;
const tmp = () => ensureLayout(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-plan-')));
const fresh = (src = FIXTURE) => { const d = tmp(); fs.cpSync(src, d, { recursive: true }); return d; };
const run = (args, env = {}) => spawnSync(process.execPath, [BIN, ...args],
  { encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
const plan = (d, mode, extra = []) => {
  const r = run(['plan', d, '--mode', mode, '--json', ...extra]);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout);
};
const fileHash = p => spawnSync('sha256sum', [p], { encoding: 'utf8' }).stdout.split(' ')[0];
const snapshot = d => {
  const files = [];
  const walk = x => { for (const e of fs.readdirSync(x, { withFileTypes: true })) {
    const p = path.join(x, e.name);
    if (e.isDirectory()) walk(p); else files.push([path.relative(d, p), fileHash(p), fs.statSync(p).mtimeMs]);
  } };
  walk(d);
  return files.sort((a, b) => a[0].localeCompare(b[0]));
};

test('parity: plan --mode draft --dry-run steps === AST_STEP_LOG of a real draft run', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh();
  const expected = plan(d, 'draft', ['--dry-run']);
  assert.equal(expected.v, 3);
  assert.ok(expected.steps.length >= 3);
  assert.ok(expected.steps.every(s => s.id && Array.isArray(s.argv)));
  assert.ok(expected.ir_hash);
  const log = path.join(tmp(), 'steps.jsonl');
  const real = run(['draft', d], { AST_STEP_LOG: log });
  assert.equal(real.status, 0, real.stderr + real.stdout);
  const logged = fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const norm = argv => argv.map(a => path.normalize(String(a)));
  const ids = xs => xs.map(s => s.id);
  assert.deepEqual(ids(logged), ids(expected.steps));
  assert.deepEqual(logged.map(l => norm(l.cmd)), expected.steps.map(s => norm(s.argv)));
  assert.ok(logged.every(l => typeof l.dur_ms === 'number' && typeof l.exit === 'number' && l.cwd));
});

test('dry-run purity: draft --dry-run and master --dry-run write nothing', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh(NET_FIXTURE);
  const before = snapshot(d);
  const r = run(['draft', d, '--dry-run', '--json']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const printed = JSON.parse(r.stdout);
  assert.equal(printed.mode, 'draft');
  assert.equal(fs.existsSync(path.join(d, '.astalene-lock')), false);
  assert.deepEqual(snapshot(d), before);
  // master dry-run never gates, even when the chain would block a real master
  const d2 = fresh();
  const p = plan(d2, 'master', ['--dry-run']);
  assert.ok(p.gates.would_block.length > 0);
  const r2 = run(['master', d2, '--dry-run']);
  assert.equal(r2.status, 0, r2.stderr + r2.stdout);
});

test('gate pre-flight: real master refuses before any render; dry-run reports would-block', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh();
  const p = plan(d, 'master');
  assert.ok(p.gates.would_block.length > 0, 'fixture has an unapproved upstream gate');
  const before = snapshot(d);
  const r = run(['master', d]);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /gates\.would-block/);
  assert.equal(fs.existsSync(path.join(d, 'finish', 'scenes')), false);
  assert.deepEqual(snapshot(d), before); // fail before spend: no writes at all
});

test('scene-build batch: 1 broken + 2 good scenes, per-scene findings, IR untouched', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh(NET_FIXTURE);
  const tl = JSON.parse(fs.readFileSync(path.join(d, 'plan/json/timeline.json'), 'utf8'));
  const good = fs.readFileSync(path.join(d, 'scenes', 'index.html'), 'utf8');
  const scenes = ['s1', 's2-broken', 's3'];
  for (const id of scenes) {
    const dir = path.join(d, 'scenes', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), id === 's2-broken' ? '<html><script>window.seek = t => { throw new Error("broken scene"); }; window.DURATION = 2;</script></html>' : good);
  }
  tl.scenes = scenes.map(id => ({ id, page: `scenes/${id}/index.html`, duration: 2 }));
  tl.backend = 'seek';
  fs.writeFileSync(path.join(d, 'plan/json/timeline.json'), JSON.stringify(tl, null, 2) + '\n');
  const irBefore = fileHash(path.join(d, 'plan/json/timeline.json'));
  const r = spawnSync(process.execPath, [path.join(ENGINE, 'scene-build.mjs'), d, 'draft', '--json'],
    { encoding: 'utf8', env: process.env, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 1); // exit 1 iff any error
  const env = assertEnvelope(r.stdout, 'scene-build batch');
  assert.equal(env.findings.filter(f => f.code === 'scene.ok').length, 2);
  assert.equal(env.findings.filter(f => f.severity === 'error').length, 1);
  assert.equal(hasCode(env, 'scene.render-failed', 'error'), true);
  assert.ok(fs.existsSync(path.join(d, 'scenes', 's1', 'render.mp4')));
  assert.ok(fs.existsSync(path.join(d, 'scenes', 's3', 'render.mp4')));
  assert.equal(fileHash(path.join(d, 'plan/json/timeline.json')), irBefore, 'renderer must not write the IR (D3)');
  const src = fs.readFileSync(path.join(ENGINE, 'scene-build.mjs'), 'utf8');
  assert.doesNotMatch(src, /timeline\.json/); // D3 proof by gate
  assert.doesNotMatch(src, /writeFileSync\(path\.join\(dir, 'timeline\.json'\)/);
});

test('scene-build idempotency: unchanged inputs skip re-render; --force rewrites', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh(NET_FIXTURE);
  const tl = JSON.parse(fs.readFileSync(path.join(d, 'plan/json/timeline.json'), 'utf8'));
  const dir = path.join(d, 'scenes', 's1');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(d, 'scenes', 'index.html'), path.join(dir, 'index.html'));
  tl.scenes = [{ id: 's1', page: 'scenes/s1/index.html', duration: 2 }];
  tl.backend = 'seek';
  fs.writeFileSync(path.join(d, 'plan/json/timeline.json'), JSON.stringify(tl, null, 2) + '\n');
  const sb = extra => spawnSync(process.execPath, [path.join(ENGINE, 'scene-build.mjs'), d, 'draft', '--json', ...extra],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(sb([]).status, 0);
  const dest = path.join(d, 'scenes', 's1', 'render.mp4');
  const mtime = fs.statSync(dest).mtimeMs;
  const second = sb([]);
  assert.equal(second.status, 0);
  assert.equal(hasCode(assertEnvelope(second.stdout, 'scene skip'), 'scene.skipped', 'info'), true);
  assert.equal(fs.statSync(dest).mtimeMs, mtime);
  const forced = sb(['--force']);
  assert.equal(forced.status, 0);
  assert.notEqual(fs.statSync(dest).mtimeMs, mtime);
});

test('parity: plan --mode master --dry-run steps === AST_STEP_LOG of a real master run', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh(path.join(ROOT_DIR, 'examples', 'fixture-hf'));
  // fixture-hf approves concept/board/look; brief needs a real pinned approve for
  // the gate pre-flight to clear (the draft fixture is intentionally gate-BLOCKED).
  fs.writeFileSync(path.join(d, 'plan/brief.md'), '# Brief: fixture-hf\n- **Duration**: 6 s · 1920x1080\n');
  G.appendEvent(d, {
    event: 'approve', stage: 'brief', at: '', by: 'unknown', origin: 'migrated',
    packet: null, packet_hash: null, pins: G.buildPins(d, 'brief'), note: 'parity fixture',
  });
  const expected = plan(d, 'master', ['--dry-run']);
  assert.deepEqual(expected.gates.would_block, []);
  const log = path.join(tmp(), 'master-steps.jsonl');
  const real = run(['master', d], { AST_STEP_LOG: log });
  assert.equal(real.status, 0, real.stderr + real.stdout);
  const logged = fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const norm = argv => argv.map(a => path.normalize(String(a)));
  assert.deepEqual(logged.map(l => l.id), expected.steps.map(s => s.id));
  assert.deepEqual(logged.map(l => norm(l.cmd)), expected.steps.map(s => norm(s.argv)));
  assert.ok(fs.existsSync(path.join(d, 'finish', 'video.mp4')));
});

/* ---- defect #4: --net must reach scene renders (per-scene argv, batch pass-through) ---- */
test('plan --net: seek scene steps carry --net, the batch passes it through, nothing silently unrecorded', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh(NET_FIXTURE); // multi-scene project is crafted like the batch test
  const tl = JSON.parse(fs.readFileSync(path.join(d, 'plan/json/timeline.json'), 'utf8'));
  const good = fs.readFileSync(path.join(d, 'scenes', 'index.html'), 'utf8');
  for (const id of ['s1', 's2']) {
    const dir = path.join(d, 'scenes', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), good);
  }
  tl.scenes = ['s1', 's2'].map(id => ({ id, page: `scenes/${id}/index.html`, duration: 2 }));
  tl.backend = 'seek';
  fs.writeFileSync(path.join(d, 'plan/json/timeline.json'), JSON.stringify(tl, null, 2) + '\n');
  const p = plan(d, 'master', ['--net', 'replay']);
  assert.equal(p.net, 'replay');
  const batch = p.steps.find(s => s.id === 'scene:batch:master');
  assert.ok(batch, 'multi-scene plan must have a batch step');
  assert.ok(batch.argv.includes('--net') && batch.argv.includes('replay'),
    `batch argv must carry --net so scene-build re-derives with net: ${batch.argv.join(' ')}`);
  const seekSteps = (p.scene_steps ?? []).filter(s => s.argv?.some(a => String(a).endsWith('seek-render.mjs')));
  assert.ok(seekSteps.length >= 1, 'crafted scenes must produce seek scene steps');
  assert.ok(seekSteps.every(s => s.argv.includes('--net') && s.argv.includes('replay')),
    'every seek scene step must carry --net');
  assert.deepEqual(p.net_skipped ?? [], [], 'seek scenes are nettable - nothing skipped');
});

test('plan --net: hyperframes scenes are honestly named in net_skipped, never silently unrecorded', async () => {
  const d = tmp();
  const { sceneSteps } = await import('../plan-build.mjs');
  const tl = { project: 'x', backend: 'hyperframes', format: { width: 320, height: 180, fps: 30, duration: 4 },
    scenes: [{ id: 'a', page: 'scenes/a/index.html' }, { id: 'b', page: 'scenes/b/index.html', backend: 'seek' }] };
  const steps = sceneSteps(d, 'master', tl, 'replay');
  const hf = steps.filter(s => s.backend === 'hyperframes');
  const seek = steps.filter(s => s.backend === 'seek');
  assert.equal(hf.length, 1);
  assert.equal(seek.length, 1);
  assert.equal(hf[0].argv.includes('--net'), false, 'hyperframes CLI has no net mode');
  assert.ok(seek[0].argv.includes('--net') && seek[0].argv.includes('replay'));
});
