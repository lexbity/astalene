#!/usr/bin/env node
// Spec gate for a rendered file: codec, pixel format, resolution, fps, duration tolerance,
// faststart (moov before mdat), audio presence, integrated loudness (EBU R128).
//   node engine/probe.mjs <video.mp4> [--expect width:1920 height:1080 fps:30 dur:10 audio:yes lufs:-14]
// Exit 1 on any failed expectation. Prints a JSON report.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('probe: usage: probe.mjs <video> [--expect k:v ...]'); process.exit(2); }
const expect = {};
for (let i = 3; i < process.argv.length; i++) if (process.argv[i] === '--expect') for (const kv of process.argv[++i].split(',')) { const [k, v] = kv.split(':'); expect[k] = v; }

const ff = (args) => JSON.parse(spawnSync(args[0], args.slice(1), { encoding: 'utf8' }).stdout);
const mj = ff(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
const v = mj.streams.find(s => s.codec_type === 'video'), a = mj.streams.find(s => s.codec_type === 'audio');
const fps = v.avg_frame_rate.includes('/') ? +v.avg_frame_rate.split('/')[0] / +v.avg_frame_rate.split('/')[1] : +v.avg_frame_rate;
const dur = +mj.format.duration;

// faststart: moov atom must appear before mdat in the first 1 MB
const head = fs.readFileSync(file).subarray(0, 1 << 20);
const moov = head.indexOf(Buffer.from('moov')), mdat = head.indexOf(Buffer.from('mdat'));
const faststart = moov >= 0 && (mdat < 0 || moov < mdat);

// loudness (integrated LUFS + peak); take the LAST values - ebur128 prints live
// per-window lines during the run and the final summary at the end. ffmpeg builds
// summarize the peak in dBTP (true peak) or dBFS (sample peak) depending on version;
// both are the headroom number the doctrine cares about.
let lufs = null, tp = null;
if (a) {
  const r = spawnSync('ffmpeg', ['-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  const Is = [...r.stderr.matchAll(/I:\s*(-?[\d.]+)\s*LUFS/g)];
  const Ps = [...r.stderr.matchAll(/Peak:\s*(-?[\d.]+)\s*dB(TP|FS)/g)];
  if (Is.length) lufs = +Is[Is.length - 1][1];
  if (Ps.length) tp = +Ps[Ps.length - 1][1];
}

const report = {
  file, codec: v?.codec_name, pix_fmt: v?.pix_fmt, width: v?.width, height: v?.height,
  fps: +fps.toFixed(3), duration: +dur.toFixed(3), frames: v?.nb_frames,
  color_space: v?.color_space || null, color_primaries: v?.color_primaries || null, color_trc: v?.color_trc || null,
  faststart, audio: !!a, audio_codec: a?.codec_name || null, lufs, true_peak: tp,
};
const fails = [];
const eq = (k, got, want, tol = 0) => { if (want === undefined || want === null) return; const w = isNaN(+want) ? want : +want; if (typeof w === 'number' ? Math.abs(got - w) > tol : got !== w) fails.push(`${k}: got ${got}, want ${w}`); };
eq('codec', report.codec, expect.codec ?? 'h264');
eq('pix_fmt', report.pix_fmt, expect.pix_fmt ?? 'yuv420p');
eq('width', report.width, expect.width);
eq('height', report.height, expect.height);
eq('fps', report.fps, expect.fps, 0.02);
if (expect.dur !== undefined) eq('duration', report.duration, +expect.dur, 1.5 / report.fps + 0.05);
if (expect.audio !== undefined) eq('audio', report.audio, expect.audio !== 'no');
if (expect.lufs !== undefined && lufs !== null) eq('lufs', lufs, +expect.lufs, 2);
if (expect.faststart === 'yes' && !faststart) fails.push('faststart: moov not before mdat');

console.log(JSON.stringify(report, null, 2));
if (fails.length) { console.error('probe FAILED:\n  ' + fails.join('\n  ')); process.exit(1); }
console.log(`probe OK (${file})`);
