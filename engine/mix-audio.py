#!/usr/bin/env python3
"""Two-pass loudness master (the audio doctrine's final step).

  python3 engine/mix-audio.py --in mix.wav --out audio.wav [--target -14] [--tp -1.5] [--lra 11]

Pass 1 measures integrated loudness/true-peak with ebur128; pass 2 applies loudnorm with
those exact values (linear, no dynamic gain-pumping), then verifies the result. Exit 1 if
the result misses the target by more than 1 LU. Replaces the single-pass mux norm as the
master path; seek-render/--audio and the dispatcher's mux call the ffmpeg mux, masters
run through this script first."""
import argparse, json, subprocess, sys

def sh(args):
    r = subprocess.run(args, capture_output=True, text=True)
    return r

def measure(path):
    r = sh(['ffmpeg', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'])
    I = [float(m) for m in __import__('re').findall(r'I:\s*(-?[\d.]+)\s*LUFS', r.stderr)]
    T = [float(m) for m in __import__('re').findall(r'Peak:\s*(-?[\d.]+)\s*dBTP', r.stderr)]
    if not I: sys.exit('mix-audio: could not measure input')
    return I[-1], (T[-1] if T else None)

def main():
    p = argparse.ArgumentParser()
    p.add_argument('--in', dest='src', required=True)
    p.add_argument('--out', dest='dst', required=True)
    p.add_argument('--target', type=float, default=-14)
    p.add_argument('--tp', type=float, default=-1.5)
    p.add_argument('--lra', type=float, default=11)
    a = p.parse_args()

    i0, tp0 = measure(a.src)
    print(f'mix-audio: measured {i0:.1f} LUFS, TP {tp0} dBTP')

    # pass 2: linear loudnorm with measured values (keeps dynamics untouched)
    r = sh(['ffmpeg', '-y', '-loglevel', 'error', '-i', a.src,
            '-af', (f'loudnorm=I={a.target}:TP={a.tp}:LRA={a.lra}'
                    f':measured_I={i0}:measured_TP={tp0 if tp0 is not None else -2}'
                    f':measured_LRA={a.lra}:measured_thresh={max(i0 - 20, -70)}:linear=true'
                    ':print_format=summary'),
            '-ar', '48000', a.dst])
    if r.returncode: sys.exit('mix-audio: pass 2 failed: ' + r.stderr[-400:])

    i1, tp1 = measure(a.dst)
    ok = abs(i1 - a.target) <= 1.0
    print(f'mix-audio: result {i1:.1f} LUFS, TP {tp1} dBTP -> {"OK" if ok else "MISSED TARGET"}')
    sys.exit(0 if ok else 1)

if __name__ == '__main__':
    main()
