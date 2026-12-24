#!/usr/bin/env node
// Determinism prover for a seek(t) page (adapted from framewright check.mjs, MIT).
//   node engine/check.mjs <page.html> [seed] [--json] [--record|--replay] [--strict]
// --json emits a findings envelope (check.* codes); exit 1 iff any error.
// S5: --record/--replay wire the shared net.mjs implementation into every page
// load, turning a network FAIL into a recordable/replayable project asset.
// FAIL (exit 1) if:
//   - a frame's pixels depend on render order (probe frames rendered forward / backward /
//     shuffled / right after their predecessor / as the first frame of a fresh page must match)
//   - the source calls Math.random, Date, performance.now or crypto.getRandomValues
//     (excluding files under any /engine/ dir - the harness itself may use them)
//   - the page requests anything but itself (or an intercepted net request), or logs an error
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { emit, exitCode, finding } from './findings.mjs';
import { sourceHash } from './ff.mjs';
import { installNet, netContext, netFindings } from './net.mjs';
import { chromePath } from './chrome.mjs';

const CODE = { source: 'check.source-nondeterministic', requests: 'check.request', frames: 'check.frames', order: 'check.order' };
const FIX = {
  source: 'remove the wall-clock/random call; seek(t) must be a pure function of t',
  requests: 'serve the asset from the project dir only; a film loads nothing else',
  frames: 'check the page for a seek(t) exception or missing window.DURATION',
  order: 'make seek(t) idempotent: no state that survives a seek',
};
const codeFor = (area, t) => {
  if (area === 'frames' && /^page error:/.test(t)) return 'check.pageerror';
  if (area === 'frames' && /^console:/.test(t)) return 'check.console';
  if (area === 'frames' && /no window\.DURATION/.test(t)) return 'check.duration';
  return CODE[area] ?? 'check.frames';
};
const fixFor = code => ({
  'check.pageerror': 'fix the page error; the harness cannot render a throwing page',
  'check.console': 'remove the console error source in the page',
  'check.duration': 'set window.DURATION on the page (or pass --duration)',
})[code] ?? FIX[code === 'check.source-nondeterministic' ? 'source' : code === 'check.request' ? 'requests' : code === 'check.order' ? 'order' : 'frames'];

async function main() {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  const netMode = argv.includes('--record') ? 'record' : argv.includes('--replay') ? 'replay' : 'off';
  const strict = netMode === 'record' ? !argv.includes('--no-strict') : false;
  const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] === '--seed'));
  const pageHtml = path.resolve(pos[0] ?? 'index.html');
  const seed = +(pos[1] ?? 7);
  const say = s => { if (!json) console.log(s); };
  if (!fs.existsSync(pageHtml)) { console.error(`check: no such page: ${pageHtml}`); return 1; }
  const root = path.dirname(pageHtml);

  /* ---- net context (shared implementation, same page hash as seek-render) ---- */
  const pageSha = netMode === 'off' ? null : sourceHash(pageHtml);
  const ctx = netContext(netMode, root, pageSha, { strict });
  const emitAndExit = findings => {
    if (json) emit('check', path.basename(root), findings, { json: true });
    else {
      say(`check ${path.relative(process.cwd(), pageHtml)} (seed ${seed})`);
      for (const f of findings) if (f.severity !== 'error') say(`  ${f.severity.padEnd(5)} ${f.message}${f.severity === 'warn' ? ` [${f.code}]` : ''}`);
      for (const f of findings) if (f.severity === 'error') say(`  FAIL  ${f.message} [${f.code}]`);
      if (!findings.some(f => f.severity === 'error')) say('  ok    deterministic: pure seek(t), self-contained, order-independent');
      const nf = findings.filter(f => f.severity === 'error').length;
      say(nf ? `FAILED: ${nf} problem${nf > 1 ? 's' : ''}` : 'OK');
    }
    return exitCode(findings);
  };
  if (ctx?.error) return emitAndExit(await netFindings(ctx)); // refuse stale/incomplete/no record

  /* ---- source scan: comments blanked out first (line numbers kept) ---- */
  const out = [];
  const fail = (area, t) => out.push(['FAIL', area, t]), warn = (area, t) => out.push(['warn', area, t]), info = (area, t) => out.push(['info', area, t]);
  const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:\\'"])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length));
  const banned = [[/\bMath\.random\s*\(/, 'Math.random'], [/\bDate\.now\s*\(|\bnew\s+Date\s*\(/, 'Date'],
                 [/\bperformance\.now\s*\(/, 'performance.now'], [/\bgetRandomValues\s*\(/, 'crypto.getRandomValues']];
  const files = [pageHtml, ...walk(root)].filter(f => !f.includes(`${path.sep}engine${path.sep}`) && /\.(html?|js|mjs|css)$/i.test(f));
  for (const f of files) {
    const raw = fs.readFileSync(f, 'utf8');
    if (raw.includes('@astalene-allow-wallclock')) continue; // explicit exemption (e.g. harness preview loops)
    const code = strip(raw);
    code.split('\n').forEach((l, i) => { for (const [re, name] of banned) if (re.test(l)) fail('source', `${path.relative(root, f)}:${i + 1} calls ${name}`); });
  }
  function walk(dir, acc = [], depth = 0) {
    if (depth > 4) return acc;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'out' || e.name === 'stills') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, acc, depth + 1); else acc.push(p);
    }
    return acc;
  }

  /* ---- runtime probes ---- */
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2' };
  const pageFile = path.basename(pageHtml);
  const server = http.createServer((req, res) => {
    const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(root)) return res.writeHead(403).end();
    fs.readFile(f, (err, data) => (err ? res.writeHead(404).end() : res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' }).end(data)));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = () => `http://127.0.0.1:${server.address().port}/`;
  const url = origin() + pageFile;

  const exe = chromePath();
  if (!exe) { console.error('check: no launchable Chromium found (set AST_CHROME or run npx playwright-core install chromium)'); return 1; }
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  let probeViewport = null; // set once the film size is known; ALL probe pages share it
  async function open() {
    const p = await browser.newPage({ viewport: probeViewport ?? { width: 960, height: 540 }, deviceScaleFactor: 1 });
    p.on('pageerror', e => fail('frames', `page error: ${e.message.split('\n')[0]}`));
    p.on('console', m => m.type() === 'error' && !m.text().includes('Failed to load resource') && fail('frames', `console: ${m.text()}`));
    p.on('request', r => {
      const u = r.url();
      // net.mjs owns http(s) requests in record/replay; no silent pass-through
      if (!u.startsWith(origin()) && !(ctx && /^https?:/i.test(u)))
        fail('requests', `page requests ${u.slice(0, 90)}: a film loads nothing but its own project dir`);
    });
    await installNet(p, ctx); // BEFORE page.goto (route interception must precede navigation)
    await p.goto(url, { waitUntil: 'load', timeout: 60000 });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForFunction('window.READY === undefined || window.READY === true', null, { timeout: 30000 }).catch(() => {});
    return p;
  }
  const geo = { w: 960, h: 540, dur: null, fps: 30 };
  try {
    const p0 = await open();
    Object.assign(geo, await p0.evaluate(() => {
      const s = document.getElementById('stage');
      return { w: s?.offsetWidth || 1920, h: s?.offsetHeight || 1080, dur: window.DURATION ?? window.VC?.dur ?? null, fps: window.FPS ?? 30 };
    }));
    probeViewport = { width: Math.min(geo.w, 960), height: Math.round(Math.min(geo.w, 960) * geo.h / geo.w) };
    await p0.setViewportSize(probeViewport);
    if (!geo.dur) fail('frames', 'no window.DURATION on the page');
    else {
      const total = Math.round(geo.dur * geo.fps);
      const nProbes = Math.min(12, Math.max(5, Math.round(geo.dur / 1.5)));
      const F = [...new Set(Array.from({ length: nProbes }, (_, i) => Math.min(total - 1, Math.round(total * i / (nProbes - 1)))))];
      const hash = b => crypto.createHash('sha1').update(b).digest('hex').slice(0, 12);
      const shoot = async (p, f) => { await p.evaluate(({ f, fps }) => window.seek(f / fps), { f, fps: geo.fps }); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); return hash(await p.screenshot({ type: 'png' })); };
      const H = {};
      const pass = async (name, list, before) => { for (const f of list) { try { if (before) await before(f); (H[f] ??= {})[name] = await shoot(p0, f); } catch (e) { fail('frames', `frame ${f} throws in ${name}: ${String(e.message).split('\n')[0]}`); } } };
      await pass('forward', F);
      await pass('backward', [...F].reverse());
      let z = seed * 2654435761 >>> 0; const rnd = () => (z = (Math.imul(z, 1664525) + 1013904223) >>> 0) / 4294967296;
      const mixed = [...F]; for (let i = mixed.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [mixed[i], mixed[j]] = [mixed[j], mixed[i]]; }
      await pass('shuffled', mixed);
      await pass('after-prev', F, f => f > 0 && shoot(p0, f - 1));
      for (let i = 0; i < F.length; i += 3) {
        await Promise.all(F.slice(i, i + 3).map(async f => { let p; try { p = await open(); H[f].fresh = await shoot(p, f); } catch (e) { fail('frames', `frame ${f} fails on a fresh page: ${e.message}`); } finally { if (p) await p.close(); } }));
      }
      let bad = 0;
      for (const f of F) {
        const h = H[f]; if (!h || new Set(Object.values(h)).size < 2) continue;
        if (++bad > 6) { fail('order', `...and more order-dependent frames after ${f}`); break; }
        const groups = {}; for (const [o, v] of Object.entries(h)) (groups[v] ??= []).push(o);
        fail('order', `frame ${f} changes with render order: ${Object.values(groups).map(g => g.join(' = ')).join('  vs  ')}`);
      }
      if (!bad) info('order', `${F.length} probes identical across 5 render orders`);
      const last = H[F[F.length - 1]]?.forward, prev = H[F[Math.max(0, F.length - 2)]]?.forward;
      if (last && last === prev) warn('frames', 'the last two probes are identical: the ending may be static');
    }
    await p0.close();
  } catch (e) { fail('frames', `check could not run: ${String(e.message).split('\n')[0]}`); }
  await browser.close(); server.close();

  /* ---- findings envelope (--json) + preserved human text ---- */
  const findings = out.map(([lv, area, t]) => {
    const code = codeFor(area, t), severity = lv === 'FAIL' ? 'error' : lv;
    return finding(code, severity, t, fixFor(code), { evidence: { area } });
  });
  findings.push(...await netFindings(ctx)); // misses fail ONCE, at the end, with the full list
  return emitAndExit(findings);
}

process.exitCode = await main();
