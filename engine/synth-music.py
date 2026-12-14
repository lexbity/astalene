#!/usr/bin/env python3
"""Local music/SFX synthesizer - the videocraft audio floor (no cloud, no keys).
numpy only. Deterministic per seed. Writes 48 kHz stereo wav, pre-normalized to
-20 dBFS; the mux pass (loudnorm) owns final loudness.

  python3 engine/synth-music.py --out audio.wav [--seed 7] [--bpm 96] [--bars 8]
      [--key Am] [--style pad|pulse|ambient|piano] [--sfx "1.2:pop,3.4:riser"]
      [--accents "8.5,9.5,10.5"]

Styles: pad (soft chords + kick + hats), pulse (driving eighth-note bass + kick/hat),
ambient (pad only, no drums), piano (classic solo piano - RH broken chords, LH root/fifth,
no drums; the final bar resolves to the tonic). --accents lands low block chords at the
given seconds (gate stamps, collapse hits) - on the beat grid they are machine-verifiable.
SFX: pop, chime, riser placed at given seconds."""
import argparse, math, wave
import numpy as np

SR = 48000

def note_hz(name):
    names = {'C':0,'C#':1,'Db':1,'D':2,'D#':3,'Eb':3,'E':4,'F':5,'F#':6,'Gb':6,
             'G':7,'G#':8,'Ab':8,'A':9,'A#':10,'Bb':10,'B':11}
    n, octv = names[name[:-1]], int(name[-1])
    return 440.0 * 2 ** ((n - 9) / 12 + (octv - 4))

def chord(root_minor, root_hz):
    third = 3 if root_minor else 4
    return [root_hz, root_hz * 2 ** (third / 12), root_hz * 2 ** (7 / 12), root_hz * 2]

def pad(freqs, dur, rng):
    t = np.arange(int(dur * SR)) / SR
    out = np.zeros_like(t)
    for f in freqs:
        for k, a in ((1, 1.0), (2, 0.35), (3, 0.14), (4, 0.06)):
            det = 1 + rng.uniform(-4e-4, 4e-4)          # gentle chorus detune
            out += a * np.sin(2 * np.pi * f * k * det * t + rng.uniform(0, 6.28))
    env = np.minimum(t / 0.4, 1.0) * np.minimum((dur - t) / 0.6, 1.0).clip(0, 1)
    return out * env / len(freqs)

def kick(dur):
    t = np.arange(int(dur * SR)) / SR
    f = 120 * np.exp(-t * 24) + 42
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 9)

def hat(dur, rng):
    t = np.arange(int(dur * SR)) / SR
    n = rng.uniform(-1, 1, t.shape)
    return (n - np.convolve(n, np.ones(6) / 6, 'same')) * np.exp(-t * 60)

def sfx_pop(dur, rng):
    t = np.arange(int(dur * SR)) / SR
    return np.sin(2 * np.pi * (600 + 500 * t / dur) * t) * np.exp(-t * 30)

def sfx_chime(dur, rng):
    t = np.arange(int(dur * SR)) / SR
    return (np.sin(2 * np.pi * 1318 * t) + 0.5 * np.sin(2 * np.pi * 1976 * t)) * np.exp(-t * 5)

def sfx_riser(dur, rng):
    t = np.arange(int(dur * SR)) / SR
    f = 200 * (1 + t / dur) ** 3
    n = rng.uniform(-1, 1, t.shape)
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.6 + n * 0.1) * (t / dur) ** 1.5

def piano(freq, dur, rng, vel=0.5):
    # classic piano-ish: harmonic stack (1/k^1.5), hammer noise, two-stage decay -
    # bright partials die first, bass rings (register-scaled rate)
    t = np.arange(int(dur * SR)) / SR
    out = np.zeros_like(t)
    for k in range(1, 7):
        out += (1.0 / k ** 1.5) * np.sin(2 * np.pi * freq * k * (1 + rng.uniform(-3e-4, 3e-4)) * t)
    rate = 1.0 + 1.5 * freq / 440
    env = (1 - np.exp(-t * 220)) * (np.exp(-t * rate) + 0.15 * np.exp(-t * rate / 5))
    hammer = rng.uniform(-1, 1, t.shape) * np.exp(-t * 120) * 0.09
    return vel * (out * env + hammer)

def lowpass(x, alpha=0.12):
    out = np.empty_like(x); acc = 0.0
    for i in range(len(x)):
        acc += alpha * (x[i] - acc); out[i] = acc
    return out

def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out', required=True)
    p.add_argument('--seed', type=int, default=7)
    p.add_argument('--bpm', type=float, default=96)
    p.add_argument('--bars', type=int, default=8)
    p.add_argument('--key', default='Am')
    p.add_argument('--style', choices=['pad', 'pulse', 'ambient', 'piano'], default='pad')
    p.add_argument('--sfx', default='', help='"t:name,t:name" placed at seconds')
    p.add_argument('--accents', default='', help='"t,t,t" piano block chords placed at seconds')
    a = p.parse_args()

    rng = np.random.default_rng(a.seed)
    beat = 60 / a.bpm
    dur = a.bars * 4 * beat
    total = np.zeros(int(dur * SR) + SR)

    minor = a.key.endswith('m')
    root = note_hz(a.key.rstrip('m') + '4')
    # i - VI - III - VII progression in the chosen key
    prog = [root, root * 2 ** (8 / 12) if minor else root * 2 ** (5 / 12),
            root * 2 ** (3 / 12), root * 2 ** (10 / 12) if minor else root * 2 ** (7 / 12)]

    if a.style == 'piano':
        ARP = (0, 1, 2, 3, 2, 3, 1, 2)   # gentle up-down broken chord, eighth notes
        for bar in range(a.bars):
            ch = chord(minor and bar % 4 in (0, 3) or (not minor and bar % 2 == 0), prog[bar % 4])
            if bar == a.bars - 1:
                ch = chord(minor, root)  # resolve: the end card lands on the tonic
            for e in range(8):
                f = (ch[0] / 2, ch[1], ch[2], ch[3])[ARP[e]]
                t0 = int((bar * 4 + e / 2) * beat * SR)
                n = piano(f, beat * 1.6, rng, 0.42 + (0.12 if e % 2 == 0 else 0) + rng.uniform(-0.05, 0.05))
                e1 = min(len(total), t0 + len(n)); total[t0:e1] += n[:e1 - t0]
            for b, f in ((0, ch[0] / 4), (2, ch[2] / 4)):  # LH root + fifth
                t0 = int((bar * 4 + b) * beat * SR)
                n = piano(f, beat * 3.4, rng, 0.5)
                e1 = min(len(total), t0 + len(n)); total[t0:e1] += n[:e1 - t0]
    else:
        for bar in range(a.bars):
            ch = chord(minor and bar % 4 in (0, 3) or (not minor and bar % 2 == 0), prog[bar % 4])
            for beati in range(4):
                t0 = int((bar * 4 + beati) * beat * SR)
                if a.style != 'ambient':
                    total[t0:t0 + len(kick(beat))] += kick(beat) * 0.9
                    if beati % 2 == 1:
                        h = hat(beat / 2, rng); e = min(len(total), t0 + len(h))
                        total[t0:e] += h[:e - t0] * 0.16
                if a.style == 'pulse':
                    b = np.sin(2 * np.pi * ch[0] / 2 * np.arange(int(beat / 2 * SR)) / SR)
                    env = np.exp(-np.arange(len(b)) / SR * 14)
                    e = min(len(total), t0 + len(b)); total[t0:e] += b[:e - t0] * env[:e - t0] * 0.5
            s = pad(ch, beat * 4 * 0.98, rng)
            t0 = int((bar * 4) * beat * SR); e = min(len(total), t0 + len(s))
            total[t0:e] += s[:e - t0] * (0.32 if a.style != 'ambient' else 0.5)

    acc_n = 0
    for spec in (a.accents.split(',') if a.accents else []):
        t0 = int(float(spec) * SR)
        ch = chord(minor, root)
        for f, v in ((ch[0] / 2, 0.8), (ch[1], 0.7), (ch[2], 0.7), (ch[3], 0.7), (ch[3] * 2, 0.5)):
            n = piano(f, beat * 3.2, rng, v)
            e1 = min(len(total), t0 + len(n)); total[t0:e1] += n[:e1 - t0]
        acc_n += 1

    for spec in (a.sfx.split(',') if a.sfx else []):
        t_str, name = spec.split(':')
        gen = {'pop': sfx_pop, 'chime': sfx_chime, 'riser': sfx_riser}[name]
        s = gen(0.8, rng)
        t0 = int(float(t_str) * SR); e = min(len(total), t0 + len(s))
        total[t0:e] += s[:e - t0] * 0.4

    total = lowpass(total, 0.18 if a.style == 'ambient' else 0.55 if a.style == 'piano' else 0.3)
    total = total[:int(dur * SR)]
    total /= max(1e-9, np.abs(total).max()); total *= 10 ** (-20 / 20)   # -20 dBFS pre-mux

    fade = int(0.05 * SR); total[:fade] *= np.linspace(0, 1, fade); total[-fade:] *= np.linspace(1, 0, fade)
    st = (total * 32767).astype('<i2')
    with wave.open(a.out, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(np.column_stack([st, st]).tobytes())
    print(f"synth-music: {a.out} ({dur:.1f}s @ {a.bpm:.0f}bpm, {a.key} {a.style}, seed {a.seed}"
          + (f", {acc_n} accents" if acc_n else "") + ")")

if __name__ == '__main__':
    main()
