#!/usr/bin/env node
// Local ComfyUI client (generation stage). Local-only; talks to one or more ComfyUI
// instances (e.g. 127.0.0.1:8188 main + a fork like FreeVideo on :8189 for video).
//   node engine/comfy.mjs queue <project-dir>              # submit pending IR generation items
//   node engine/comfy.mjs status <project-dir>             # poll + update item statuses
//   node engine/comfy.mjs fetch <project-dir>              # copy finished outputs into the project
//   node engine/comfy.mjs doctor [endpoint]                # endpoint reachable?
// Per-item routing: IR generation.endpoint = default; item.endpoint overrides (per item).
// Rules (skills/backends/comfyui/SKILL.md): every item is seed-pinned (deterministic
// re-runs); prompts live in IR generation.items; outputs land in assets/gen/ (ledgered).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ENDPOINT = process.env.COMFY_URL ?? 'http://127.0.0.1:8188';
const [cmd, dir] = process.argv.slice(2);
if (!cmd) { console.error('comfy: usage: comfy.mjs doctor [endpoint] | queue|status|fetch <project-dir>'); process.exit(2); }

const api = async (endpoint, p, opts) => {
  const r = await fetch(endpoint + p, opts);
  if (!r.ok) {
    const body = await r.text().catch(() => '');
    throw new Error(`${endpoint}${p} -> ${r.status}: ${body.slice(0, 500)}`);
  }
  return r;
};

const irOf = dir => {
  const p = path.resolve(dir, 'plan/json/timeline.json');
  if (!fs.existsSync(p)) { console.error(`comfy: no timeline.json in ${dir}`); process.exit(2); }
  return JSON.parse(fs.readFileSync(p, 'utf8'));
};

const TPL_DIR = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'assets', 'comfyui-templates');

// workflow name = path under assets/comfyui-templates without extension (e.g. "img/image_qwen_image_2_1_t2i").
// UI-format exports are auto-converted to API format (cached as <name>.api.json).
function wfTemplate(name) {
  const base = path.join(TPL_DIR, name);
  const uiFile = base + '.json';
  const apiFile = base + '.api.json';
  if (!fs.existsSync(uiFile)) {
    const found = findWorkflow(name);
    if (!found) { console.error(`comfy: no workflow '${name}' under ${TPL_DIR}`); process.exit(2); }
    return loadOrConvert(found.ui, found.api);
  }
  return loadOrConvert(uiFile, apiFile);
}
function findWorkflow(name) {
  for (const sub of ['img', 'vid', 'audio', '.']) {
    const ui = path.join(TPL_DIR, sub, name.replace(/^\.?\//, '') + '.json');
    if (fs.existsSync(ui)) return { ui, api: ui.replace(/\.json$/, '.api.json') };
  }
  // fuzzy: basename match anywhere
  const hits = [];
  for (const sub of ['img', 'vid', 'audio']) {
    const d = path.join(TPL_DIR, sub);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) if (f.endsWith('.json') && !f.endsWith('.api.json') && f.toLowerCase().includes(name.toLowerCase())) hits.push({ ui: path.join(d, f), api: path.join(d, f).replace(/\.json$/, '.api.json') });
  }
  return hits[0] ?? null;
}
function loadOrConvert(uiFile, apiFile) {
  const raw = JSON.parse(fs.readFileSync(uiFile, 'utf8'));
  // API format: {id: {class_type, inputs}} - load as-is; UI format ({nodes:[...]}) converts
  if (!Array.isArray(raw.nodes)) return raw;
  const uiMtime = fs.statSync(uiFile).mtimeMs;
  if (!fs.existsSync(apiFile) || fs.statSync(apiFile).mtimeMs < uiMtime) {

    execFileSync(process.execPath, [path.join(path.dirname(new URL(import.meta.url).pathname), 'comfy-convert.mjs'), uiFile, apiFile], { stdio: 'inherit' });
  }
  return JSON.parse(fs.readFileSync(apiFile, 'utf8'));
}

// API-format workflows: we patch determinism + identity by node/input heuristics —
//   any input named seed/noise_seed  <- item seed (image, video AND audio samplers)
//   first positive text encode       <- item prompt (classes /CLIPText|TextEncode/;
//                                       negatives stay in the template)
//   any output node prefix           <- gen/<id>  (SaveImage, VHS_VideoCombine, SaveAudio)
function fill(tpl, item) {
  const { seed, prompt, id, aspect, width, height, seconds } = item;
  const wf = JSON.parse(JSON.stringify(tpl));
  let pos = false;
  const overrides = item.overrides ?? {};   // {classType | nodeId: {input: value}} - exact pins
  for (const [nid, node] of Object.entries(wf)) {
    const ov = overrides[node.class_type] ?? overrides[nid];
    for (const [k, v] of Object.entries(node.inputs ?? {})) {
      if (/^(noise_)?seed$/.test(k) && typeof v === 'number') node.inputs[k] = seed;
      if (k === 'aspect_ratio' && aspect) node.inputs[k] = aspect;
      if (k === 'width' && width && typeof v === 'number') node.inputs[k] = width;
      if (k === 'height' && height && typeof v === 'number') node.inputs[k] = height;
      if (k === 'seconds' && seconds && typeof v === 'number') node.inputs[k] = seconds;
      if (ov && k in ov) node.inputs[k] = ov[k];
    }
    if (ov) for (const [k, v] of Object.entries(ov)) if (!(k in node.inputs)) node.inputs[k] = v;
    if (!pos) {
      // key-based, class-agnostic: generators use plain 'text'/'prompt' widgets on their
      // own classes (FreeVideoGenerate, ACE encoders use tags/lyrics - use overrides for
      // those); skip negative/system keys
      const key = Object.keys(node.inputs ?? {}).find(k =>
        ['text', 'prompt', 'positive', 'positive_prompt'].includes(k) &&
        !/negative|system/i.test(k) && typeof node.inputs[k] === 'string');
      if (key) { node.inputs[key] = prompt; pos = true; }
    }
    if (/Save|VHS_/i.test(node.class_type) && 'filename_prefix' in (node.inputs ?? {}))
      node.inputs.filename_prefix = `gen/${id}`;
  }
  return wf;
}

const die = m => { console.error('comfy: ' + m); process.exit(1); };
function guessKind(outs) {
  const s = (outs ?? []).join(' ');
  if (/\.(mp4|webm|mov|gif)$/i.test(s)) return 'video';
  if (/\.(wav|mp3|flac|ogg)$/i.test(s)) return 'audio';
  return 'image';
}

if (cmd === 'doctor') {
  const ep = dir ?? ENDPOINT; // comfy.mjs doctor [endpoint]
  try { const r = await api(ep, '/system_stats'); const s = await r.json(); console.log(`comfy: ${ep} up - ${s.system?.comfyui_version ?? 'unknown version'}, ${Object.keys(s.devices ?? {}).length || '?'} device(s)`); }
  catch (e) { die(`endpoint unreachable: ${e.message}`); }
} else if (cmd === 'queue' || cmd === 'status' || cmd === 'fetch') {
  if (!dir) die(`${cmd} <project-dir>`);
  const tl = irOf(dir);
  tl.generation ??= { endpoint: ENDPOINT, items: [] };
  const G = tl.generation;

  if (cmd === 'queue') {
    const pend = G.items.filter(i => i.status === 'pending');
    if (!pend.length) { console.log('comfy: nothing pending'); process.exit(0); }
    // v5: generation is an ASSET-LOOP stage gated on the brief (a draft of
    // pre-production drives what to generate) - reviewed for real at the look gate.
    {
      let events = [];
      try {
        // the ledger is JSONL - one event per line, append-only (never a whole-file JSON doc)
        events = fs.readFileSync(path.resolve(dir, 'plan/json/gates.log.jsonl'), 'utf8')
          .split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
      } catch (e) { if (e.code !== 'ENOENT') die(`queue: ledger unreadable: ${e.message}`); }
      const brief = events.filter(e => e.event === 'approve' && e.stage === 'brief').at(-1);
      if (!brief) die(`queue: brief is not approved - generation needs a draft of pre-production to drive it (astalene gates ${dir} request brief)`, 2);
    }
    for (const it of pend) {
      const ep = it.endpoint ?? G.endpoint ?? ENDPOINT;
      const wf = fill(wfTemplate(it.workflow), it);
      const r = await api(ep, '/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: wf, client_id: 'astalene' }) });
      const j = await r.json();
      it.prompt_id = j.prompt_id; it.status = 'queued';
      console.log(`comfy: queued ${it.id} -> ${j.prompt_id} (seed ${it.seed})`);
    }
    fs.writeFileSync(path.resolve(dir, 'plan/json/timeline.json'), JSON.stringify(tl, null, 2) + '\n');
  }

  if (cmd === 'status') {
    let changed = 0;
    for (const it of G.items) {
      if (it.status !== 'queued' || !it.prompt_id) continue;
      const ep = it.endpoint ?? G.endpoint ?? ENDPOINT;
      const hist = await (await api(ep, '/history')).json();
      const h = hist[it.prompt_id];
      if (!h) continue;
      if (h.status?.completed) {
        // outputs vary by media type: images[], gifs/videos[] (VHS), audio[] — collect all file refs
        it.outputs = Object.values(h.outputs ?? {}).flatMap(o =>
          ['images', 'gifs', 'videos', 'audio'].flatMap(k => (o[k] ?? []).map(im => [im.subfolder, im.filename].filter(Boolean).join('/'))));
        it.kind = guessKind(it.outputs);
        it.status = 'done';
        changed++;
      } else if (h.status?.status_str === 'error') { it.status = 'failed'; changed++; }
    }
    fs.writeFileSync(path.resolve(dir, 'plan/json/timeline.json'), JSON.stringify(tl, null, 2) + '\n');
    console.log(`comfy: ${G.items.filter(i => i.status === 'done').length}/${G.items.length} done${changed ? `, ${changed} updated` : ''}`);
  }

  if (cmd === 'fetch') {
    const genDir = path.resolve(dir, 'assets', 'gen');
    fs.mkdirSync(genDir, { recursive: true });
    for (const it of G.items) {
      if (it.status !== 'done' || !it.outputs?.length) continue;
      if (it.out && !process.env.COMFY_REFETCH) continue; // already fetched
      const ep = it.endpoint ?? G.endpoint ?? ENDPOINT;
      for (const fn of it.outputs) {
        const sub = path.dirname(fn), name = path.basename(fn);
        let buf;
        try {
          const r = await api(ep, `/view?filename=${encodeURIComponent(name)}&subfolder=${encodeURIComponent(sub)}&type=output`);
          buf = Buffer.from(await r.arrayBuffer());
        } catch (e) { console.error(`comfy: skip ${it.id}/${name} - ${e.message.split('\n')[0]}`); continue; }
        // Save*-prefixed names carry the item id; fork outputs are generic (video.mp4)
        // and would collide across items - name those by item instead
        const dest = path.join(genDir, name.includes(it.id) ? name : `${it.id}${path.extname(name)}`);
        fs.writeFileSync(dest, buf);
        it.out = path.relative(dir, dest);
        console.log(`comfy: ${dest} (${(fs.statSync(dest).size / 1024).toFixed(0)} KB, ${it.kind ?? 'media'})`);
      }
    }
    fs.writeFileSync(path.resolve(dir, 'plan/json/timeline.json'), JSON.stringify(tl, null, 2) + '\n');
  }
}

