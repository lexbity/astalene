#!/usr/bin/env node
// Style pack render (S7, Q7): plan/style/{MOTION,brand}.json -> plan/style/MOTION.md.
//   node engine/style-render.mjs <project-dir>
// One-way JSON -> markdown; humans read MD, the linter reads JSON only. Hand edits
// to MOTION.md are lost on the next render. Deterministic: no timestamps, no paths.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CELLS = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'tone-cells.json'), 'utf8'));
const HOUSE = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'house-rules.json'), 'utf8'));

const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const esc = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head, rows) => `| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|\n` +
  rows.map(r => `| ${r.map(esc).join(' | ')} |`).join('\n') + '\n';

export function renderMotion(dir) {
  const p = path.resolve(dir);
  const styleDir = path.join(p, 'plan', 'style');
  const motion = read(path.join(styleDir, 'MOTION.json'));
  const brand = read(path.join(styleDir, 'brand.json'));
  const tone = motion.tone ?? CELLS.default;
  const cell = CELLS.cells[tone] ?? {};
  const merged = { ...cell, ...(motion.tone_overrides ?? {}) };
  const tl = fs.existsSync(path.join(p, 'plan/json/timeline.json')) ? read(path.join(p, 'plan/json/timeline.json')) : {};
  const name = tl.project ?? path.basename(p);
  const L = [];
  L.push(`# MOTION — ${name}`, '');
  L.push('> GENERATED from `plan/style/MOTION.json` + `plan/style/brand.json` by `astalene style render`.');
  L.push('> Edit the JSON, not this file. The style linter reads JSON only.', '');
  L.push(`Tone cell: **${tone}**${tone === 'custom' ? ' (custom: values come from `tone_overrides`)' : ''}.`, '');

  L.push('## Motion language', '');
  L.push(table(['Row', 'Choice', 'Source'], [
    ['Base unit', `${motion.base_unit_ms ?? merged.base_unit_ms ?? '—'} ms`, motion.base_unit_ms != null ? 'MOTION.json' : 'tone cell'],
    ['Easing vocabulary', (motion.easing_family ?? merged.easing_family ?? []).join(', ') || '—', motion.easing_family ? 'MOTION.json' : 'tone cell'],
    ['Enter policy', motion.enter_policy ?? merged.enter_policy ?? '—', motion.enter_policy ? 'MOTION.json' : 'tone cell'],
    ['Transition family', motion.transition_family ?? merged.transition_family ?? '—', motion.transition_family ? 'MOTION.json' : 'tone cell'],
    ['Stagger rhythm', `${motion.stagger_rhythm_ms ?? merged.stagger_rhythm_ms ?? '—'} ms`, motion.stagger_rhythm_ms != null ? 'MOTION.json' : 'tone cell'],
    ['Hold discipline', motion.hold_discipline ?? merged.hold_discipline ?? '—', motion.hold_discipline ? 'MOTION.json' : 'tone cell'],
    ['Overshoot budget', String(motion.overshoot_budget ?? merged.overshoot_budget ?? '—'), motion.overshoot_budget != null ? 'MOTION.json' : 'tone cell'],
    ['Damping floor', String(motion.damping_min ?? merged.damping_min ?? '—'), motion.damping_min != null ? 'MOTION.json' : 'tone cell'],
  ]), '');
  if (Object.keys(motion.tone_overrides ?? {}).length)
    L.push('Tone overrides: ' + Object.entries(motion.tone_overrides).map(([k, v]) => `\`${k}=${JSON.stringify(v)}\``).join(', ') + '.', '');

  L.push('## Easing vocabulary', '');
  L.push(table(['Family', 'Use'], (motion.easing_family ?? merged.easing_family ?? []).map((f, i) =>
    [f, i === 0 ? 'primary entrances + holds' : 'accent / hero moments'])) , '');

  L.push('## Palette', '');
  L.push(table(['Role', 'Swatch', 'Hex', 'Usage'], Object.entries(brand.palette ?? {}).map(([role, v]) =>
    [role, '`' + v.hex + '`', v.hex, v.usage ?? '—'])), '');

  L.push('## Type pair', '');
  const t = brand.type ?? {};
  L.push(table(['Slot', 'Family', 'Weight'], [
    ['Display', t.display ?? '—', String(t.display_weight ?? '—')],
    ['Data', t.data ?? '—', String(t.data_weight ?? '—')],
    ['Weight contrast', String(t.weight_contrast ?? (Number.isFinite(t.display_weight) && Number.isFinite(t.data_weight) ? Math.abs(t.display_weight - t.data_weight) : '—')), 'target >= 500'],
  ]), '');
  L.push('Voice: ' + (brand.voice ?? []).join(' · '), '');
  if ((brand.logos ?? []).length) L.push('Logos: ' + brand.logos.map(x => `\`${x}\``).join(', '), '');

  L.push('## Banned list', '');
  const banned = [
    ...(HOUSE.banned_defaults.map(d => `\`${d.rule}\` — ${d.fix}`)),
    ...(motion.banned_defaults ?? []).map(s => `\`project: ${s}\``),
    ...(brand.banned_visuals ?? []).map(s => `\`visual: ${s}\``),
  ];
  L.push(...(banned.length ? banned.map(s => '- ' + s) : ['- (none declared)']), '');

  L.push('## Waivers', '');
  if ((motion.waivers ?? []).length)
    L.push(table(['Rule', 'Reason'], motion.waivers.map(w => [w.rule, w.reason])), '');
  else L.push('None. Every house rule holds.', '');
  return L.join('\n');
}

function main() {
  const dir = process.argv.slice(2).find(a => !a.startsWith('--'));
  if (!dir) { console.error('style-render: usage: style-render.mjs <project-dir>'); return 2; }
  const styleDir = path.join(path.resolve(dir), 'plan', 'style');
  for (const f of ['MOTION.json', 'brand.json']) if (!fs.existsSync(path.join(styleDir, f))) {
    console.error(`style-render: missing style/${f} (run: astalene new <slug>)`); return 1;
  }
  const dest = path.join(styleDir, 'MOTION.md');
  fs.writeFileSync(dest, renderMotion(dir));
  console.log(`style render: ${dest}`);
  return 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
