// findings.mjs: envelope schema acceptance/rejection, canonicalJson, exitCode,
// and the single-source emit contract (json + text share one finding list).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { finding, emit, exitCode, canonicalJson, validateEnvelope, projectFromPath } from '../findings.mjs';
import { assertEnvelope, ROOT_DIR } from './helpers.mjs';

const F = [
  finding('probe.width', 'error', 'width: got 128, want 1920', 're-render at IR width', { at: '0', evidence: { got: 128 } }),
  finding('motion.low-window', 'warn', 'LOW window', 'name the hold in board intent', { at: '1.5' }),
  finding('status.gate', 'info', 'brief: pending', 'see gates status'),
];
const env = (findings = F) => ({ tool: 'probe', project: 'p', at: '2026-01-01T00:00:00Z', findings });

test('validateEnvelope accepts a well-formed envelope', () => {
  const v = validateEnvelope(env());
  assert.deepEqual(v, { ok: true, errors: [] });
});

test('validateEnvelope rejects bad code pattern, bad severity, missing/bad fix and bad tool', () => {
  const bad = (label, obj) => assert.equal(validateEnvelope(obj).ok, false, label);
  bad('uppercase code', env([finding('BAD.Code', 'warn', 'm', 'fix')]));
  bad('code without namespace', env([finding('nodot', 'warn', 'm', 'fix')]));
  bad('bad severity', env([finding('probe.x', 'critical', 'm', 'fix')]));
  bad('missing fix', env([{ code: 'probe.x', severity: 'warn', message: 'm' }]));
  bad('empty fix', env([finding('probe.x', 'warn', 'm', '')]));
  bad('empty message', env([finding('probe.x', 'warn', '', 'fix')]));
  bad('whitespace-only fix on warn', env([finding('probe.x', 'warn', 'm', '   ')]));
  bad('bad tool pattern', { tool: 'Probe!', findings: [] });
  bad('findings not an array', { tool: 'probe', findings: 'nope' });
});

test('validateEnvelope: info findings may carry an empty fix semantically only (schema still requires one)', () => {
  // ajv requires fix with minLength 1 for ALL severities; document that here.
  assert.equal(validateEnvelope(env([finding('status.gate', 'info', 'm', '')])).ok, false);
  assert.equal(validateEnvelope(env([finding('status.gate', 'info', 'm', 'none')])).ok, true);
});

test('canonicalJson: key order, number spelling and undefined keys do not change the value', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: 3 } }), canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
  assert.equal(canonicalJson({ t: 3 }), canonicalJson({ t: 3.0 })); // parsed numbers
  assert.equal(canonicalJson({ a: 1, b: undefined }), canonicalJson({ a: 1 }));
  assert.equal(canonicalJson([{ x: 1 }, { y: 2 }]), '[{"x":1},{"y":2}]');
  assert.notEqual(canonicalJson({ a: 1 }), canonicalJson({ a: 2 })); // falsifiable
  assert.equal(canonicalJson(null), 'null');
});

test('exitCode: 1 iff any error, regardless of warn/info', () => {
  assert.equal(exitCode([]), 0);
  assert.equal(exitCode([finding('x.y', 'info', 'm', 'f')]), 0);
  assert.equal(exitCode([finding('x.y', 'warn', 'm', 'f')]), 0);
  assert.equal(exitCode([finding('x.y', 'error', 'm', 'f'), finding('x.z', 'info', 'm', 'f')]), 1);
});

test('emit: --json and text render the SAME finding list; text carries [code] and fix', () => {
  const stream = () => ({ buf: '', write(s) { this.buf += s; } });
  const sj = stream(), st = stream();
  emit('probe', 'p', F, { json: true, at: 'T', stream: sj });
  emit('probe', 'p', F, { json: false, at: 'T', stream: st });
  const e = assertEnvelope(sj.buf, 'emit --json');
  assert.equal(e.tool, 'probe');
  assert.equal(e.project, 'p');
  assert.equal(e.at, 'T');
  assert.deepEqual(e.findings, F);
  for (const f of F) {
    assert.match(st.buf, new RegExp(f.code.replaceAll('.', '\\.')));
    assert.match(st.buf, /→/);
  }
  assert.match(st.buf, /error probe\.width width: got 128, want 1920 → re-render at IR width/);
});

test('projectFromPath: walks up to the nearest timeline.json project name', () => {
  assert.equal(projectFromPath(path.join(ROOT_DIR, 'examples/fixture/finish/video.mp4')), 'fixture');
  assert.equal(projectFromPath(path.join(ROOT_DIR, 'examples/fixture-hf/out/video.mp4')), 'fixture-hf');
});
