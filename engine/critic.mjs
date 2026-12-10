#!/usr/bin/env node
// Fresh-critic evidence (S4): numeric collectors -> a PURE, hash-bound evidence
// file that `gates request look|final` requires and `gates verdict` chains by hash.
//   astalene critic <dir> <stage> [--master f] [--json] [--force]
// Collectors (§8.2): frozen-run (4 fps pass), pops (bounded decode at cuts),
// boundary (review matrix ±1 frame), cue-offsets (carried from cues verify),
// seam (only when the page exports window.LOOP === true; playwright, read-only).
// The evidence file has NO timestamps: it is a pure function of its inputs
// (master, board, pages) - same hashes => byte-identical bytes (§9.2).
// Q5 honest limitation: the engine proves provenance and inputs, never cognition.
// Session separation is doctrine (skills/EVALS.md), not a mechanical guarantee.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import * as F from './findings.mjs';
import { atomicWrite, decodeWindows, ffprobeJSON, parseMetadata, sceneDetect, sh } from './ff.mjs';
import { motionSeries } from './qc-motion.mjs';
import { fpsOf, loadCues, readIR } from './cues.mjs';
import { defaultMaster, evidenceInputs, evidencePath, sha256File } from './gates-lib.mjs';
export { evidenceInputs, evidencePath };

const median = xs => {
  const a = xs.filter(Number.isFinite).slice().sort((x, y) => x - y);
  return a.length ? a[Math.floor(a.length / 2)] : 0;
};
// Inputs live in gates-lib.mjs so `gates request` can re-verify them without
// importing playwright/xlsx/ajv (NFR-2 latency).
const inputMtimes = (dir, inputs) => [inputs.master_path, 'board.json', ...inputs.page_paths]
  .filter(Boolean).map(p => { try { return fs.statSync(path.join(dir, p)).mtimeMs; } catch { return 0; } });

/* ---- collectors ---- */
export function frozenRun(file, { fps = 4, board = {}, dur = 0 } = {}) {
  const series = motionSeries(file, { fps }); // ONE 4 fps decode pass (NFR-8)
  const values = series.map(s => s.value);
  // Baseline is the median of MOVING samples: a plain median collapses to 0 when
  // >half the film is frozen, which would hide the exact defect this detects.
  // ALL-static films have no moving samples at all — median-of-moving is then 0
  // and nothing would ever trip. Fall back to an absolute YDIF noise floor
  // (0.25 on the 0-255 signalstats scale ≈ encoder noise) so a fully static
  // render is detected as one film-length frozen run (defect #2).
  const moving = values.filter(v => v > 0);
  const med = median(moving);
  const low = med > 0 ? med * 0.25 : 0.25;
  const finalFrom = Math.max(0, dur - 2);
  // final 2 s exempt iff a board section covering t names hold/cta/end (§8.2)
  const sections = board.sections ?? [];
  const exempt = t => t >= finalFrom && sections.some(s => s.in <= t && t <= s.out && /hold|cta|end/i.test(String(s.intent ?? '')));
  let run = 0, best = 0, start = null, bestStart = null;
  for (const s of series) {
    if (s.value < low && !exempt(s.t)) { if (!run) start = s.t; run++; if (run > best) { best = run; bestStart = start; } }
    else run = 0;
  }
  return {
    value: +(best / fps).toFixed(3), threshold_s: +Math.max(1.0, dur / 30).toFixed(3),
    median: +med.toFixed(4), low_threshold: +low.toFixed(4), samples: values.length,
    moving_samples: moving.length, degenerate_baseline: moving.length === 0,
    start_t: bestStart, exempted_t: series.filter(s => exempt(s.t)).map(s => +s.t.toFixed(3)),
  };
}
export function popsCollector(file, cuts, filmMedian, fpsNative = 30) {
  const windows = decodeWindows(file, cuts, fpsNative, 2); // one bounded pass per cut
  const spikes = [];
  for (const w of windows) {
    const peak = Math.max(0, ...w.ydif);
    const ratio = filmMedian > 0 ? peak / filmMedian : (peak > 0 ? Infinity : 0);
    if (ratio > 6) spikes.push({ t: +w.t.toFixed(3), ratio: +ratio.toFixed(2), peak: +peak.toFixed(3) });
  }
  return { cuts: cuts.map(t => +t.toFixed(3)), film_median_ydif: +filmMedian.toFixed(4), windows: windows.length, spikes };
}
export function boundaryCollector(file, tl) {
  const fps = fpsOf(tl);
  const frames = [...new Set((tl.review?.boundaries ?? []).flatMap(b => [b, Math.max(0, b - 1 / fps)]))]
    .sort((a, b) => a - b);
  const checked = [], black = [];
  for (const t of frames) {
    const r = sh('ffmpeg', ['-nostats', '-ss', t.toFixed(4), '-i', file, '-frames:v', '1',
      '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-']);
    const m = parseMetadata(r.stdout, 'lavfi.signalstats.YAVG');
    const yavg = m.length ? m[0].value : null;
    // studio-swing (limited range) black is YAVG=16; anything <=20 is a black frame
    const ok = r.code === 0 && yavg !== null && yavg > 20;
    checked.push({ t: +t.toFixed(4), yavg, ok });
    if (!ok) black.push({ t: +t.toFixed(4), yavg });
  }
  return { frames: frames.map(t => +t.toFixed(4)), checked, black };
}
export function cueOffsetsCollector(dir, masterPath = null) {
  const doc = loadCues(dir);
  const verify = doc?.enrichment?.verify ?? null;
  const results = verify?.results ?? null;
  const findings = [];
  if (!results) findings.push(F.finding('critic.cue-offsets', 'info', 'no cue verification yet - cue-offsets collector has nothing to carry',
    'run: astalene cues <dir> verify'));
  // §6.2: a verify block bound to a DIFFERENT master is stale — it must count as
  // absent, never feed its misses into evidence (defect #3). Warn, don't carry.
  else if (masterPath && verify.master_sha256
    && sha256File(masterPath) !== verify.master_sha256) {
    findings.push(F.finding('cues.verify-stale', 'warn',
      `cue verification is bound to master ${String(verify.master_sha256).slice(0, 12)}…, not this master - offsets not carried`,
      'run: astalene cues <dir> verify against this master, then re-run the critic'));
    return { findings, summary: { source: 'cues.json#enrichment.verify', stale: true, results: results.length, carried: 0 } };
  }
  for (const r of (results ?? []).filter(x => x.ok === false))
    findings.push(F.finding('cues.miss', 'error', `cue ${r.id}: off ${r.off_frames} frames (carried from cues verify)`,
      `shift ${r.id} delta_frames by ${r.off_frames >= 0 ? '+' : ''}${r.off_frames}f, then re-run cues verify`,
      { at: r.id, evidence: r }));
  return { findings, summary: { source: 'cues.json#enrichment.verify', results: results?.length ?? 0, carried: findings.filter(f => f.code === 'cues.miss').length } };
}

/* ---- seam: only for pages declaring window.LOOP === true (playwright, read-only) ---- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf' };
function chromeExe() {
  if (process.env.AST_CHROME) return process.env.AST_CHROME;
  for (const p of ['/usr/sbin/chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome']) if (fs.existsSync(p)) return p;
  const cache = path.join(process.env.HOME ?? '', '.cache/ms-playwright');
  if (fs.existsSync(cache)) for (const d of fs.readdirSync(cache).reverse())
    if (d.startsWith('chromium-')) { const x = path.join(cache, d, 'chrome-linux', 'chrome'); if (fs.existsSync(x)) return x; }
  return null;
}
export async function seamCollector(dir, tl) {
  const pageFile = tl.source?.page ?? 'index.html';
  const pageHtml = path.join(dir, pageFile);
  if (!fs.existsSync(pageHtml)) return null;
  // static gate: no LOOP declaration => no browser needed (cheap, CI-safe)
  if (!/window\.LOOP\s*=\s*true/.test(fs.readFileSync(pageHtml, 'utf8'))) return null;
  const exe = chromeExe();
  if (!exe) return null; // no chromium => honestly skipped
  const root = dir;
  const server = http.createServer((req, res) => {
    const f = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(root)) return res.writeHead(403).end();
    fs.readFile(f, (err, data) => (err ? res.writeHead(404).end()
      : res.writeHead(200, { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' }).end(data)));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/${path.basename(pageFile)}`;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: exe, headless: true });
    const p = await browser.newPage({ viewport: { width: tl.format?.width ?? 960, height: tl.format?.height ?? 540 }, deviceScaleFactor: 1 });
    await p.goto(url, { waitUntil: 'load', timeout: 60000 });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForFunction('window.READY === undefined || window.READY === true', null, { timeout: 30000 }).catch(() => {});
    const loop = await p.evaluate(() => window.LOOP === true);
    if (!loop) return null; // seam applies only to declared loops
    const dur = await p.evaluate(() => window.DURATION ?? window.VC?.dur ?? null);
    const fps = fpsOf(tl);
    const snapshot = () => p.evaluate(() => [...document.querySelectorAll('#stage *')].map(e => {
      const r = e.getBoundingClientRect();
      const m = new DOMMatrixReadOnly(getComputedStyle(e).transform);
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, tx: m.m41, ty: m.m42 };
    }));
    await p.evaluate(t => window.seek(t), dur - 1 / fps);
    const a = await snapshot();
    await p.evaluate(() => window.seek(0));
    const b = await snapshot();
    let position = 0, velocity = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      position = Math.max(position, Math.abs(a[i].x - b[i].x), Math.abs(a[i].y - b[i].y));
      velocity = Math.max(velocity, Math.abs(a[i].tx - b[i].tx), Math.abs(a[i].ty - b[i].ty));
    }
    const velLimit = 0.05 * (tl.format?.width ?? 960);
    const ok = position < 0.5 && velocity < velLimit;
    return {
      summary: { checked: true, position_delta_px: +position.toFixed(3), velocity_delta_px: +velocity.toFixed(3),
        velocity_limit_px: +velLimit.toFixed(3), ok },
      findings: ok ? [] : [F.finding('critic.seam', 'error',
        `loop seam broken: position Δ ${position.toFixed(2)}px (limit 0.5), velocity Δ ${velocity.toFixed(2)}px (limit ${velLimit.toFixed(2)})`,
        'make the last frame state equal the settled start state; check the seek(t) end branch',
        { evidence: { position_delta_px: +position.toFixed(3), velocity_delta_px: +velocity.toFixed(3) } })],
    };
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}

/* ---- evidence assembly: pure function of inputs (no `at`, no mtimes inside) ---- */
export async function writeEvidence(dir, stage, { master, force = false } = {}) {
  const tl = readIR(dir);
  const mp = master ?? defaultMaster(dir, stage, tl);
  const inputs = evidenceInputs(dir, stage, mp);
  const findings = [], collectors = {};
  const dur = +(ffprobeJSON(mp).format?.duration ?? tl.format?.duration ?? 0);
  let board = {};
  try { board = JSON.parse(fs.readFileSync(path.join(dir, 'board.json'), 'utf8')); } catch { /* no plan record */ }

  const frozen = frozenRun(mp, { fps: 4, board, dur });
  collectors['frozen-run'] = frozen;
  if (frozen.value > frozen.threshold_s) findings.push(F.finding('critic.frozen-run', 'error',
    `frozen run ${frozen.value}s > ${frozen.threshold_s}s (static from t≈${frozen.start_t ?? 0}s)`,
    'add motion to the static stretch or name a hold in board intent',
    { at: String(frozen.start_t ?? ''), evidence: { run_s: frozen.value, threshold_s: frozen.threshold_s, median: frozen.median } }));

  const cuts = sceneDetect(mp, 0.3);
  const pops = popsCollector(mp, cuts, frozen.median, fpsOf(tl));
  collectors.pops = pops;
  for (const s of pops.spikes) findings.push(F.finding('critic.pop', 'error',
    `pop at cut ${s.t}s: YDIF spike ${s.ratio}× the film median`,
    'check `immediateRender`/from-state at t≈cut (gotcha ledger #3)',
    { at: String(s.t), evidence: { ratio: s.ratio, peak: s.peak, cut_t: s.t } }));

  const boundary = boundaryCollector(mp, tl);
  collectors.boundary = boundary;
  for (const b of boundary.black) findings.push(F.finding('critic.boundary-black', 'error',
    `review-matrix frame ${b.t}s is black or undecodable (YAVG ${b.yavg})`,
    'check the cut boundary: both sides of the matrix must decode to a non-black frame',
    { at: String(b.t), evidence: b }));

  const cues = cueOffsetsCollector(dir, mp);
  collectors['cue-offsets'] = cues.summary;
  findings.push(...cues.findings);

  const seam = await seamCollector(dir, tl);
  if (seam) { collectors.seam = seam.summary; findings.push(...seam.findings); }

  const env = { tool: 'critic', project: tl.project ?? path.basename(path.resolve(dir)),
    findings, inputs, collectors };
  const p = evidencePath(dir, stage);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  let written = false, refused = false, existing = null;
  if (fs.existsSync(p)) {
    try { existing = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { existing = null; }
    const newest = Math.max(0, ...inputMtimes(dir, inputs));
    if (existing && F.canonicalJson(existing.inputs) === F.canonicalJson(inputs)
        && fs.statSync(p).mtimeMs >= newest && !force) refused = true;
  }
  if (!refused) { atomicWrite(p, () => JSON.stringify(env, null, 2) + '\n'); written = true; }
  const out = refused && existing ? existing : env;
  if (refused) out.findings = [...out.findings, F.finding('critic.fresh', 'info',
    'evidence is fresh for these inputs - not overwritten (use --force to rewrite)',
    'run: astalene critic <dir> <stage> --force')];
  return { env: out, findings: out.findings, written, refused, path: p };
}

/* ---- CLI ---- */
async function main(argv = process.argv.slice(2)) {
  const [dir, stage, ...rest] = argv;
  const json = rest.includes('--json'), force = rest.includes('--force');
  const i = rest.indexOf('--master');
  const master = i >= 0 ? path.resolve(rest[i + 1]) : undefined;
  if (!dir || !stage || stage.startsWith('--')) {
    console.error('critic: usage: critic.mjs <project-dir> <stage> [--master f] [--json] [--force]');
    return 2;
  }
  if (!fs.existsSync(path.join(dir, 'timeline.json'))) {
    console.error(`critic: no timeline.json in ${dir}`);
    return 2;
  }
  const r = await writeEvidence(path.resolve(dir), stage, { master, force });
  if (json) process.stdout.write(JSON.stringify(r.env, null, 2) + '\n');
  else {
    console.log(`critic ${stage}: ${r.env.project} (${r.written ? 'written' : r.refused ? 'fresh' : 'unchanged'}) ${path.relative(process.cwd(), r.path)}`);
    F.emit('critic', r.env.project, r.findings, { json: false });
  }
  return F.exitCode(r.findings);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main();
