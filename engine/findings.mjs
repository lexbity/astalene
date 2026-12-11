// Findings standard v1 (schemas/findings.schema.json). One shape for every
// instrument: {code, severity, message, fix, at?, evidence?} inside an envelope
// {tool, project?, at?, findings}. Human text and --json share ONE finding list;
// --json is opt-in so old text output (and the scripts that read it) survives.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';

const SCHEMA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'schemas', 'findings.schema.json');
export const findingsSchema = JSON.parse(fs.readFileSync(SCHEMA, 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(findingsSchema);

export const finding = (code, severity, message, fix, extra = {}) => ({ code, severity, message, fix, ...extra });
export const exitCode = findings => findings.some(f => f.severity === 'error') ? 1 : 0;

// Canonical JSON: sorted keys, parsed numbers, undefined keys dropped. Used for
// staleness compares (board-import, later cues/edit check) where key order and
// 3 vs 3.0 must not look like drift. Deterministic; no timestamps inside values.
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort()
    .filter(k => value[k] !== undefined)
    .map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

// Envelope `project` for instruments that receive a file, not a project dir:
// walk up to the nearest timeline.json and read its declared project name.
export function projectFromPath(file) {
  let d = path.dirname(path.resolve(file));
  for (;;) {
    const p = path.join(d, 'plan/json/timeline.json');
    if (fs.existsSync(p)) {
      try { const tl = JSON.parse(fs.readFileSync(p, 'utf8')); if (tl.project) return String(tl.project); } catch { /* fall through */ }
    }
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return path.basename(path.dirname(path.resolve(file)));
}

// ajv cannot express "fix is non-empty iff severity >= warn"; enforce it here
// (the schema already requires fix with minLength 1 for every finding).
export function validateEnvelope(obj) {
  const ok = validate(obj);
  const errors = (validate.errors ?? []).map(e => `${e.instancePath || '/'} ${e.message}`);
  if (ok) for (const [i, f] of (obj?.findings ?? []).entries())
    if ((f.severity === 'warn' || f.severity === 'error') && !String(f.fix ?? '').trim())
      errors.push(`/findings/${i}/fix must be non-empty for ${f.severity}`);
  return { ok: ok && errors.length === 0, errors };
}

// emit: json -> envelope on stdout; else aligned text "SEV code message -> fix".
// Both paths render the same list; an instrument's historical text lines are
// preserved by the instrument itself, with [code] tags appended from this list.
export function emit(tool, project, findings, { json = false, at = new Date().toISOString(), stream = process.stdout, extra = {} } = {}) {
  const envelope = { tool, at, ...(project ? { project } : {}), ...extra, findings };
  if (json) stream.write(JSON.stringify(envelope, null, 2) + '\n');
  else for (const f of findings)
    stream.write(`${String(f.severity).padEnd(5)} ${f.code} ${f.message} → ${f.fix}\n`);
  return envelope;
}
