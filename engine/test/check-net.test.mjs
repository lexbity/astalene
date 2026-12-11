// S5 net contract: fixture-net (fetch of ./data/tones.json?api_key=XYZ served
// over the harness's loopback http server) exercises record/replay/caps/staleness
// through check.mjs and seek-render.mjs, which share engine/net.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canonicalUrl, recordKey } from '../net.mjs';
import { sourceHash } from '../ff.mjs';
import { assertEnvelope, hasCode, ROOT_DIR } from './helpers.mjs';
const ensureLayout = d => { for (const sub of ['plan', 'plan/json', 'plan/style', 'plan/packets', 'finish', 'finish/json', 'bin', 'scenes']) fs.mkdirSync(path.join(d, sub), { recursive: true }); return d; };

const ENGINE = path.join(ROOT_DIR, 'engine');
const FIXTURE = path.join(ROOT_DIR, 'examples', 'fixture-net');
const hasFF = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0;
const chrome = [process.env.AST_CHROME, '/usr/sbin/chromium', '/usr/bin/chromium'].find(p => p && fs.existsSync(p));
const can = hasFF && !!chrome;
const tmp = () => ensureLayout(fs.mkdtempSync(path.join(os.tmpdir(), 'vc-net-')));
const fresh = () => { const d = tmp(); fs.cpSync(FIXTURE, d, { recursive: true }); return d; };
const page = d => path.join(d, 'scenes', 'index.html');
const netDir = d => path.join(d, 'bin/net', sourceHash(page(d)));
const check = (d, flags = [], env = {}) => spawnSync(process.execPath,
  [path.join(ENGINE, 'check.mjs'), page(d), '--json', ...flags], { encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
const render = (d, out, mode, env = {}) => spawnSync(process.execPath,
  [path.join(ENGINE, 'seek-render.mjs'), page(d), path.join(d, 'finish', out), '--fast',
    '--fps', '30', '--duration', '2', '--workers', '1', '--net', mode],
  { encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
const sha = p => spawnSync('sha256sum', [p], { encoding: 'utf8' }).stdout.split(' ')[0];

/* ---- canonicalization case table (record and replay MUST share this) ---- */
test('canonicalUrl: fragment/secret redaction and stable local-origin port', () => {
  assert.deepEqual(canonicalUrl('https://x.test/a.json?api_key=XYZ&b=2#frag'),
    { url: 'https://x.test/a.json?api_key=%5BREDACTED%5D&b=2', redacted: ['api_key'] });
  assert.deepEqual(canonicalUrl('http://127.0.0.1:41903/data/t.json?token=abc'),
    { url: 'http://127.0.0.1/data/t.json?token=%5BREDACTED%5D', redacted: ['token'] });
  assert.deepEqual(canonicalUrl('http://127.0.0.1:9999/data/t.json'), { url: 'http://127.0.0.1/data/t.json', redacted: [] });
  assert.equal(canonicalUrl('file:///tmp/x.json').url, 'file:///tmp/x.json'); // untouched
  assert.equal(recordKey('GET', 'http://127.0.0.1:1111/data/t.json?secret=s', Buffer.alloc(0)),
    recordKey('GET', 'http://127.0.0.1:2222/data/t.json?secret=other', Buffer.alloc(0)));
  assert.notEqual(recordKey('GET', 'http://x.test/a', Buffer.alloc(0)), recordKey('POST', 'http://x.test/a', Buffer.alloc(0)));
});

test('record: manifest count=1, no .incomplete, secret redacted, body preserved', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh();
  const r = check(d, ['--record']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assertEnvelope(r.stdout, 'record');
  const dir = netDir(d);
  assert.ok(fs.existsSync(path.join(dir, 'manifest.json')));
  assert.equal(fs.existsSync(path.join(dir, '.incomplete')), false);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.count, 1);
  assert.equal(manifest.redactions, 1);
  assert.equal(manifest.page_sha256, sourceHash(page(d)));
  const rec = JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find(f => f !== 'manifest.json')), 'utf8'));
  assert.match(rec.url, /api_key=%5BREDACTED%5D/);
  assert.doesNotMatch(rec.url, /XYZ/);
  assert.deepEqual(rec.redacted, ['api_key']);
  assert.equal(rec.method, 'GET');
  assert.equal(Buffer.from(rec.body_b64, 'base64').toString(), fs.readFileSync(path.join(d, 'scenes/data', 'tones.json'), 'utf8'));
});

test('replay offline: AST_NO_NET=1 passes and the replay render is byte-identical to --net off', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh();
  assert.equal(check(d, ['--record']).status, 0);
  const r = check(d, ['--replay'], { AST_NO_NET: '1' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const env = assertEnvelope(r.stdout, 'offline replay');
  assert.equal(hasCode(env, 'check.net-miss'), false);
  // 0 outbound sockets: AST_NO_NET=1 refuses any non-replay mode and all fetches
  // are fulfilled in-process by the recorded bytes
  fs.mkdirSync(path.join(d, 'finish'), { recursive: true });
  const off = render(d, 'off.mp4', 'off');
  assert.equal(off.status, 0, off.stderr);
  const replay = render(d, 'replay.mp4', 'replay', { AST_NO_NET: '1' });
  assert.equal(replay.status, 0, replay.stderr);
  assert.equal(sha(path.join(d, 'finish', 'replay.mp4')), sha(path.join(d, 'finish', 'off.mp4')));
});

test('net miss: two missing records => two check.net-miss entries with URL + run-relative first_seen_s', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh();
  // two distinct fetched URLs (a page-content change is recorded afresh first)
  const html = fs.readFileSync(page(d), 'utf8');
  fs.writeFileSync(page(d), html.replace("fetch('./data/tones.json?api_key=XYZ')",
    "fetch('./data/tones.json?api_key=XYZ'); fetch('./data/tones2.json?api_key=XYZ')"));
  assert.equal(check(d, ['--record']).status, 0);
  const dir = netDir(d);
  const keys = fs.readdirSync(dir).filter(f => f !== 'manifest.json');
  assert.equal(keys.length, 2);
  // simulate an upstream URL/path change: recorded responses are no longer available
  for (const k of keys) fs.unlinkSync(path.join(dir, k));
  const r = check(d, ['--replay'], { AST_NO_NET: '1' });
  assert.equal(r.status, 1);
  const env = assertEnvelope(r.stdout, 'misses');
  const misses = env.findings.filter(f => f.code === 'check.net-miss');
  assert.equal(misses.length, 2, JSON.stringify(misses.map(m => m.message)));
  // defect #9: run-relative seconds, not wallclock — deterministic evidence
  assert.ok(misses.every(m => m.evidence.url && typeof m.evidence.first_seen_s === 'number'
    && m.evidence.first_seen_s >= 0 && m.evidence.first_seen_s < 600),
    JSON.stringify(misses.map(m => m.evidence)));
  assert.doesNotMatch(misses.map(m => m.evidence.url).join(' '), /XYZ/); // redacted in findings too
});

test('net --no-strict: oversized body downgrades to warn and the record still finalizes (defect #9)', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const big = 'x'.repeat(5 * 1024 * 1024 + 1024); // just over the 5 MiB body cap
  const d = fresh();
  fs.writeFileSync(path.join(d, 'scenes/data', 'tones.json'), big);
  const strict = check(d, ['--record']);
  assert.equal(strict.status, 1);
  const envStrict = assertEnvelope(strict.stdout, 'too large strict');
  assert.equal(hasCode(envStrict, 'check.net-too-large', 'error'), true);
  assert.equal(fs.existsSync(path.join(netDir(d), 'manifest.json')), false, 'strict record is NOT finalized');
  const d2 = fresh();
  fs.writeFileSync(path.join(d2, 'scenes/data', 'tones.json'), big);
  const lenient = check(d2, ['--record', '--no-strict']);
  const envLenient = assertEnvelope(lenient.stdout, 'too large lenient');
  assert.equal(hasCode(envLenient, 'check.net-too-large', 'warn'), true);
  assert.equal(hasCode(envLenient, 'check.net-too-large', 'error'), false);
  assert.ok(fs.existsSync(path.join(netDir(d2), 'manifest.json')), 'lenient record still finalizes');
  assert.equal(fs.existsSync(path.join(netDir(d2), '.incomplete')), false);
});

test('page bump: check.net-stale refuses replay of a record for older page content', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh();
  assert.equal(check(d, ['--record']).status, 0);
  fs.appendFileSync(page(d), '\n<!-- bumped -->\n');
  const r = check(d, ['--replay'], { AST_NO_NET: '1' });
  assert.equal(r.status, 1);
  assert.equal(hasCode(assertEnvelope(r.stdout, 'stale'), 'check.net-stale', 'error'), true);
});

test('incomplete record: replay refuses check.net-incomplete', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh();
  assert.equal(check(d, ['--record']).status, 0);
  const dir = netDir(d);
  fs.writeFileSync(path.join(dir, '.incomplete'), '');
  fs.unlinkSync(path.join(dir, 'manifest.json'));
  const r = check(d, ['--replay'], { AST_NO_NET: '1' });
  assert.equal(r.status, 1);
  assert.equal(hasCode(assertEnvelope(r.stdout, 'incomplete'), 'check.net-incomplete', 'error'), true);
});

test('AST_NO_NET=1 refuses any non-replay net mode', () => {
  const d = tmp();
  fs.mkdirSync(d, { recursive: true });
  fs.copyFileSync(path.join(FIXTURE, 'scenes', 'index.html'), page(d));
  const r = spawnSync(process.execPath, [path.join(ENGINE, 'check.mjs'), page(d), '--json', '--record'],
    { encoding: 'utf8', env: { ...process.env, AST_NO_NET: '1' } });
  assert.equal(r.status, 1);
  assert.equal(hasCode(assertEnvelope(r.stdout, 'no-network'), 'check.net-no-network', 'error'), true);
});

test('NFR-5: --net replay overhead <= 25% vs --net off (3 runs each; local target 15%)', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  if (process.env.CI_SLOW === '1') return t.skip('CI_SLOW=1: overhead assertion waived');
  const d = fresh();
  assert.equal(check(d, ['--record']).status, 0);
  fs.mkdirSync(path.join(d, 'finish'), { recursive: true });
  const time = (mode, i, env) => {
    const t0 = Date.now();
    const r = render(d, `${mode}-${i}.mp4`, mode, env);
    assert.equal(r.status, 0, r.stderr);
    return Date.now() - t0;
  };
  const off = [1, 2, 3].map(i => time('off', i));
  const replay = [1, 2, 3].map(i => time('replay', i, { AST_NO_NET: '1' }));
  const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
  const overhead = mean(replay) / Math.max(1, mean(off)) - 1;
  assert.ok(overhead <= 0.25, `replay overhead ${(overhead * 100).toFixed(1)}% (off ${mean(off).toFixed(0)}ms, replay ${mean(replay).toFixed(0)}ms)`);
});

/* ---- defect #7: a fatal pageerror must still finalize the net context ---- */
test('pageerror during record: exits 1 but finalizes the record (no .incomplete wedge)', t => {
  if (!can) return t.skip('ffmpeg and chromium needed');
  const d = fresh();
  fs.appendFileSync(page(d), '<script>throw new Error("boom")</script>\n');
  const r = render(d, 'out.mp4', 'record');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pageerror|boom/);
  const dir = netDir(d);
  assert.ok(fs.existsSync(path.join(dir, 'manifest.json')), 'record must finalize despite the page error');
  assert.equal(fs.existsSync(path.join(dir, '.incomplete')), false,
    'a bare exit() used to leave the sentinel - every future replay would refuse');
});
