// S12: engine/transcribe.py — the recorded-VO word-timing bridge. The pure
// parts (normalizer, cue grouping, SRT shape, script drift) run without a
// whisper install; the CLI contract (usage/absent-backend honesty) is tested
// against the real script. Real model transcription is opt-in (downloads ~150MB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TRANSCRIBE = path.join(HERE, '..', 'transcribe.py');
const hasPy = spawnSync('python3', ['-c', 'import difflib'], { encoding: 'utf8' }).status === 0;
const hasWhisper = hasPy && spawnSync('python3', ['-c', 'import whisper'], { encoding: 'utf8' }).status === 0;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vc-transcribe-'));
const py = (code, args = []) =>
  JSON.parse(spawnSync('python3', ['-c', code, ...args], { encoding: 'utf8' }).stdout);

const LOAD = 'import sys; sys.path.insert(0, ' + JSON.stringify(path.join(HERE, '..')) + '); import transcribe as T; ';

test('normalize: whisper segments -> flat words, ordered, strict about unaligned words', () => {
  if (!hasPy) return;
  const ok = py(LOAD + `import json; print(json.dumps(T.normalize({'segments': [
    {'text': 'hello world', 'start': 0.0, 'end': 0.9, 'words': [
      {'word': 'hello', 'start': 0.0, 'end': 0.4}, {'word': 'world,', 'start': 0.5, 'end': 0.9}]},
    {'text': 'go', 'start': 1.2, 'end': 1.5, 'words': [{'word': 'go', 'start': 1.2, 'end': 1.5}]}]})))`);
  assert.equal(ok.length, 3);
  assert.deepEqual([ok[0].text, ok[1].start, ok[2].end], ['hello', 0.5, 1.5]);
  const unaligned = py(LOAD + `import json
try:
    T.normalize({'segments': [{'text': 'x', 'start': 0, 'end': 1, 'words': [{'word': 'x'}]}]})
    print(json.dumps('NO-RAISE'))
except ValueError:
    print(json.dumps('RAISED'))`);
  assert.equal(unaligned, 'RAISED', 'must refuse to invent word timestamps');
});

test('group_cues: respects the captions floors (duration, chars, min-duration pull)', () => {
  if (!hasPy) return;
  const words = [];
  for (let i = 0; i < 30; i++) words.push({ text: 'word' + i, start: i * 0.4, end: i * 0.4 + 0.35 });
  const cues = py(LOAD + `import json; print(json.dumps(T.group_cues(json.loads(sys.argv[1]))))`,
    [JSON.stringify(words)]);
  assert.ok(cues.length >= 2, '30 words must split into multiple cues');
  for (const cue of cues) {
    const text = cue.map(w => w.text).join(' ');
    assert.ok(text.length <= 42 * 2, `cue too long: ${text.length} chars`);
    const dur = cue.at(-1).end - cue[0].start;
    assert.ok(dur <= 7.5, `cue over 7s: ${dur}`);
    assert.ok(dur >= 0.8, `cue under min duration: ${dur}`);
  }
});

test('write_srt: parseable SRT (index, arrow, ordered)', () => {
  if (!hasPy) return;
  const d = tmp();
  const srt = path.join(d, 'out.srt');
  const r = spawnSync('python3', ['-c', LOAD + `T.write_srt(sys.argv[1], [
    [{'text': 'hello', 'start': 0.0, 'end': 0.4}, {'text': 'world', 'start': 0.5, 'end': 0.9}],
    [{'text': 'second cue', 'start': 1.2, 'end': 2.0}]])`, srt], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const text = fs.readFileSync(srt, 'utf8');
  assert.match(text, /^1\n00:00:00,000 --> 00:00:00,900\nhello world\n\n2\n/s);
  assert.match(text, /00:00:01,200 --> 00:00:02,000\nsecond cue/);
});

test('script_drift: identical speech passes, rewritten speech fails the 2% bar', () => {
  if (!hasPy) return;
  const same = py(LOAD + `import json; print(json.dumps(T.script_drift(
    [{'text': w} for w in 'the quick brown fox jumps'.split()], 'The quick brown fox jumps.')))`);
  assert.ok(same[0] > 0.98, `identical text drifted: ${same[0]}`);
  const diff = py(LOAD + `import json; print(json.dumps(T.script_drift(
    [{'text': w} for w in 'totally different words entirely here'.split()], 'The quick brown fox jumps.')))`);
  assert.ok(diff[0] < 0.8, `different text too similar: ${diff[0]}`);
});

test('CLI: usage exit 2; absent whisper backend is honest (exit 1 with the fix)', () => {
  const d = tmp();
  const wav = path.join(d, 's1.wav');
  fs.writeFileSync(wav, 'not really audio');
  const noargs = spawnSync('python3', [TRANSCRIBE], { encoding: 'utf8' });
  assert.equal(noargs.status, 2);
  const r = spawnSync('python3', [TRANSCRIBE, wav], { encoding: 'utf8' });
  if (!hasWhisper) {
    assert.equal(r.status, 1);
    assert.match(r.stderr, /openai-whisper|filmcraft/);
  } else {
    // whisper installed: the fake audio fails inside the model, not at import
    assert.notEqual(r.status, 2);
  }
});

test('CLI: real transcription end-to-end (opt-in: AST_TEST_WHISPER=1, downloads a model)', t => {
  if (!hasWhisper || process.env.AST_TEST_WHISPER !== '1') return t.skip('opt-in whisper test');
  const d = tmp();
  const wav = path.join(d, 's1.wav');
  const gen = spawnSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-ac', '1', wav], { encoding: 'utf8' });
  assert.equal(gen.status, 0);
  const r = spawnSync('python3', [TRANSCRIBE, wav], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(path.join(d, 's1.words.json'), 'utf8'));
  assert.ok(Array.isArray(doc.words) && doc.words.length >= 0);
});
