#!/usr/bin/env node
// Render review stills from a seek(t) page. Times or ranges; ranges give six evenly spaced frames.
//   node engine/stills.mjs <page.html> <outdir> 1.2 3.5-6 [more times/ranges...]
//   (no times -> 6 evenly spaced across the whole duration)
// Writes s0001.png... (sequence order, contact-sheet friendly) + stills.json manifest.
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const pos = argv.filter(a => !a.startsWith('--'));
const pageHtml = path.resolve(pos[0] ?? 'index.html');
const outDir = path.resolve(pos[1] ?? 'stills');
if (!fs.existsSync(pageHtml)) { console.error(`stills: no such page: ${pageHtml}`); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });

function chromePath() {
  if (process.env.AST_CHROME) return process.env.AST_CHROME;
  for (const p of ['/usr/sbin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome']) if (fs.existsSync(p)) return p;
  return '/usr/sbin/chromium';
}

const root = path.dirname(pageHtml), pageFile = path.basename(pageHtml);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(root)) return res.writeHead(403).end();
  fs.readFile(f, (err, data) => (err ? res.writeHead(404).end() : res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' }).end(data)));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));

const browser = await chromium.launch({ executablePath: chromePath(), headless: true });
const p = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
p.on('pageerror', e => { console.error('pageerror:', e.message); process.exit(1); });
await p.goto(`http://127.0.0.1:${server.address().port}/${pageFile}`, { waitUntil: 'load', timeout: 60000 });
await p.evaluate(() => document.fonts.ready);
await p.waitForFunction('window.READY === undefined || window.READY === true', null, { timeout: 30000 }).catch(() => {});
const geo = await p.evaluate(() => {
  const s = document.getElementById('stage');
  return { w: s?.offsetWidth || window.VC?.w || 1920, h: s?.offsetHeight || window.VC?.h || 1080, dur: window.DURATION ?? window.VC?.dur ?? null, fps: window.FPS ?? 30 };
});
await p.setViewportSize({ width: geo.w, height: geo.h });
if (!geo.dur) { console.error('stills: no duration (window.DURATION)'); process.exit(1); }

const spec = pos.slice(2);
const times = spec.length ? spec.flatMap(s => {
  const [a, b] = s.split('-').map(Number);
  return b === undefined ? [a] : Array.from({ length: 6 }, (_, i) => +(a + (b - a) * i / 5).toFixed(2));
}) : Array.from({ length: 6 }, (_, i) => +(geo.dur * i / 5).toFixed(2));

const manifest = [];
let i = 0;
for (const t of times) {
  await p.evaluate(({ t, dur }) => window.seek(Math.min(t, dur - 1e-4)), { t, dur: geo.dur });
  await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const name = `s${String(++i).padStart(4, '0')}.png`;
  await p.screenshot({ path: path.join(outDir, name), type: 'png' });
  manifest.push({ file: name, t });
  console.log(`stills: ${name} @ ${t}s`);
}
fs.writeFileSync(path.join(outDir, 'stills.json'), JSON.stringify({ page: pageFile, duration: geo.dur, fps: geo.fps, size: [geo.w, geo.h], stills: manifest }, null, 2));
await browser.close(); server.close();
