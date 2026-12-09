#!/usr/bin/env node
// Convert ComfyUI UI-format exports (Save button: nodes/links graph) to API format
// ({id: {class_type, inputs}}) required by the /prompt endpoint.
//   node engine/comfy-convert.mjs <ui-export.json> [out.api.json]
// Handles SUBGRAPHS (definitions.subgraphs): instances expand to inner nodes with
// namespaced ids. Verified link conventions: top-level links are arrays
// [id, origin, slot, target, slot, type]; subgraph links are objects
// {id, origin_id, origin_slot, target_id, target_slot}; the input proxy is origin_id -10
// (origin_slot = exposed-input index), the output proxy is target_id -20
// (target_slot = exposed-output index); exposed outputs carry linkIds.
// Widget mapping uses the LIVE /object_info; frontend pseudo-widgets are skipped.
// Nodes absent from object_info (notes etc.) are skipped with a warning.
import fs from 'node:fs';

const ENDPOINT = process.env.COMFY_URL ?? 'http://127.0.0.1:8188';
const CONTROL_WORDS = new Set(['fixed', 'increment', 'randomize', 'decrement']);

const src = process.argv[2];
if (!src || !fs.existsSync(src)) { console.error('comfy-convert: usage: comfy-convert.mjs <ui-export.json> [out]'); process.exit(2); }
const dst = process.argv[3] ?? src.replace(/\.json$/, '.api.json');

const ui = JSON.parse(fs.readFileSync(src, 'utf8'));
if (!Array.isArray(ui.nodes)) { console.error('comfy-convert: not a UI-format export (no nodes array)'); process.exit(1); }
const subgraphs = ui.definitions?.subgraphs ?? [];
const sgById = new Map(subgraphs.map(sg => [sg.id, sg]));

const info = await (await fetch(`${ENDPOINT}/object_info`)).json();

// normalize links to objects: {id, origin_id, origin_slot, target_id, target_slot}
function normLinks(links) {
  return (links ?? []).map(l => Array.isArray(l)
    ? { id: l[0], origin_id: l[1], origin_slot: l[2], target_id: l[3], target_slot: l[4] }
    : l);
}

// widget-type inputs of a node class in definition order (link slots + pseudo widgets excluded)
function widgetInputs(type, node) {
  const def = info[type];
  if (!def) return [];
  const linkNames = new Set((node.inputs ?? []).map(i => i.name));
  const out = [];
  for (const g of [def.input?.required ?? {}, def.input?.optional ?? {}])
    for (const [name, spec] of Object.entries(g)) {
      if (linkNames.has(name) || /control_after_generate/i.test(name)) continue;
      const t0 = Array.isArray(spec) ? spec[0] : undefined;
      if (['INT', 'FLOAT', 'STRING', 'BOOLEAN'].includes(t0) || Array.isArray(spec)) out.push(name);
    }
  return out;
}

// Widget mapping: widget-typed def inputs each occupy a widgets_values slot (even when
// linked - the link wins, the value is discarded). Connection-typed inputs consume nothing.
function applyWidgets(entry, type, node) {
  const def = info[type];
  if (!def) return;
  const linked = new Set((node.inputs ?? []).filter(i => i.link != null).map(i => i.name));
  let wv = node.widgets_values ?? [];
  if (wv.length === 1 && Array.isArray(wv[0])) wv = wv[0];
  let vi = 0;
  for (const g of [def.input?.required ?? {}, def.input?.optional ?? {}])
    for (const [name, spec] of Object.entries(g)) {
      const t0 = Array.isArray(spec) ? spec[0] : undefined;
      // COMFY_DYNAMICCOMBO_V2/V3: [selected_key, ...chosen option's sub-widget values]
      // -> inputs[name]=key + inputs[name.sub]=value (flattened, per API convention)
      if (/^COMFY_DYNAMICCOMBO/.test(t0 ?? '')) {
        const key = vi < wv.length ? wv[vi++] : undefined;
        if (key === undefined) continue;
        entry.inputs[name] = key;
        const opt = (spec?.[1]?.options ?? []).find(o => o.key === key);
        for (const sub of [...Object.keys(opt?.inputs?.required ?? {}), ...Object.keys(opt?.inputs?.optional ?? {})]) {
          const full = `${name}.${sub}`;
          if (linked.has(full)) continue;
          const val = vi < wv.length ? wv[vi++] : undefined;
          if (val === undefined) break;
          entry.inputs[full] = val;
        }
        continue;
      }
      const isWidget = Array.isArray(t0) || ['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO'].includes(t0);
      if (!isWidget) continue;                                   // connection slot
      if (/control_after_generate/i.test(name)) { vi++; continue; }
      let val = vi < wv.length ? wv[vi++] : spec?.[1]?.default;  // hidden "advanced" widgets
      // the frontend injects control_after_generate values into widgets_values even when
      // the def omits the widget: a control word on a non-STRING widget means the real
      // value is the next slot
      if (CONTROL_WORDS.has(val) && t0 !== 'STRING') { val = wv[vi++] ?? val; }
      if (linked.has(name) || val === undefined) continue;         // link wins / nothing left
      entry.inputs[name] = val;
    }
}

const warnings = [];

function convertGraph(nodes, linksRaw, ns, outer) {
  const links = normLinks(linksRaw);
  const linkById = new Map(links.map(l => [String(l.id), l]));
  // cross-boundary: subgraph inner nodes may be fed by TOP-LEVEL links (not in sg.links);
  // resolve those against the parent level's links, prefixed with the parent namespace
  const outerNs = outer?.ns ?? '';
  const outerLinkById = new Map(Object.entries(outer?.linksById ?? {}));
  // PrimitiveNode values: frontend literal nodes are absent from object_info - inline
  // their widgets_values[0] into the consuming input instead of linking
  const nodesById = new Map(nodes.map(n => [String(n.id), n]));
  const primByLink = new Map();
  for (const node of nodes) for (const slot of node.inputs ?? []) {
    if (slot.link == null) continue;
    const l = linkById.get(String(slot.link));
    if (!l) continue;
    const origin = nodesById.get(String(l.origin_id));
    if (origin && !info[origin.type] && /primitive/i.test(origin.type))
      primByLink.set(String(slot.link), origin.widgets_values?.[0]);
  }
  const resolveLink = id => {
    if (primByLink.has(String(id))) return { value: primByLink.get(String(id)) };
    const inner = linkById.get(String(id));
    if (inner) return { origin: `${ns}${inner.origin_id}`, slot: inner.origin_slot };
    const ext = outerLinkById.get(String(id));
    if (ext) return { origin: `${outerNs}${ext.origin_id}`, slot: ext.origin_slot };
    return null;
  };
  const entries = {};
  const apiOf = new Map();          // original id -> apiId (plain nodes)
  const sgInst = new Map();         // original id -> sg def (subgraph instances)
  const instanceInputs = new Map(); // original id -> node.inputs

  for (const node of nodes) {
    if (sgById.has(node.type)) { sgInst.set(String(node.id), sgById.get(node.type)); instanceInputs.set(String(node.id), node.inputs ?? []); continue; }
    if (!info[node.type]) { warnings.push(`skipped ${node.type} (node ${node.id}) - not in object_info`); continue; }
    const apiId = `${ns}${node.id}`;
    const entry = { class_type: node.type, inputs: {}, _meta: { title: node.title ?? node.type } };
    for (const slot of node.inputs ?? []) {
      if (slot.link == null) continue;
      const l = resolveLink(slot.link);
      if (!l) continue;
      if (l.value !== undefined) entry.inputs[slot.name] = l.value;      // inlined PrimitiveNode
      else entry.inputs[slot.name] = [l.origin, l.slot];
    }
    applyWidgets(entry, node.type, node);
    entries[apiId] = entry;
    apiOf.set(String(node.id), apiId);
  }

  for (const node of nodes) {
    if (!sgInst.has(String(node.id))) continue;
    const sg = sgInst.get(String(node.id));
    const innerNs = `${ns}${node.id}_`;
    // parent's own link map (normalized, prefixed) becomes the child's OUTER context
    const parentLinksById = Object.fromEntries(links.map(l => [String(l.id), { origin_id: l.origin_id, origin_slot: l.origin_slot }]));
    const inner = convertGraph(sg.nodes ?? [], sg.links, innerNs, { ns, linksById: parentLinksById });
    const instInputs = instanceInputs.get(String(node.id));
    let wv = node.widgets_values ?? [];
    if (wv.length === 1 && Array.isArray(wv[0])) wv = wv[0];

    for (const [innerApiId, entry] of Object.entries(inner.entries)) {
      for (const [iname, ref] of Object.entries(entry.inputs)) {
        if (!Array.isArray(ref)) continue;
        const [fromId, fromSlot] = ref;
        const raw = String(fromId).startsWith(innerNs) ? String(fromId).slice(innerNs.length) : String(fromId);
        if (raw === '-10') {
          // exposed input: prefer an outer link on the instance port, else the instance widget value
          const idx = Number(fromSlot);
          const def = (sg.inputs ?? [])[idx] ?? {};
          const instPort = instInputs.find(i => i.name === def.name && i.link != null);
          const outerLink = instPort ? ui.links.find(l => l[0] === instPort.link) : undefined;
          if (outerLink) entry.inputs[iname] = [`${outer.ns}${outerLink[1]}`, outerLink[2]];
          else entry.inputs[iname] = wv[idx] ?? '';
        } else if (raw === '-20') {
          delete entry.inputs[iname];
        } else {
          entry.inputs[iname] = [inner.resolve(raw), fromSlot];
        }
      }
      entries[innerApiId] = entry;
    }
    apiOf.set(String(node.id), `${ns}${node.id}`);
  }

  // resolve outer references INTO subgraph instances: [instanceApiId, slot] -> internal producer
  // also: top-level links may target INNER nodes directly (cross-boundary) - resolve those too
  const innerIds = new Set();
  for (const sg of sgInst.values()) for (const n of sg.nodes ?? []) innerIds.add(Number(n.id));
  const topLinksByTarget = new Map();
  for (const l of normLinks(ui.links)) topLinksByTarget.set(l.target_id, l);
  for (const e of Object.values(entries)) {
    for (const [iname, ref] of Object.entries(e.inputs)) {
      if (!Array.isArray(ref)) continue;
      const [fromId, fromSlot] = ref;
      const instId = String(fromId).startsWith(ns) ? String(fromId).slice(ns.length) : null;
      const sg = instId && sgInst.has(instId) ? sgInst.get(instId) : null;
      if (sg) {
        const outDef = (sg.outputs ?? [])[Number(fromSlot)] ?? {};
        const ids = outDef.linkIds ?? (outDef.link != null ? [outDef.link] : []);
        const l = normLinks(sg.links).find(l => ids.includes(l.id));
        if (l) e.inputs[iname] = [`${ns}${instId}_${l.origin_id}`, l.origin_slot];
        else warnings.push(`unresolved: '${iname}' <- ${fromId} slot ${fromSlot} (no internal feed)`);
        continue;
      }
      const numId = Number(String(fromId).replace(/^\D+/, ''));
      if (innerIds.has(numId) && topLinksByTarget.has(numId)) {
        const l = topLinksByTarget.get(numId);
        e.inputs[iname] = [`${ns}${l.origin_id}`, l.origin_slot];
      }
    }
  }
  return { entries, resolve: id => apiOf.get(String(id)) ?? `${ns}${id}` };
}

const g = convertGraph(ui.nodes, ui.links, '', { ns: '' });
const api = {};
for (const [id, entry] of Object.entries(g.entries)) {
  delete entry._unresolved;
  api[id] = entry;
}
fs.writeFileSync(dst, JSON.stringify(api, null, 1));
console.log(`comfy-convert: ${dst} (${Object.keys(api).length} nodes)`);
for (const w of warnings) console.log(`  warn  ${w}`);
