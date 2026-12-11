#!/usr/bin/env node
// Canonical seek(t) renderer: deterministic HTML page -> headless Chromium screenshots -> piped to ffmpeg.
//
// Page contract:
//   window.seek(tSeconds)  pure function of time: jumps the whole page to exactly t. No Math.random,
//                          no Date.now, no network, no state that survives a seek.
//   window.DURATION        total duration in seconds
//   window.FPS             optional preferred fps (else --fps, else 30)
//   #stage                 element whose size is the output size (else --width/--height, else 1920x1080)
//   window.READY=true      optional gate; harness also waits for document.fonts.ready
//
// Usage: node engine/seek-render.mjs <page.html> <out.mp4|out.mov> [flags]
//   --fps 30 | 30000/1001   frames per second (rational ok)
//   --duration 8            override window.DURATION
//   --width 1920 --height 1080
//   --workers 4             parallel browser pages (frames pipe back in order)
//   --subframes 4           motion blur: K subframes per frame across a 180 deg shutter, blended by ffmpeg tmix
//   --fast                  JPEG q92 capture (~2-3x faster; drafts only - colors are untagged)
//   --png                   force PNG capture (default; exact sRGB -> BT.709 tagged master)
//   --alpha                 ProRes 4444 .mov with alpha (implies --png, omits background)
//   --crf 18                x264 quality
//   --range 2-5             render seconds subset
//   --audio track.wav       mux audio after encode (single-pass loudnorm to -14 LUFS; masters use mix-audio.py)
//   --net record|replay|off network record/replay (default off; engine/net.mjs shared with check.mjs)
// Exit 1 on page errors, ffmpeg failure or net errors. Output appears atomically (out.part -> rename).
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { sourceHash } from './ff.mjs';
import { installNet, netContext, netFindings } from './net.mjs';

// ---------- args ----------
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const has = n => argv.includes('--' + n);
const pageHtml = path.resolve(argv.find(a => !a.startsWith('--')) ?? 'index.html');
const out = path.resolve(argv.filter(a => !a.startsWith('--'))[1] ?? 'finish/video.mp4');
if (!fs.existsSync(pageHtml)) { console.error(`seek-render: no such page: ${pageHtml}`); process.exit(1); }
const alpha = has('alpha');
const fast = has('fast') && !alpha;
const png = alpha || has('png') || !fast;
const K = Math.max(1, +flag('subframes', 1));
const crf = flag('crf', '18');

// ---------- browser ----------
function chromePath() {
  if (process.env.AST_CHROME) return process.env.AST_CHROME;
  for (const p of ['/usr/sbin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome']) if (fs.existsSync(p)) return p;
  const cache = path.join(process.env.HOME ?? '', '.cache/ms-playwright');
  if (fs.existsSync(cache)) for (const d of fs.readdirSync(cache).reverse())
    if (d.startsWith('chromium-')) { const x = path.join(cache, d, 'chrome-linux', 'chrome'); if (fs.existsSync(x)) return x; }
  return null;
}
const exe = chromePath();
if (!exe) { console.error('seek-render: no Chromium found (set AST_CHROME)'); process.exit(1); }

// ---------- serve the project dir over HTTP (fonts, modules, fetch all work) ----------
const root = path.dirname(pageHtml);
const netMode = flag('net', 'off');
const pageSha = netMode === 'off' ? null : sourceHash(pageHtml);
const ctx = netContext(netMode, root, pageSha, { strict: true });
if (ctx?.error) { console.error(`seek-render: ${ctx.error.code}: ${ctx.error.message.replace(/^[^:]+: /, '')}`); process.exit(1); }
const pageFile = path.basename(pageHtml);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const server = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(root)) return res.writeHead(403).end();
  fs.readFile(f, (err, data) => (err ? res.writeHead(404).end() : res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' }).end(data)));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/${pageFile}`;

let browser;
try {
  browser = await chromium.launch({ executablePath: exe, headless: true });
} catch (e) {
  // exit 3 = documented INFRASTRUCTURE exit (scene-build counts it toward the
  // batch infra-abort): the renderer could not run, so this is never craft.
  console.error(`seek-render: infra: browser launch failed: ${e.message.split('\n')[0]}`);
  process.exit(3);
}
// Fatal page errors must still finalize the net context (record manifest /
// replay miss list) before exiting — a bare process.exit() leaves an
// .incomplete sentinel that wedges every future replay (defect #7).
// ORDER MATTERS: netFindings runs BEFORE browser.close(), because closing the
// browser rejects the in-flight goto; if that rejection escapes as an unhandled
// top-level throw, node exits before the record is finalized.
let fatalRunning = false;
async function fatalShutdown(code, why) {
  if (fatalRunning) return;
  fatalRunning = true;
  console.error(`seek-render: ${why}`);
  process.exitCode = code;
  const nf = await netFindings(ctx);
  for (const f of nf) {
    if (f.severity === 'error') console.error(`seek-render: FAIL ${f.message} [${f.code}] → ${f.fix}`);
    else if (f.severity !== 'info') console.error(`seek-render: warn ${f.message} [${f.code}] → ${f.fix}`);
  }
  const exit = nf.some(f => f.severity === 'error') ? 1 : code;
  try { await browser?.close(); } catch { /* already gone */ }
  try { server.close(); } catch { /* already closed */ }
  process.exit(exit);
}
async function openPage() {
  const p = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  p.on('pageerror', e => fatalShutdown(1, `pageerror: ${e.message.split('\n')[0]}`));
  p.on('console', m => m.type() === 'error' && !m.text().includes('Failed to load resource') && console.error('console:', m.text()));
  await installNet(p, ctx); // BEFORE page.goto: route interception must precede navigation
  try {
    await p.goto(url, { waitUntil: 'load', timeout: 60000 });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForFunction('window.READY === undefined || window.READY === true', null, { timeout: 30000 }).catch(() => {});
  } catch (e) {
    if (!fatalRunning) throw e; // a real navigation failure, not our own shutdown
    return null;                // fatalShutdown owns the exit from here
  }
  return p;
}

// ---------- geometry + timeline ----------
const probe = await openPage();
if (!probe) await new Promise(() => {}); // fatalShutdown in flight; it owns process.exit
const geo = await probe.evaluate(() => {
  const s = document.getElementById('stage');
  const r = s ? { w: s.offsetWidth, h: s.offsetHeight } : null;
  return { w: r?.w || window.VC?.w || 1920, h: r?.h || window.VC?.h || 1080, dur: window.DURATION ?? window.VC?.dur ?? null, fps: window.FPS ?? window.VC?.fps ?? null };
});
const fps = (() => { const f = flag('fps', null) ?? geo.fps ?? 30; if (typeof f === 'string' && f.includes('/')) { const [a, b] = f.split('/').map(Number); return { num: a, den: b, v: a / b }; } const n = +f; return { num: n, den: 1, v: n }; })();
const dur = +(flag('duration', null) ?? geo.dur);
if (!dur) { console.error('seek-render: no duration (--duration or window.DURATION)'); process.exit(1); }
await probe.setViewportSize({ width: geo.w, height: geo.h });
await probe.evaluate(t => window.seek?.(t), 0); // settle layout at the real viewport

const rangeA = +(flag('range', '0').split('-')[0] ?? 0);
const rangeB = +(flag('range', `${dur}`).split('-')[1] ?? dur);
const f0 = Math.max(0, Math.round(rangeA * fps.v));
const f1 = Math.min(Math.round(dur * fps.v), Math.round(rangeB * fps.v));
const N = f1 - f0;
const shutter = 0.5; // 180 degrees

console.log(`seek-render: ${geo.w}x${geo.h} @ ${fps.num}/${fps.den} fps, ${N} frames (${((f1 - f0) / fps.v).toFixed(1)}s), ${K} subframe${K > 1 ? 's' : ''}/frame, ${png ? 'png' : 'jpeg'}, ${alpha ? 'prores4444-alpha' : 'h264'}`);

// ---------- encoder ----------
const capRate = `${fps.num * K}/${fps.den * K}`;
const tmix = K > 1 ? `format=gbrap,tmix=frames=${K}:weights='${'1 '.repeat(K).trim()}',select='eq(mod(n\\,${K})\\,${K - 1})',setpts=N/(${fps.num}/${fps.den})/TB,` : '';
const colorChain = alpha
  ? ''
  : `${tmix}scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=iec61966-2-1:colorspace=bt709:range=tv`;
const venc = alpha
  ? ['-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0']
  : ['-c:v', 'libx264', '-preset', 'slow', '-crf', crf, '-tune', 'animation',
     '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', '-color_range', 'tv',
     '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
fs.mkdirSync(path.dirname(out), { recursive: true });
const tmp = out + '.part';
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', capRate, '-c:v', png ? 'png' : 'mjpeg', '-i', '-',
  '-vf', colorChain || undefined, '-r', `${fps.num}/${fps.den}`, ...venc, '-f', alpha ? 'mov' : 'mp4', tmp].filter(a => a !== undefined), { stdio: ['pipe', 'inherit', 'inherit'] });
let ffCode = null;
const ffClosed = new Promise(r => ff.on('close', c => { ffCode = c; r(); }));
ff.stdin.on('error', () => {});

// ---------- parallel workers, in-order pipe (code-video pattern) ----------
const grab = async (page, t) => page.evaluate(async t => { window.seek(t); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return null; }, t)
  .then(() => page.screenshot({ type: png ? 'png' : 'jpeg', quality: png ? undefined : 92, omitBackground: alpha }));
const pages = [probe, ...(await Promise.all(Array.from({ length: Math.max(1, +flag('workers', 4)) - 1 }, openPage)))];
const buf = new Map();
let next = f0, written = f0;
const t0 = Date.now();
let drainP = null;
const feed = async b => {
  if (ff.stdin.write(b)) return;
  drainP ??= new Promise(r => ff.stdin.once('drain', () => { drainP = null; r(); }));
  await Promise.race([drainP, ffClosed]);
};

await Promise.all(pages.map(async p => {
  while (next < f1 && ffCode === null) {
    const f = next++;
    const shots = [];
    for (let k = 0; k < K; k++) {
      const off = K > 1 ? ((k / (K - 1)) - 0.5) * shutter / fps.v : 0;
      shots.push(await grab(p, Math.max(0, f / fps.v + off)));
    }
    buf.set(f, shots);
    while (buf.has(written)) {
      for (const b of buf.get(written)) await feed(b);
      buf.delete(written);
      if (((written++ - f0) % 60) === 0) {
        const el = (Date.now() - t0) / 1000, done = written - f0;
        console.log(`frame ${done}/${N}  ${el.toFixed(0)}s, ~${(el / done * (N - done)).toFixed(0)}s left`);
      }
    }
  }
}));
ff.stdin.end();
await ffClosed;
await browser.close();
server.close();
if (ffCode !== 0) { console.error(`seek-render: ffmpeg exit ${ffCode}, ${tmp} is incomplete`); process.exit(1); }
fs.renameSync(tmp, out);

// ---------- audio ----------
const audioPath = path.resolve(flag('audio', path.join(root, 'audio.wav')));
if (fs.existsSync(audioPath)) {
  const silent = out + '.silent';
  fs.renameSync(out, silent);
  await new Promise((ok, fail) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-i', audioPath, '-map', '0:v', '-map', '1:a',
    '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest', '-movflags', '+faststart', out],
    { stdio: 'inherit' }).on('close', c => (c ? fail(new Error('audio mux failed')) : ok())));
  fs.unlinkSync(silent);
  console.log('seek-render: audio muxed with single-pass loudnorm (masters: engine/mix-audio.py two-pass)');
}
console.log(`seek-render: wrote ${out} (${(fs.statSync(out).size / 1e6).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);

// ---------- net findings (record finish / replay miss list) ----------
const nf = await netFindings(ctx);
for (const f of nf) {
  if (f.severity === 'error') console.error(`seek-render: FAIL ${f.message} [${f.code}] → ${f.fix}`);
  else if (f.severity === 'warn') console.error(`seek-render: warn ${f.message} [${f.code}] → ${f.fix}`);
}
if (nf.some(f => f.severity === 'error')) process.exitCode = 1;
