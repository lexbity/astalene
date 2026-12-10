// S4 critic protocol: fixture-critic (3 scenes + named hold) with deterministic
// raw-frame masters generated in setup: clean, frozen, pop, black, LOOP variants.
// Collectors, purity, seam and NFR-3 are all asserted against the real CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertEnvelope, hasCode, ROOT_DIR } from './helpers.mjs';
import { sha256File } from '../gates-lib.mjs';

const BIN = path.join(ROOT_DIR, 'bin', 'astalene.mjs');
const FIXTURE = path.join(ROOT_DIR, 'examples', 'fixture-critic');
const W = 160, H = 90, FPS = 30, DUR = 8, N = DUR * FPS;
const hasFF = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0;
const chrome = [process.env.AST_CHROME, '/usr/sbin/chromium', '/usr/bin/chromium'].find(p => p && fs.existsSync(p));
const can = hasFF;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vc-critic-'));

// deterministic raw-RGB frames -> h264 master (no chromium, exact pixel control)
function renderMaster(dir, variant) {
  const file = path.join(dir, `${variant}.mp4`);
  const frames = [];
  for (let f = 0; f < N; f++) {
    const t = f / FPS;
    const buf = Buffer.alloc(W * H * 3);
    const moving = variant === 'static' ? false
      : t < 6 && !(variant === 'frozen' && t >= 2 && t < 5.5);
    const flash = variant === 'pop' && f === Math.round(2 * FPS);
    const blackBoundary = variant === 'black' && (Math.abs(t - 2) < 1 / FPS || Math.abs(t - (2 - 1 / FPS)) < 1 / FPS);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 120;
      if (moving) v = 120 + Math.round(18 * Math.sin((x + W * 0.13 * t) / 9) * Math.cos((y - H * 0.07 * t) / 11));
      if (flash) v = 255;
      if (blackBoundary) v = 0;
      const i = (y * W + x) * 3; buf[i] = v; buf[i + 1] = v; buf[i + 2] = v;
    }
    frames.push(buf);
  }
  return new Promise(resolve => {
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
      '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'ultrafast',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file], { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    ff.stderr.on('data', d => { err += d; });
    ff.on('close', c => { assert.equal(c, 0, err); resolve(file); });
    ff.stdin.end(Buffer.concat(frames));
  });
}
const CACHE = can ? tmp() : null;
const MASTERS = {};
if (can) for (const v of ['clean', 'frozen', 'pop', 'black', 'static']) MASTERS[v] = await renderMaster(CACHE, v);
const LOOP_PAGE = (broken) => `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0}#stage{position:relative;width:160px;height:90px;background:#787878}
  #card{position:absolute;left:20px;top:20px;color:#fff}
</style></head><body><div id="stage"><div id="card">loop</div></div>
<script>
'use strict';
window.DURATION = 8; window.FPS = 30; window.LOOP = true;
const card = document.getElementById('card');
window.seek = t => { card.style.transform = 'translateX(' + (${broken ? 't > 7.9 ? 30 : 0' : '0'}) + 'px)'; };
window.seek(0); window.READY = true;
</script></body></html>\n`;

function makeProject(variant) {
  const d = tmp();
  fs.cpSync(FIXTURE, d, { recursive: true });
  fs.mkdirSync(path.join(d, 'out'), { recursive: true });
  fs.copyFileSync(MASTERS[variant], path.join(d, 'out', 'draft.mp4'));
  return d;
}
const critic = (d, stage = 'look', ...extra) => spawnSync(process.execPath,
  [BIN, 'critic', d, stage, '--json', ...extra], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const evidenceFile = (d, stage = 'look') => path.join(d, 'out', `critic-evidence.${stage}.json`);

test('clean fixture: zero errors, frozen-run ≤1.0, matrix covered, hold exempted, no timestamps', t => {
  if (!can) return t.skip('ffmpeg not available');
  const d = makeProject('clean');
  const r = critic(d);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'critic --json');
  assert.equal(env.tool, 'critic');
  assert.equal(env.findings.filter(f => f.severity === 'error').length, 0);
  const file = fs.readFileSync(evidenceFile(d), 'utf8');
  assert.equal(file, JSON.stringify(assertEnvelope(file, 'evidence file'), null, 2) + '\n');
  assert.equal(env.at, undefined, 'evidence must be pure: no envelope timestamp');
  assert.ok(env.collectors['frozen-run'].value <= 1.0);
  assert.deepEqual(env.collectors.boundary.frames, [1.9667, 2, 5.9667, 6]);
  assert.equal(env.collectors.boundary.checked.length, 4);
  assert.equal(env.collectors.boundary.black.length, 0);
  assert.equal(env.collectors.pops.spikes.length, 0);
  assert.match(env.inputs.master_sha256, /^[0-9a-f]{64}$/);
  assert.match(env.inputs.board_sha256, /^[0-9a-f]{64}$/);
  assert.equal(env.inputs.pages.length, 1);
  assert.equal(env.inputs.master_path, 'out/draft.mp4');
  // final 2 s static hold is exempted by board intent (8 samples at 4 fps)
  assert.equal(env.collectors['frozen-run'].exempted_t.length, 8);
  assert.equal(hasCode(env, 'critic.frozen-run'), false);
});

test('frozen variant: critic.frozen-run fires with run_s in [2.75, 3.25]', t => {
  if (!can) return t.skip('ffmpeg not available');
  const d = makeProject('frozen');
  const r = critic(d);
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'frozen variant');
  const f = env.findings.find(x => x.code === 'critic.frozen-run');
  assert.ok(f, 'a 3 s static middle must fire critic.frozen-run');
  assert.equal(f.severity, 'error');
  assert.ok(f.evidence.run_s >= 2.75 && f.evidence.run_s <= 3.25, `run_s=${f.evidence.run_s}`);
  assert.ok(f.fix.trim().length > 0);
  assert.equal(env.collectors['frozen-run'].value, f.evidence.run_s);
});

test('pop variant: critic.pop at the injected cut with ratio > 6', t => {
  if (!can) return t.skip('ffmpeg not available');
  const d = makeProject('pop');
  const r = critic(d);
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'pop variant');
  const f = env.findings.find(x => x.code === 'critic.pop');
  assert.ok(f);
  assert.ok(f.evidence.ratio > 6, `ratio=${f.evidence.ratio}`);
  assert.ok(Math.abs(f.evidence.cut_t - 2) < 0.1, `pop at ${f.evidence.cut_t}`);
  assert.match(f.fix, /immediateRender/);
  assert.equal(env.collectors.pops.spikes.length, 1);
});

test('black boundary: critic.boundary-black fires for matrix frames', t => {
  if (!can) return t.skip('ffmpeg not available');
  const d = makeProject('black');
  const r = critic(d);
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'black boundary');
  assert.ok(env.findings.filter(f => f.code === 'critic.boundary-black').length >= 1);
  assert.ok(env.collectors.boundary.black.length >= 1);
  assert.ok(env.collectors.boundary.black.every(b => b.yavg <= 20));
});

test('cue-offsets: a verify block bound to a DIFFERENT master is stale - warn, never carry (§6.2)', t => {
  if (!can) return t.skip('ffmpeg not available');
  const d = makeProject('clean');
  fs.writeFileSync(path.join(d, 'cues.json'), JSON.stringify({
    version: '1.0', generated_from: 'board.xlsx#sound', grid: { kind: 'beat', bpm: 120, fps: 30, tolerance_frames: 2 },
    cues: [{ id: 'c1', t: 1, kind: 'sfx', anchor: { type: 'beat' } }],
    enrichment: { verify: { master_sha256: 'x'.repeat(64), results: [
      { id: 'c1', ok: false, found_t: 1.5, off_frames: 15, verify: 'acoustic' },
    ] } },
  }, null, 2) + '\n');
  const r = critic(d);
  const env = assertEnvelope(r.stdout, 'stale verify');
  assert.equal(hasCode(env, 'cues.miss', 'error'), false, 'stale verify must NOT feed its misses into evidence');
  assert.equal(hasCode(env, 'cues.verify-stale', 'warn'), true);
  assert.equal(env.collectors['cue-offsets'].stale, true);
  assert.equal(env.collectors['cue-offsets'].carried, 0);
});

test('cue-offsets: a verify block bound to THIS master carries its misses', t => {
  if (!can) return t.skip('ffmpeg not available');
  const d = makeProject('clean');
  const masterSha = sha256File(path.join(d, 'out', 'draft.mp4'));
  fs.writeFileSync(path.join(d, 'cues.json'), JSON.stringify({
    version: '1.0', generated_from: 'board.xlsx#sound', grid: { kind: 'beat', bpm: 120, fps: 30, tolerance_frames: 2 },
    cues: [{ id: 'c1', t: 1, kind: 'sfx', anchor: { type: 'beat' } }],
    enrichment: { verify: { master_sha256: masterSha, results: [
      { id: 'c1', ok: false, found_t: 1.5, off_frames: 15, verify: 'acoustic' },
    ] } },
  }, null, 2) + '\n');
  const r = critic(d);
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'matched verify');
  assert.equal(hasCode(env, 'cues.miss', 'error'), true);
  assert.match(env.findings.find(f => f.code === 'cues.miss').fix, /shift c1 delta_frames by \+15f/);
  assert.equal(env.collectors['cue-offsets'].carried, 1);
  assert.equal(env.collectors['cue-offsets'].stale, undefined);
});

test('S4 defect fix: an ALL-STATIC film trips frozen-run (degenerate moving-median fallback)', t => {
  if (!can) return t.skip('ffmpeg not available');
  const d = makeProject('static');
  const r = critic(d);
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'all-static');
  const f = env.findings.find(x => x.code === 'critic.frozen-run');
  assert.ok(f, 'an all-static render must fire critic.frozen-run - zero-moving median must not hide it');
  const collector = env.collectors['frozen-run'];
  assert.ok(collector.value >= 5.5 && collector.value <= 6.5,
    `frozen run should cover the ~6s non-exempt span, got ${collector.value}s`);
  assert.equal(collector.degenerate_baseline, true);
});

test('purity: running critic twice (and --force) yields byte-identical evidence', t => {
  if (!can) return t.skip('ffmpeg not available');
  const d = makeProject('clean');
  assert.equal(critic(d).status, 0);
  const first = fs.readFileSync(evidenceFile(d), 'utf8');
  assert.equal(critic(d).status, 0);
  assert.equal(fs.readFileSync(evidenceFile(d), 'utf8'), first);
  assert.equal(critic(d, 'look', '--force').status, 0);
  assert.equal(fs.readFileSync(evidenceFile(d), 'utf8'), first);
  assert.equal(fs.existsSync(path.join(d, '.astalene-lock')), false);
});

test('LOOP seam: clean loop silent, off-by-one end state fires critic.seam', t => {
  if (!can || !chrome) return t.skip('ffmpeg and chromium needed');
  const d1 = makeProject('clean');
  fs.writeFileSync(path.join(d1, 'index.html'), LOOP_PAGE(false));
  const r1 = critic(d1, 'look', '--force');
  assert.equal(r1.status, 0, r1.stderr + r1.stdout);
  const e1 = assertEnvelope(r1.stdout, 'loop clean');
  assert.equal(hasCode(e1, 'critic.seam'), false);
  assert.equal(e1.collectors.seam.ok, true);

  const d2 = makeProject('clean');
  fs.writeFileSync(path.join(d2, 'index.html'), LOOP_PAGE(true));
  const r2 = critic(d2, 'look', '--force');
  assert.equal(r2.status, 1);
  const e2 = assertEnvelope(r2.stdout, 'loop broken');
  assert.equal(hasCode(e2, 'critic.seam', 'error'), true);
  assert.ok(e2.collectors.seam.position_delta_px >= 0.5);
});

test('NFR-3: critic evidence stays well inside the 180 s CI ceiling', t => {
  if (!can) return t.skip('ffmpeg not available');
  if (process.env.CI_SLOW === '1') return t.skip('CI_SLOW=1: wall-time assertion waived');
  const d = makeProject('clean');
  const t0 = Date.now();
  assert.equal(critic(d).status, 0);
  const ms = Date.now() - t0;
  assert.ok(ms < 180000, `critic took ${ms} ms`);
});
