// Network record/replay (S5, Q12, §7.3, §8.3): ONE implementation shared by
// check.mjs and seek-render.mjs - a second implementation is a spec violation.
// Only http(s) is intercepted; file:// is untouched. Records live at
// <project>/net/<page_sha256>/ with an .incomplete sentinel and a manifest.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { finding } from './findings.mjs';
import { atomicWrite } from './ff.mjs';

const BODY_CAP = 5 * 1024 * 1024;
const TOTAL_CAP = 64 * 1024 * 1024;
const SECRET = /(^|_)(key|token|secret|signature|api[-_]?key)$/i;
export const sha256 = v => crypto.createHash('sha256').update(v).digest('hex');

// Canonical URL: fragment stripped, secret params -> [REDACTED], params sorted.
// Record AND replay use this SAME function, so redaction cannot change the key.
export function canonicalUrl(raw) {
  if (!/^https?:/i.test(raw)) return { url: raw, redacted: [] };
  let u;
  try { u = new URL(raw); } catch { return { url: raw, redacted: [] }; }
  u.hash = '';
  // check.mjs binds a NEW ephemeral port per run: normalize the local-origin port
  // so a recorded URL yields the same key on replay (determinism, not a loophole).
  if (/^(127\.0\.0\.1|localhost)$/i.test(u.hostname)) u.port = '';
  const entries = [...u.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
  u.search = '';
  const redacted = [];
  for (const [k, v] of entries) {
    if (SECRET.test(k)) { u.searchParams.append(k, '[REDACTED]'); redacted.push(k); }
    else u.searchParams.append(k, v);
  }
  return { url: u.toString(), redacted };
}
export const recordKey = (method, url, body = Buffer.alloc(0)) =>
  sha256(`${method}\n${canonicalUrl(url).url}\n${sha256(Buffer.from(body).subarray(0, 4096))}`);

export function netContext(mode, pageDir, pageSha, { strict = true } = {}) {
  if (mode === 'off' || !mode) return null;
  // records are project infrastructure: walk up from the page dir to the project
  // root (a `plan/` directory marks it), then park them in bin/net/
  let project = pageDir;
  for (let i = 0; i < 3 && !fs.existsSync(path.join(project, 'plan')); i++) {
    const up = path.dirname(project);
    if (up === project) break;
    project = up;
  }
  const dir = path.join(project, 'bin', 'net', pageSha);
  const ctx = { mode, dir, pageSha, strict, misses: [], redactions: 0, tooLarge: [], nonBody: [],
    total: 0, count: 0, keys: new Set(), pending: [], error: null, capExceeded: false,
    t0: Date.now() }; // miss timestamps are run-relative seconds, not wallclock
  // test/ops guard: with AST_NO_NET=1 only replay may run (0 outbound sockets)
  if (process.env.AST_NO_NET === '1' && mode !== 'replay') {
    ctx.error = { code: 'check.net-no-network', message: 'AST_NO_NET=1: network record/off is refused - replay only' };
    return ctx;
  }
  if (mode === 'record') {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.incomplete'), '');
    return ctx;
  }
  if (mode !== 'replay') { ctx.error = { code: 'check.net-bad-mode', message: `unknown net mode ${mode}` }; return ctx; }
  if (!fs.existsSync(dir)) {
    // page content changed: if ANY older record exists, this is staleness, not a
    // plain absence (Q12: records are per-page-content and must be consciously refreshed)
    const parent = path.dirname(dir);
    const older = fs.existsSync(parent) ? fs.readdirSync(parent).filter(d => /^[0-9a-f]{64}$/.test(d)) : [];
    ctx.error = older.length
      ? { code: 'check.net-stale', message: `page bumped to ${String(pageSha).slice(0, 12)}; ${older.length} record(s) exist for older page content - re-record` }
      : { code: 'check.net-no-record', message: `no record for page ${String(pageSha).slice(0, 12)}` };
    return ctx;
  }
  if (fs.existsSync(path.join(dir, '.incomplete'))) {
    ctx.error = { code: 'check.net-incomplete', message: `${dir} has an .incomplete sentinel (record crashed)` };
    return ctx;
  }
  const mp = path.join(dir, 'manifest.json');
  if (!fs.existsSync(mp)) { ctx.error = { code: 'check.net-incomplete', message: `${dir} has no manifest.json` }; return ctx; }
  const manifest = JSON.parse(fs.readFileSync(mp, 'utf8'));
  if (manifest.page_sha256 !== pageSha) {
    ctx.error = { code: 'check.net-stale', message: `record is for page ${String(manifest.page_sha256).slice(0, 12)}, current page is ${String(pageSha).slice(0, 12)}` };
  }
  return ctx;
}

async function handleResponse(ctx, res) {
  const req = res.request(), url = req.url();
  if (!/^https?:/i.test(url)) return; // file:// untouched
  // the harness's own page document is not a film fetch; only fetches are recorded
  if (req.resourceType() === 'document') return;
  let body;
  try { body = await res.body(); }
  catch { ctx.nonBody.push(canonicalUrl(url).url); return; } // some responses are non-retrievable
  const can = canonicalUrl(url);
  // key on the REQUEST body (replay only has postDataBuffer), not the response
  const key = recordKey(req.method(), url, req.postDataBuffer() ?? Buffer.alloc(0));
  const tooLarge = body.length > BODY_CAP;
  if (tooLarge) ctx.tooLarge.push({ url: can.url, bytes: body.length });
  ctx.total += body.length;
  if (ctx.total > TOTAL_CAP) ctx.capExceeded = true;
  const isNew = !ctx.keys.has(key);
  if (isNew) { ctx.keys.add(key); ctx.count++; ctx.redactions += can.redacted.length; }
  const rec = {
    url: can.url, method: req.method(), status: res.status(),
    content_type: res.headers()['content-type'] ?? 'application/octet-stream',
    body_b64: tooLarge ? '' : Buffer.from(body).toString('base64'),
    redacted: can.redacted, ...(tooLarge ? { tooLarge: true } : {}),
  };
  // Authorization/Cookie headers are never stored (only content_type is recorded)
  atomicWrite(path.join(ctx.dir, `${key}.json`), () => JSON.stringify(rec, null, 2) + '\n');
}

// route interception MUST be installed before page.goto (caller's responsibility)
export async function installNet(page, ctx) {
  if (!ctx || ctx.error) return;
  if (ctx.mode === 'record') {
    page.on('response', res => ctx.pending.push(handleResponse(ctx, res)));
    return;
  }
  if (ctx.mode !== 'replay') return;
  await page.route(/^https?:\/\//, async route => {
    const req = route.request(), url = req.url();
    // the harness's own page document is served by its loopback static server;
    // it is not a film fetch and must reach the local server (no outbound socket).
    if (req.resourceType() === 'document') { await route.continue(); return; }
    const key = recordKey(req.method(), url, req.postDataBuffer() ?? Buffer.alloc(0));
    const p = path.join(ctx.dir, `${key}.json`);
    if (fs.existsSync(p)) {
      const rec = JSON.parse(fs.readFileSync(p, 'utf8'));
      await route.fulfill({ status: rec.status, contentType: rec.content_type,
        body: rec.tooLarge ? '' : Buffer.from(rec.body_b64, 'base64') });
    } else {
      const missUrl = canonicalUrl(url).url;
      // one entry per distinct URL (the prover opens many pages); first_seen_s is the first
      if (!ctx.misses.some(m => m.url === missUrl))
        ctx.misses.push({ url: missUrl, first_seen_s: +((Date.now() - ctx.t0) / 1000).toFixed(2) });
      await route.abort();
    }
  });
}

// netFindings: finish the record (manifest + remove sentinel) and emit findings.
// Replay misses are collected during the run and failed ONCE here (full list).
export async function netFindings(ctx) {
  if (!ctx) return [];
  await Promise.allSettled(ctx.pending);
  const out = [];
  if (ctx.error) {
    out.push(finding(ctx.error.code, 'error', ctx.error.message,
      ctx.error.code === 'check.net-stale' ? 're-record with: astalene check --record'
        : ctx.error.code === 'check.net-incomplete' ? 'finish or delete the incomplete record, then re-record'
          : 'run: astalene check --record'));
    return out;
  }
  if (ctx.mode === 'record') {
    // strict=false (check --no-strict) downgrades the body cap to a warning and
    // still finalizes the record; strict (default, and always for masters) fails.
    const capSev = ctx.strict ? 'error' : 'warn';
    for (const t of ctx.tooLarge) out.push(finding('check.net-too-large', capSev,
      `response ${t.url} is ${t.bytes} bytes (> 5 MiB cap)`, 'reduce the response or split the asset'));
    if (ctx.capExceeded) out.push(finding('check.net-total-cap', 'error',
      `record dir exceeds the 64 MiB cap`, 'reduce recorded responses'));
    for (const u of ctx.nonBody) out.push(finding('check.net-nonbody', 'warn',
      `response body not retrievable: ${u}`, 'serve the asset from the project dir instead'));
    if (!out.some(f => f.severity === 'error')) {
      fs.writeFileSync(path.join(ctx.dir, 'manifest.json'), JSON.stringify({
        page_sha256: ctx.pageSha, created_at: new Date().toISOString(),
        tool_versions: { net: '1.0' }, count: ctx.count, redactions: ctx.redactions,
      }, null, 2) + '\n');
      fs.rmSync(path.join(ctx.dir, '.incomplete'), { force: true });
      out.push(finding('check.net-recorded', 'info', `recorded ${ctx.count} response(s), ${ctx.redactions} redaction(s)`,
        're-render with --net replay (or check --replay)'));
    }
  }
  for (const m of ctx.misses) out.push(finding('check.net-miss', 'error',
    `no record for ${m.url} (first seen +${m.first_seen_s}s into the run)`,
    're-record this page: astalene check --record, then replay',
    { evidence: { url: m.url, first_seen_s: m.first_seen_s } }));
  return out;
}
