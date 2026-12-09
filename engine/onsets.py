#!/usr/bin/env python3
"""Onset detection for SFX placement: measure where the energy actually lands, place
pops/impacts there - never guess. Prints onset times (seconds), strongest first.

  python3 engine/onsets.py <audio.wav> [--top 8] [--min-gap 0.4] [--thresh 2.0]
         [--json] [--dips]

  --json : {"onsets":[{"t":…,"strength":…}]} (same detection math; machine contract
           consumed by cues.mjs resolve/verify)
  --dips : {"dips":[{"t":…,"depth_lu":…}]} - RMS in 250 ms windows, ranked quiet
           valleys (music-selection helper; choice stays human)

Method: 10ms RMS envelope, half-wave-rectified envelope diff (energy rise), peak picking
with a minimum gap. Deterministic; numpy only. Pairs with synth-music.py --sfx: run this
on the music bed first, choose onsets, then place SFX at those times."""
import argparse, json, wave
import numpy as np

p = argparse.ArgumentParser()
p.add_argument('wav')
p.add_argument('--top', type=int, default=8)
p.add_argument('--min-gap', type=float, default=0.4)
p.add_argument('--thresh', type=float, default=2.0, help='energy-rise multiple over local median')
p.add_argument('--json', action='store_true', help='emit {"onsets":[{"t","strength"}]} instead of text')
p.add_argument('--dips', action='store_true', help='emit ranked quiet valleys (250 ms RMS windows)')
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
top_pairs = sorted(picked[:a.top], key=lambda v: v[0])

if a.json:
    print(json.dumps({"onsets": [{"t": round(float(t), 3), "strength": round(float(s), 6)} for t, s in top_pairs]}))
elif a.dips:
    win = max(1, int(0.25 * sr))
    levels = np.array([20 * np.log10(np.sqrt(np.mean(x[i:i + win] ** 2)) + 1e-9)
                       for i in range(0, max(1, len(x) - win), win)])
    median = float(np.median(levels))
    valleys = []
    for i, lvl in enumerate(levels):
        if lvl >= median: continue
        left = levels[i - 1] if i > 0 else median
        right = levels[i + 1] if i + 1 < len(levels) else median
        if lvl <= left and lvl <= right:
            valleys.append({"t": round(i * 0.25 + 0.125, 3), "depth_lu": round(median - float(lvl), 2)})
    valleys.sort(key=lambda v: -v["depth_lu"])
    print(json.dumps({"dips": valleys[:8]}))
else:
    top = [t for t, _ in top_pairs]
    print('onsets: ' + ' '.join(f'{t:.2f}' for t in top) + f'  ({len(picked)} candidates, strongest {min(a.top, len(picked))})')
