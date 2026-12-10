#!/usr/bin/env node
// Asset library (post-S10): the workspace's OWNED material - footage, audio and
// motion-graphics items - persistent across projects. Registration runs INGEST
// (measurement, not authorship): detectors emit the cuts receipt; the receipt is
// a RECEIPT for what the material contains, and humans annotate it (overlay).
// Default posture: every item is material to be CUT ("use": "cut"); "use":
// "raw" DESIGNATES whole-use (play as-is, no cuts expected). Motion items are
// code-generated: they get BOTH a content hash pin and a git tag.
//   astalene library add <ws> <file-or-dir> --kind footage|audio|motion
//                     [--use cut|raw] [--role-hint a|b] [--tags t1,t2] [--link]
//   astalene library list <ws> [--json]
//   astalene library show <ws> <item> [--json]
//   astalene library reingest <ws> <item>        (receipt rebuilt, overlay kept)
//   astalene library tag <ws> <item>             (motion: hash pin + git tag)
//   astalene library resolve <ws> lib:<item>[#cutNN | @label]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { atomicWrite } from './ff.mjs';
import { sha256File } from './gates-lib.mjs';
import { ingestVideo, ingestAudio } from './ingest.mjs';

const KINDS = { footage: 'video', audio: 'audio', motion: 'motion' };
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

const slug = name => name.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);

/* ---- layout + discovery ---- */
export const libraryDir = ws => path.join(path.resolve(ws), 'library');
export function findItem(libDir, id) {
  for (const kind of Object.keys(KINDS)) {
    const d = path.join(libDir, kind, id);
    if (fs.existsSync(path.join(d, 'item.json'))) return { dir: d, kind };
  }
  return null;
}
export function loadItem(libDir, id) {
  const found = findItem(libDir, id);
  if (!found) return null;
  const read = (f, fb) => fs.existsSync(path.join(found.dir, f)) ? JSON.parse(fs.readFileSync(path.join(found.dir, f), 'utf8')) : fb;
  return {
    dir: found.dir, kind: found.kind,
    item: read('item.json', {}),
    receipt: read('cuts.json', null),
    overlay: read('overlay.json', {}),
  };
}

// project -> library root: IR library.root first, then the nearest workspace
// marker's sibling library/ (workspace layout: <ws>/projects/<slug>, <ws>/library)
export function libraryRootFor(projectDir, tl = {}) {
  if (tl.library?.root) return path.resolve(projectDir, tl.library.root);
  let d = path.resolve(projectDir);
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(d, '.astalene-workspace.json'))) return path.join(d, 'library');
    const parent = path.dirname(d);
    if (parent === d) break;
    d = parent;
  }
  return null;
}

/* ---- reference resolution: lib:<item>[#cutNN | @label] ----
 * raw-use items resolve whole; cut-use items resolve to the named/only cut.
 * Returns { item, dir, source, cut, in, out, role_hint }. */
export function resolveLibRef(libDir, ref) {
  const m = /^lib:([a-z0-9][a-z0-9-]*)(?:#(cut\d+)|@([\w-]+))?$/.exec(String(ref ?? '').trim());
  if (!m) throw Object.assign(new Error(`bad lib reference "${ref}" — use lib:<item>[#cutNN | @label]`), { code: 'library.bad-ref' });
  const [, id, cutId, label] = m;
  const loaded = loadItem(libDir, id);
  if (!loaded) throw Object.assign(new Error(`library item "${id}" not found in ${libDir}`), { code: 'library.unknown-item' });
  const { dir, item, receipt, overlay } = loaded;
  const source = item.source?.stored ? path.join(dir, item.source.stored) : null;
  if (!source || !fs.existsSync(source)) {
    throw Object.assign(new Error(`item "${id}" has no stored source (re-add or re-ingest)`), { code: 'library.no-source' });
  }
  let cut = null;
  if (cutId) {
    cut = (receipt?.cuts ?? []).find(c => c.id === cutId);
    if (!cut) throw Object.assign(new Error(`item "${id}" has no ${cutId} (receipt has ${(receipt?.cuts ?? []).length} cuts)`), { code: 'library.unknown-cut' });
    if (item.use === 'raw') throw Object.assign(new Error(`item "${id}" is designated raw (whole-use) — cut references are invalid`), { code: 'library.raw-cut' });
  } else if (label) {
    const byLabel = Object.entries(overlay.labels ?? {}).find(([, v]) => v === label);
    cut = byLabel ? (receipt?.cuts ?? []).find(c => c.id === byLabel[0]) : null;
    if (!cut) throw Object.assign(new Error(`no cut labeled "${label}" on item "${id}" (annotate overlay.json labels)`), { code: 'library.unknown-label' });
  } else if (item.use === 'cut') {
    cut = (receipt?.cuts ?? []).length === 1 ? receipt.cuts[0] : null;
    if (!cut) throw Object.assign(new Error(`item "${id}" is cut-use — cite a cut: lib:${id}#cutNN`), { code: 'library.cut-required' });
  }
  return {
    item, dir,
    source,
    cut,                                        // null = whole-use
    in: cut ? cut.in : 0,
    out: cut ? cut.out : (item.source?.duration ?? null),
    role_hint: item.role_hint ?? null,
  };
}

/* ---- ingest + registration ---- */
function dirHash(dir) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  const h = crypto.createHash('sha256');
  for (const f of files) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isFile()) h.update(f).update(sha256(fs.readFileSync(p)));
  }
  return h.digest('hex');
}

function gitTag(dir, name) {
  const probe = spawnSync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' });
  if (probe.status !== 0 || probe.stdout.trim() !== 'true') return null; // honest: not a repo
  const created = spawnSync('git', ['-C', dir, 'tag', name], { encoding: 'utf8' });
  return created.status === 0 || /already exists/.test(created.stderr) ? name : null;
}

// ws = workspace root (the library lives at <ws>/library)
export function addItem(ws, src, { kind, use = 'cut', roleHint = null, tags = [], link = false } = {}) {
  if (!KINDS[kind]) throw Object.assign(new Error(`--kind must be one of ${Object.keys(KINDS).join('|')}`), { code: 'library.bad-kind' });
  const srcPath = path.resolve(src);
  if (!fs.existsSync(srcPath)) throw Object.assign(new Error(`source not found: ${srcPath}`), { code: 'library.no-source' });
  const isDir = fs.statSync(srcPath).isDirectory();
  if (isDir && kind !== 'motion') throw Object.assign(new Error(`directories are only valid for --kind motion`), { code: 'library.bad-source' });
  const contentSha = isDir ? dirHash(srcPath) : sha256File(srcPath);
  const id = `${slug(path.basename(srcPath))}-${contentSha.slice(0, 8)}`;
  const dir = path.join(libraryDir(ws), kind, id);
  if (fs.existsSync(path.join(dir, 'item.json'))) return { id, dir, existed: true, item: JSON.parse(fs.readFileSync(path.join(dir, 'item.json'), 'utf8')) };
  fs.mkdirSync(dir, { recursive: true });
  const ext = isDir ? '' : path.extname(srcPath) || '.bin';
  const stored = path.join(dir, `source${ext}`);
  if (link) fs.symlinkSync(path.resolve(srcPath), stored);
  else if (isDir) fs.cpSync(srcPath, stored, { recursive: true }); // motion compositions are folders
  else fs.copyFileSync(srcPath, stored);
  const item = {
    version: '1.0', id, kind, use, role_hint: roleHint, tags,
    source: { original: path.basename(srcPath), stored: path.basename(stored), sha256: contentSha,
      ...(isDir ? {} : { duration: null }), ...(isDir ? { tree: true } : {}) },
    entered_at: new Date().toISOString(),
    receipt: fs.existsSync(path.join(dir, 'cuts.json')) ? 'cuts.json' : null,
    git_tag: null,
  };
  // motion items are CODE-GENERATED: hash pin + git tag (user decision, 2026-12-10)
  if (kind === 'motion') {
    item.content_sha256 = contentSha;
    const tag = gitTag(dir, `lib/${id}-${contentSha.slice(0, 8)}`);
    if (tag) item.git_tag = { name: tag, repo: dir };
  }
  atomicWrite(path.join(dir, 'item.json'), () => JSON.stringify(item, null, 2) + '\n');
  const receipt = reingest(libraryDir(ws), id);
  return { id, dir, existed: false, item, receipt };
}

// re-run detectors; the overlay (labels/selects/notes) is NEVER touched
export function reingest(libDir, id) {
  const loaded = loadItem(libDir, id);
  if (!loaded) throw Object.assign(new Error(`library item "${id}" not found`), { code: 'library.unknown-item' });
  const { dir, kind, item } = loaded;
  const source = path.join(dir, item.source?.stored ?? 'source.ext');
  if (!fs.existsSync(source)) throw Object.assign(new Error(`item "${id}" has no stored source`), { code: 'library.no-source' });
  const sha = kind === 'motion' && item.source?.tree ? dirHash(source) : sha256File(source);
  const findings = [];
  if (sha !== item.source?.sha256) {
    findings.push({ code: 'library.source-changed', severity: 'warn', message: `source content changed since registration (${item.source?.sha256?.slice(0, 8)}… → ${sha.slice(0, 8)}…)`, fix: 're-add the item or update item.json.source.sha256 deliberately' });
    item.source.sha256 = sha;
  }
  let receipt;
  if (kind === 'footage') {
    const strips = path.join(dir, 'strips');
    const det = ingestVideo(source, { stripsDir: strips });
    receipt = { version: '1.0', kind: 'video', source: { file: item.source?.stored, sha256: sha, duration: det.dur },
      detector: { type: 'scene', threshold: 0.3, motion_fps: 4 }, cuts: det.cuts, generated_at: new Date().toISOString() };
  } else if (kind === 'audio') {
    const det = ingestAudio(source, { dir });
    receipt = { version: '1.0', kind: 'audio', source: { file: item.source?.stored, sha256: sha, duration: det.dur },
      detector: { type: 'silence', silence_db: -30, min_silence: 0.4, min_seg: 0.25 }, cuts: det.cuts,
      onsets: det.onsets, generated_at: new Date().toISOString() };
  } else {
    receipt = { version: '1.0', kind: 'motion', source: { file: item.source?.stored, sha256: sha },
      detector: { type: 'none (code-generated composition)' }, cuts: [], generated_at: new Date().toISOString() };
  }
  item.receipt = 'cuts.json';
  item.source.duration = receipt.source.duration ?? item.source.duration ?? null;
  atomicWrite(path.join(dir, 'cuts.json'), () => JSON.stringify(receipt, null, 2) + '\n');
  atomicWrite(path.join(dir, 'item.json'), () => JSON.stringify(item, null, 2) + '\n');
  if (!fs.existsSync(path.join(dir, 'overlay.json'))) {
    atomicWrite(path.join(dir, 'overlay.json'), () => JSON.stringify({ version: '1.0', labels: {}, selects: {}, notes: {} }, null, 2) + '\n');
  }
  return { receipt, findings };
}

/* ---- CLI ---- */
function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const opt = n => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
  const all = n => { const v = []; for (let i = 0; i < argv.length; i++) if (argv[i] === '--' + n) v.push(argv[i + 1]); return v; };
  try {
    if (cmd === 'add') {
      const ws = path.resolve(argv[1]);
      const src = argv[2];
      const item = addItem(ws, src, {
        kind: opt('kind'), use: opt('use') ?? 'cut', roleHint: opt('role-hint') ?? null,
        tags: all('tags').flatMap(t => t.split(',')).filter(Boolean), link: argv.includes('--link'),
      });
      console.log(`library: ${item.existed ? 'already registered' : 'added'} ${item.id} (${item.dir})`);
      const cuts = item.receipt?.receipt?.cuts?.length ?? 0;
      if (cuts) console.log(`  receipt: ${cuts} cut(s) — cite as lib:${item.id}#cut01 …`);
      else console.log(`  receipt: ${item.receipt?.receipt ? 'no cuts detected' : 'n/a'}${item.use === 'raw' ? ' (designated raw/whole-use)' : ''}`);
      if (item.item.git_tag) console.log(`  git tag: ${item.item.git_tag.name}`);
      return 0;
    }
    if (cmd === 'list') {
      const ws = path.resolve(argv[1]);
      const root = libraryDir(ws);
      const rows = [];
      for (const kind of Object.keys(KINDS)) for (const id of fs.existsSync(path.join(root, kind)) ? fs.readdirSync(path.join(root, kind)).sort() : []) {
        const it = loadItem(root, id);
        if (it) rows.push({ id, kind, use: it.item.use, role_hint: it.item.role_hint ?? null, tags: it.item.tags ?? [], cuts: it.receipt?.cuts?.length ?? 0, git_tag: it.item.git_tag?.name ?? null });
      }
      console.log(JSON.stringify({ tool: 'library', items: rows }, null, 2));
      return 0;
    }
    if (cmd === 'show') {
      const loaded = loadItem(libraryDir(path.resolve(argv[1])), argv[2]);
      if (!loaded) { console.error(`library: item "${argv[2]}" not found`); return 1; }
      console.log(JSON.stringify(loaded, null, 2));
      return 0;
    }
    if (cmd === 'reingest') {
      const { receipt, findings } = reingest(libraryDir(path.resolve(argv[1])), argv[2]);
      console.log(`library: receipt rebuilt (${receipt.cuts.length} cut(s))`);
      for (const f of findings) console.error(`${f.severity}: ${f.message}`);
      return findings.some(f => f.severity === 'error') ? 1 : 0;
    }
    if (cmd === 'tag') {
      const loaded = loadItem(libraryDir(path.resolve(argv[1])), argv[2]);
      if (!loaded) { console.error(`library: item "${argv[2]}" not found`); return 1; }
      const tag = gitTag(loaded.dir, `lib/${loaded.item.id}-${String(loaded.item.source?.sha256 ?? '').slice(0, 8)}`);
      if (!tag) { console.error('library: not inside a git work tree - the tag needs a repo'); return 1; }
      loaded.item.git_tag = { name: tag, repo: loaded.dir };
      atomicWrite(path.join(loaded.dir, 'item.json'), () => JSON.stringify(loaded.item, null, 2) + '\n');
      console.log(`library: tagged ${tag}`);
      return 0;
    }
    if (cmd === 'resolve') {
      const ref = argv[2];
      const resolved = resolveLibRef(libraryDir(path.resolve(argv[1])), ref);
      console.log(JSON.stringify({ ref, source: resolved.source, in: resolved.in, out: resolved.out, cut: resolved.cut?.id ?? null, role_hint: resolved.role_hint, use: resolved.item.use }, null, 2));
      return 0;
    }
    console.error(`library: usage: library.mjs add <ws> <src> --kind footage|audio|motion [--use cut|raw] [--role-hint a|b] [--tags t1,t2] [--link] | list <ws> | show <ws> <item> | reingest <ws> <item> | tag <ws> <item> | resolve <ws> lib:<ref>`);
    return 2;
  } catch (e) {
    console.error(`library: ${e.code ? e.code + ': ' : ''}${e.message}`);
    return e.code ? 1 : 2;
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
