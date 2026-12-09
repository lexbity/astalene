#!/usr/bin/env python3
"""Onset detection for SFX placement: measure where the energy actually lands, place
pops/impacts there - never guess. Prints onset times (seconds), strongest first.

  python3 engine/onsets.py <audio.wav> [--top 8] [--min-gap 0.4] [--thresh 2.0]

Method: 10ms RMS envelope, half-wave-rectified envelope diff (energy rise), peak picking
with a minimum gap. Deterministic; numpy only. Pairs with synth-music.py --sfx: run this
on the music bed first, choose onsets, then place SFX at those times."""
import argparse, wave
import numpy as np

p = argparse.ArgumentParser()
p.add_argument('wav')
p.add_argument('--top', type=int, default=8)
p.add_argument('--min-gap', type=float, default=0.4)
p.add_argument('--thresh', type=float, default=2.0, help='energy-rise multiple over local median')
a = p.parse_args()

w = wave.open(a.wav, 'rb')
sr = w.getframerate()
d = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').reshape(-1, w.getnchannels())
x = d.astype(np.float32).mean(axis=1) / 32768.0

hop = int(0.01 * sr)
env = np.array([np.sqrt(np.mean(x[i:i + hop] ** 2)) for i in range(0, len(x) - hop, hop)])
rise = np.diff(env, prepend=env[0])
rise[rise < 0] = 0

# local-median adaptive threshold
k = int(0.5 / 0.01)  # 0.5s window in hops
pad = np.pad(rise, (k // 2, k // 2), mode='edge')
local = np.array([np.median(pad[i:i + k]) for i in range(len(rise))])
cand = np.where(rise > np.maximum(local * a.thresh, 1e-4))[0]

# non-max suppression with min gap
picked = []
for i in cand:
    t = i * 0.01
    if picked and t - picked[-1][0] < a.min_gap:
        if rise[i] > picked[-1][1]: picked[-1] = (t, rise[i])
        continue
    picked.append((t, rise[i]))

picked.sort(key=lambda v: -v[1])
top = sorted(t for t, _ in picked[:a.top])
print('onsets: ' + ' '.join(f'{t:.2f}' for t in top) + f'  ({len(picked)} candidates, strongest {min(a.top, len(picked))})')
