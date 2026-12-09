// Shared findings-envelope assertion helper (NFR-9): every instrument's --json
// output goes through this so a schema regression shows up as a test failure.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { validateEnvelope } from '../findings.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'findings.schema.json'), 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(schema);

export function assertEnvelope(stdout, label = 'envelope') {
  let env;
  try { env = JSON.parse(stdout); }
  catch (e) { assert.fail(`${label}: stdout is not one JSON document: ${e.message}\n${String(stdout).slice(0, 400)}`); }
  assert.equal(validate(env), true, `${label}: schema: ${JSON.stringify(validate.errors)}`);
  const v = validateEnvelope(env);
  assert.equal(v.ok, true, `${label}: semantic: ${v.errors.join('; ')}`);
  assert.ok(Array.isArray(env.findings), `${label}: findings must be an array`);
  return env;
}

export const codesOf = env => env.findings.map(f => f.code);
export const hasCode = (env, code, severity) => env.findings.some(f => f.code === code && (!severity || f.severity === severity));
export const ROOT_DIR = ROOT;
