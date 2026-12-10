#!/usr/bin/env node
// Spec gate for a rendered file: codec, pixel format, resolution, fps, duration,
// faststart (moov before mdat), audio presence, integrated loudness (EBU R128).
//   node engine/probe.mjs <video.mp4> [--expect <grammar>] [--json]
// Expect grammar (comma or space separated, repeatable --expect):
//   width:1920 height:1080 fps:30 dur:6±0.1 audio:yes lufs:-14±1 faststart:yes
//   values: num | num±tol | yes|no | text (codec/pix_fmt only)
// Unknown keys and malformed values fail LOUD (probe.unknown-expect /
// probe.bad-expect) - an operator typo must never silently skip a check.
// Defaults floor: h264 + yuv420p even with no --expect. Exit 1 iff any error.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ffprobeJSON, sh } from './ff.mjs';
import { emit, exitCode, finding, projectFromPath } from './findings.mjs';

const NUM_KEYS = new Set(['width', 'height', 'fps', 'dur', 'lufs']);
const BOOL_KEYS = new Set(['audio', 'faststart']);
const TEXT_KEYS = new Set(['codec', 'pix_fmt']);
export const EXPECT_KEYS = [...NUM_KEYS, ...BOOL_KEYS, ...TEXT_KEYS];

// parseExpect(str) -> [{key, op, value, tol}]; op: num|bool|text|unknown|bad
export function parseExpect(str) {
  return String(str).split(/[\s,]+/).filter(Boolean).map(tok => {
    const i = tok.indexOf(':');
    if (i < 0) return { key: tok, op: 'bad', value: null, tol: null };
    const key = tok.slice(0, i), raw = tok.slice(i + 1);
    if (!EXPECT_KEYS.includes(key)) return { key, op: 'unknown', value: raw, tol: null };
    if (/^(yes|no)$/i.test(raw)) {
      if (!BOOL_KEYS.has(key)) return { key, op: 'bad', value: raw, tol: null };
      return { key, op: 'bool', value: raw.toLowerCase() === 'yes', tol: null };
    }
    const m = raw.match(/^(-?\d+(?:\.\d+)?)\s*(?:±|\+\/-|\+~)\s*(\d+(?:\.\d+)?)$/);
    if (m) {
      if (!NUM_KEYS.has(key)) return { key, op: 'bad', value: raw, tol: null };
      return { key, op: 'num', value: +m[1], tol: +m[2] };
    }
    if (/^-?\d+(?:\.\d+)?$/.test(raw)) {
      if (!NUM_KEYS.has(key)) return { key, op: 'bad', value: raw, tol: null };
      return { key, op: 'num', value: +raw, tol: null };
    }
    if (TEXT_KEYS.has(key) && raw.length) return { key, op: 'text', value: raw, tol: null };
    return { key, op: 'bad', value: raw, tol: null };
  });
}

export function main(argv = process.argv.slice(2), stream = process.stdout) {
  const json = argv.includes('--json');
  const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] === '--expect'));
  const file = pos[0];
  if (!file || !fs.existsSync(file)) { console.error('probe: usage: probe.mjs <video> [--expect k:v ...] [--json]'); return 2; }

  const specs = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--expect') specs.push(...parseExpect(argv[++i] ?? ''));
    else if (!argv[i].startsWith('--') && /^[a-z_]+:/.test(argv[i])) specs.push(...parseExpect(argv[i]));
  }

  const mj = ffprobeJSON(file);
  const v = mj.streams?.find(s => s.codec_type === 'video'), a = mj.streams?.find(s => s.codec_type === 'audio');
  const fps = v?.avg_frame_rate?.includes('/')
    ? +v.avg_frame_rate.split('/')[0] / +v.avg_frame_rate.split('/')[1] : +(v?.avg_frame_rate ?? 0);
  const dur = +mj.format?.duration;

  // faststart: moov atom must appear before mdat in the first 1 MB
  const head = fs.readFileSync(file).subarray(0, 1 << 20);
  const moov = head.indexOf(Buffer.from('moov')), mdat = head.indexOf(Buffer.from('mdat'));
  const faststart = moov >= 0 && (mdat < 0 || moov < mdat);

  const loud = a ? (() => {
    const r = sh('ffmpeg', ['-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
    const Is = [...r.stderr.matchAll(/I:\s*(-?[\d.]+)\s*LUFS/g)];
    const Ps = [...r.stderr.matchAll(/Peak:\s*(-?[\d.]+)\s*dB(TP|FS)/g)];
    return { lufs: Is.length ? +Is.at(-1)[1] : null, tp: Ps.length ? +Ps.at(-1)[1] : null };
  })() : { lufs: null, tp: null };

  const report = {
    file, codec: v?.codec_name, pix_fmt: v?.pix_fmt, width: v?.width, height: v?.height,
    fps: +fps.toFixed(3), duration: +dur.toFixed(3), frames: v?.nb_frames,
    color_space: v?.color_space || null, color_primaries: v?.color_primaries || null, color_trc: v?.color_trc || null,
    faststart, audio: !!a, audio_codec: a?.codec_name || null, lufs: loud.lufs, true_peak: loud.tp,
  };

  const findings = [];
  const FIX = {
    codec: 're-encode with libx264 (seek-render uses -c:v libx264)',
    pix_fmt: 're-encode with -pix_fmt yuv420p (BT.709 delivery floor)',
    width: 're-render at the IR format.width (seek-render --width)',
    height: 're-render at the IR format.height (seek-render --height)',
    fps: 're-render with --fps / IR format.fps; check avg_frame_rate',
    dur: 'check window.DURATION / --duration against the board out-times',
    audio: 'mux the mastered wav (engine/mix-audio.py) with --audio',
    lufs: 're-master with mix-audio.py two-pass loudnorm to -14 LUFS',
    faststart: 're-master with seek-render --subframes 4 (movflags +faststart)',
  };
  const CODES = {
    codec: 'probe.codec', pix_fmt: 'probe.pixfmt', width: 'probe.width', height: 'probe.height',
    fps: 'probe.fps', dur: 'probe.duration', audio: 'probe.audio', lufs: 'probe.loudness',
    faststart: 'probe.faststart',
  };
  const err = (code, message, fix, extra = {}) => findings.push(finding(code, 'error', message, fix, extra));
  const eq = (key, got, want, tol) => {
    if (want === undefined || want === null || got === undefined || got === null) return;
    const close = typeof want === 'number' && typeof got === 'number'
      ? Math.abs(got - want) <= tol : got === want;
    if (!close) err(CODES[key], `${key}: got ${got}, want ${want}`, FIX[key], { evidence: { got, want, tol } });
  };

  // parse errors first: fail loud on operator typos, before any measurement check
  for (const s of specs) {
    if (s.op === 'unknown') err('probe.unknown-expect', `unknown expectation key '${s.key}'`, `use one of: ${EXPECT_KEYS.join(', ')}`);
    else if (s.op === 'bad') err('probe.bad-expect', `bad expectation '${s.key}:${s.value ?? ''}'`, `value must be num, num±tol, yes|no${TEXT_KEYS.has(s.key) ? ', or a codec/pix_fmt name' : ''}`);
  }
  const exp = new Map(specs.filter(s => s.op !== 'unknown' && s.op !== 'bad').map(s => [s.key, s]));

  // the floor holds even when the operator names nothing (historical defaults)
  eq('codec', report.codec, exp.get('codec')?.value ?? 'h264', 0);
  eq('pix_fmt', report.pix_fmt, exp.get('pix_fmt')?.value ?? 'yuv420p', 0);
  // a floor breach gets its own code so a packet can name the delivery-floor class
  if (!exp.has('codec')) for (const f of findings) if (f.code === 'probe.codec') f.code = 'probe.floor-h264';
  if (!exp.has('pix_fmt')) for (const f of findings) if (f.code === 'probe.pixfmt') f.code = 'probe.floor-yuv420p';
  eq('width', report.width, exp.get('width')?.value, 0);
  eq('height', report.height, exp.get('height')?.value, 0);
  eq('fps', report.fps, exp.get('fps')?.value, exp.get('fps')?.tol ?? 0.02);
  eq('dur', report.duration, exp.get('dur')?.value, exp.get('dur')?.tol ?? 1.5 / (report.fps || 30) + 0.05);
  eq('audio', report.audio, exp.get('audio')?.value, 0);
  eq('lufs', report.lufs, exp.get('lufs')?.value, exp.get('lufs')?.tol ?? 2);
  // a loudness expectation on an audio-less master is unmeasurable, never a pass
  if (exp.has('lufs') && !report.audio)
    err('probe.loudness', 'lufs expectation but the master has no audio stream - loudness is unmeasurable',
      FIX.audio, { evidence: { audio: false } });
  if (exp.get('faststart')?.value === true && !faststart)
    err('probe.faststart', 'faststart: moov not before mdat', FIX.faststart, { evidence: { moov_offset: moov } });
  if (exp.get('faststart')?.value === false && faststart)
    err('probe.faststart', 'faststart: moov IS before mdat, want faststart:no', FIX.faststart, { evidence: { moov_offset: moov } });

  if (json) emit('probe', projectFromPath(file), findings, { json: true, stream, extra: { report } });
  else {
    console.log(JSON.stringify(report, null, 2));
    const errs = findings.filter(f => f.severity === 'error');
    if (errs.length) console.error('probe FAILED:\n  ' + errs.map(f => `${f.message} [${f.code}]`).join('\n  '));
    else console.log(`probe OK (${file})`);
  }
  return exitCode(findings);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main();
