#!/usr/bin/env python3
"""Local speech-to-text for recorded VO: whisper -> astalene words.json (S12).

Recordings are real speech (the platform has no TTS); this tool extracts the
word timings every downstream consumer already reads (cues.mjs, edit-resolve,
review-video sync substrates, filmcraft transcript.set). Backend: openai-whisper
(local, word_timestamps). Normalizer + script-drift check ported from
agent-video-toolkit tools/transcript.py + tools/captions.py (MIT). SRT grouping
follows skills/create/captions floors (<=42 chars x 2 lines, <=7 s, >=0.833 s).

  transcribe.py <audio.(wav|mp3|m4a|flac)> [--out words.json] [--script script.md]
                [--srt out.srt] [--model base] [--language en]
Default --out: <audio stem>.words.json (name recordings audio/<scene>.wav so the
default lands on the audio/<scene>.words.json contract).
Exit: 0 ok | 1 transcribe failure / drift > 2% | 2 usage.
"""
import argparse
import difflib
import json
import re
import sys

MAX_CHARS = 42      # captions pack: chars per line
MAX_CUE_S = 7.0     # max on-screen
MIN_CUE_S = 0.833   # min on-screen
MAX_DRIFT = 0.02    # speech-vs-script fail threshold (explainer rubric)


def normalize(result):
    """Whisper result dict -> flat [{text, start, end}]. Strict port of
    agent-video-toolkit transcript.segments(): segments ordered, word
    timestamps required (never invented), overlaps rejected."""
    segments = (result or {}).get('segments')
    if not isinstance(segments, list) or not segments:
        raise ValueError('transcript has no segments')
    words = []
    previous = -1.0
    for index, item in enumerate(segments):
        if not isinstance(item, dict) or not str(item.get('text', '')).strip():
            raise ValueError(f'segment {index} needs text')
        start = float(item.get('start', 0.0))
        if start < previous - 1e-6:
            raise ValueError('segments must be ordered by start')
        previous = start
        for word in item.get('words') or []:
            # WhisperX-style unaligned words carry no timestamps: refuse, don't invent
            if word.get('start') is None or word.get('end') is None:
                raise ValueError(f'segment {index} has unaligned words - re-run with word_timestamps')
            text = str(word.get('word', word.get('text', ''))).strip()
            if not text:
                continue
            left, right = float(word['start']), float(word['end'])
            if right < left:
                left, right = right, left
            words.append({'text': text, 'start': round(left, 4), 'end': round(right, 4)})
    if not words:
        raise ValueError('no word-level timestamps in transcript (word_timestamps required)')
    return words


def transcribe(path, model='base', language=None):
    try:
        import whisper
    except ImportError:
        print('transcribe: local ASR needs openai-whisper (pip install openai-whisper), '
              'or transcribe in filmcraft (sequence.transcribe) and export word timings', file=sys.stderr)
        return None
    engine = whisper.load_model(model)
    return engine.transcribe(str(path), word_timestamps=True, verbose=False, fp16=False,
                             language=language)


def _tokens(text):
    return re.sub(r"[^\w\s']", ' ', text.lower()).split()


def script_drift(words, script_text):
    """Speech-vs-script: token similarity between heard words and script
    (difflib ratio; 1.0 = identical, >2% drift fails per the explainer rubric)."""
    heard = _tokens(' '.join(w['text'] for w in words))
    script = _tokens(script_text)
    if not script:
        return 1.0, len(heard), 0
    return difflib.SequenceMatcher(a=script, b=heard).ratio(), len(heard), len(script)


def group_cues(words):
    """Greedy caption cues from word timings. While a cue is under the minimum
    duration it keeps pulling words (floors apply only once the cue is long
    enough to stand alone)."""
    cues, cur = [], []
    for w in words:
        cur.append(w)
        if cur[-1]['end'] - cur[0]['start'] < MIN_CUE_S:
            continue  # too short to stand alone - keep pulling
        span = cur[-1]['end'] - cur[0]['start']
        chars = len(' '.join(x['text'] for x in cur))
        pause = w['start'] - cur[-2]['end'] if len(cur) > 1 else 0.0
        if span > MAX_CUE_S or chars > MAX_CHARS or pause > 0.6:
            # undo the word that broke the floor, flush what came before
            cur.pop()
            if cur:
                cues.append(cur)
            cur = [w]
    if cur:
        cues.append(cur)
    return cues


def write_srt(path, cues):
    def fmt(t):
        ms = int(round(t * 1000))
        return f'{ms // 3600000:02d}:{ms // 60000:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}'

    lines = []
    for i, cue in enumerate(cues, 1):
        text = ' '.join(w['text'] for w in cue)
        if len(text) > MAX_CHARS:
            cut = text.rfind(' ', 0, (len(text) + 1) // 2 + 8)
            if cut > 12:
                text = text[:cut] + '\n' + text[cut + 1:]
        lines.append(f'{i}\n{fmt(cue[0]["start"])} --> {fmt(cue[-1]["end"])}\n{text}\n')
    with open(path, 'w') as f:
        f.write('\n'.join(lines))


def main(argv=None):
    ap = argparse.ArgumentParser(description='local STT: recording -> words.json (+ script drift check, SRT)')
    ap.add_argument('audio')
    ap.add_argument('--out', help='words.json path (default: <stem>.words.json)')
    ap.add_argument('--script', help='script.md to check speech against (>2%% drift = exit 1)')
    ap.add_argument('--srt', help='write grouped caption cues as SRT')
    ap.add_argument('--model', default='base')
    ap.add_argument('--language', default=None)
    args = ap.parse_args(argv)

    out = args.out or re.sub(r'\.(wav|mp3|m4a|flac|ogg)$', '', args.audio) + '.words.json'
    result = transcribe(args.audio, args.model, args.language)
    if result is None:
        return 1
    try:
        words = normalize(result)
    except ValueError as e:
        print(f'transcribe: {e}', file=sys.stderr)
        return 1
    with open(out, 'w') as f:
        json.dump({'words': words}, f, ensure_ascii=False)
    print(f'transcribe: {len(words)} words -> {out}')
    if args.srt:
        write_srt(args.srt, group_cues(words))
        print(f'transcribe: cues -> {args.srt}')
    if args.script:
        with open(args.script, encoding='utf-8') as f:
            sim, heard, script = script_drift(words, f.read())
        drift = 1 - sim
        print(f'transcribe: script drift {drift * 100:.1f}% ({heard} heard / {script} script tokens)')
        if drift > MAX_DRIFT:
            print('transcribe: FAIL - speech does not match the script (>2% drift). '
                  'Re-transcribe after any re-record, or fix the recording.', file=sys.stderr)
            return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
