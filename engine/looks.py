#!/usr/bin/env python3
"""Starter look library: deterministic, skin-protected .cube LUTs (S11).

`astalene look build/list` (dispatcher case 'look' -> engine/looks.mjs). Each
look is a small stack of grading OPS (luma-preserving channel gains, gamma,
s-curve via control points, highlight shoulder, shadow/highlight split-tone,
saturation, lift) evaluated on the 33^3 lattice, then a soft HSV skin-hue mask
lerps protected lattice points back toward input, then intensity lerps toward
identity. Pure functions of the parameters - same name + intensity, same
bytes. Approach ported from claude-video-editing-skills engine luts.py (MIT),
reduced to the ops that survive without scipy/PIL.

  looks.py list [--json]
  looks.py build <name> --out <file.cube> [--intensity 0..1] [--size 33]
Exit: 0 ok | 1 unknown look / bad intensity / IO | 2 usage.
"""
import argparse
import json
import sys
import numpy as np

SIZE = 33
LUMA = np.array([0.2126, 0.7152, 0.0722])


def _hsv_mask(rgb, center=22.0, width=14.0, sat_lo=0.12, sat_hi=0.70):
    """Soft skin-hue mask in [0,1]: 1 inside the skin hue band, soft edges."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.max(rgb, axis=-1)
    mn = np.min(rgb, axis=-1)
    delta = np.maximum(mx - mn, 1e-9)
    hue = np.zeros_like(mx)
    m = (mx == r)
    hue[m] = (60 * ((g - b) / delta) % 360)[m]
    m = (mx == g) & ~m
    hue[m] = (60 * ((b - r) / delta) + 120)[m]
    m = ~(mx == r) & ~(mx == g)
    hue[m] = (60 * ((r - g) / delta) + 240)[m]
    sat = np.where(mx > 0, delta / np.maximum(mx, 1e-9), 0)
    dh = np.abs((hue - center + 180) % 360 - 180)
    hue_m = np.clip(1 - (dh - width) / 10.0, 0, 1)
    sat_m = np.clip((sat - sat_lo) / 0.06, 0, 1) * np.clip((sat_hi - sat) / 0.10, 0, 1)
    return np.clip(hue_m * sat_m, 0, 1)


def _op_gain(gains):
    l = np.asarray(gains, dtype=float)

    def f(x):
        y = x * l
        return y + (x @ LUMA)[..., None] - (y @ LUMA)[..., None]  # keep luma
    return f


def _op_gamma(g):
    return lambda x: x ** g


def _op_curve(pts):
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]

    def f(x):
        return np.interp(np.clip(x, 0, 1), xs, ys)
    return f


def _op_shoulder(strength):
    """Compress highlights: 1-(1-x)^n above mid, identity below."""
    def f(x):
        soft = 1 - (1 - x) ** (1 + strength * 2)
        return np.where(x > 0.5, soft, x)
    return f


def _op_split(shadow, high, strength=1.0):
    """Additive split-tone: shadows lift toward `shadow`, highlights tint
    toward `high` (small coefficients — the white point must survive)."""
    def f(x):
        luma = x @ LUMA
        ws = np.clip(1 - luma * 2, 0, 1)[..., None]
        wh = np.clip(luma * 2 - 1, 0, 1)[..., None]
        return x + strength * (ws * np.asarray(shadow) + wh * np.asarray(high))
    return f


def _op_sat(k):
    def f(x):
        luma = (x @ LUMA)[..., None]
        return luma + (x - luma) * k
    return f


def _op_lift(black):
    def f(x):
        return np.asarray(black) + x * (1 - np.asarray(black))
    return f


OPS = {
    'gain': _op_gain, 'gamma': _op_gamma, 'curve': _op_curve, 'shoulder': _op_shoulder,
    'split': _op_split, 'sat': _op_sat, 'lift': _op_lift,
}

# starter library: name -> {description, protect, intensity (default), ops}
LOOKS = {
    'clean-commercial': {
        'description': 'gentle contrast, slightly cool highlights, small sat lift',
        'protect': 0.6, 'intensity': 0.7,
        'ops': [('gain', (0.99, 1.0, 1.02)), ('curve', [(0, 0), (0.25, 0.22), (0.75, 0.80), (1, 1)]), ('sat', 1.08)],
    },
    'warm-documentary': {
        'description': 'warm mids, soft highlight shoulder, natural saturation',
        'protect': 0.7, 'intensity': 0.6,
        'ops': [('gain', (1.03, 1.0, 0.96)), ('shoulder', 0.35), ('sat', 1.04)],
    },
    'cool-corporate': {
        'description': 'restrained, cool shadows, desaturated',
        'protect': 0.7, 'intensity': 0.5,
        'ops': [('split', (0.0, 0.02, 0.05), (0.0, 0.0, 0.0)), ('sat', 0.9), ('curve', [(0, 0), (0.25, 0.23), (0.75, 0.78), (1, 1)])],
    },
    'teal-orange': {
        'description': 'classic split: teal shadows, warm highlights, medium contrast',
        'protect': 0.8, 'intensity': 0.7,
        'ops': [('curve', [(0, 0), (0.25, 0.20), (0.75, 0.82), (1, 1)]),
                ('split', (0.0, 0.05, 0.07), (0.06, 0.02, -0.02)), ('sat', 1.1)],
    },
    'portrait-warm': {
        'description': 'skin-forward warmth, soft shoulder, strong skin protection',
        'protect': 0.9, 'intensity': 0.6,
        'ops': [('gain', (1.04, 1.0, 0.97)), ('shoulder', 0.3), ('sat', 1.03)],
    },
    'night-cool': {
        'description': 'lifted cool shadows, darker mids, desaturated',
        'protect': 0.5, 'intensity': 0.8,
        'ops': [('lift', (0.02, 0.03, 0.05)), ('gamma', 0.92), ('split', (0.0, 0.02, 0.06), (0.0, 0.0, 0.0)), ('sat', 0.85)],
    },
    'bleach-bypass': {
        'description': 'aggressive: high contrast, heavy desaturation',
        'protect': 0.6, 'intensity': 0.6,
        'ops': [('curve', [(0, 0), (0.3, 0.30), (0.7, 0.85), (1, 1)]), ('sat', 0.55), ('gain', (1.01, 1.0, 0.99))],
    },
    'wedding-pastel': {
        'description': 'lifted blacks, pastel highlights, gentle warmth',
        'protect': 0.8, 'intensity': 0.5,
        'ops': [('lift', (0.04, 0.03, 0.04)), ('shoulder', 0.4), ('gain', (1.02, 1.0, 1.0)), ('sat', 0.94), ('split', (0.0, 0.0, 0.0), (0.03, 0.0, 0.02))],
    },
}


def build_lattice(size):
    ax = np.linspace(0.0, 1.0, size)
    b, g, r = np.meshgrid(ax, ax, ax, indexing='ij')  # r fastest in the file
    return np.stack([r, g, b], axis=-1).reshape(-1, 3)


def apply_look(rgb, look, intensity):
    y = rgb
    for op in look['ops']:
        y = OPS[op[0]](*op[1:])(y)
    y = np.clip(y, 0, 1)
    if look['protect'] > 0:
        mask = _hsv_mask(y)[..., None]
        y = y * (1 - mask * look['protect']) + rgb * (mask * look['protect'])
    i = float(look['intensity'] if intensity is None else intensity)
    if not 0 <= i <= 1:
        raise ValueError(f'--intensity must be 0..1, got {intensity}')
    return y * i + rgb * (1 - i)


def write_cube(path, name, data, size=SIZE):
    lines = [f'TITLE "astalene look {name}"', f'LUT_3D_SIZE {size}',
             'DOMAIN_MIN 0.0 0.0 0.0', 'DOMAIN_MAX 1.0 1.0 1.0']
    lines += ['%.6f %.6f %.6f' % (float(r), float(g), float(b)) for r, g, b in data]
    with open(path, 'w') as f:
        f.write('\n'.join(lines) + '\n')


def main(argv=None):
    ap = argparse.ArgumentParser(add_help=True, description='astalene look library generator')
    ap.add_argument('cmd', choices=['list', 'build'])
    ap.add_argument('name', nargs='?')
    ap.add_argument('--out')
    ap.add_argument('--intensity', type=float, default=None)
    ap.add_argument('--size', type=int, default=SIZE)
    ap.add_argument('--json', action='store_true')
    args = ap.parse_args(argv)

    if args.cmd == 'list':
        payload = [{'name': n, 'description': d['description'], 'protect': d['protect'],
                    'default_intensity': d['intensity']} for n, d in sorted(LOOKS.items())]
        if args.json:
            print(json.dumps({'tool': 'look', 'looks': payload}, indent=2))
        else:
            for x in payload:
                print(f"  {x['name']:<18} (protect {x['protect']}, i {x['default_intensity']}) {x['description']}")
        return 0

    if not args.name:
        ap.error('build requires a look name (see: looks.py list)')
    if args.name not in LOOKS:
        print(f'looks: unknown look "{args.name}" — known: {", ".join(sorted(LOOKS))}', file=sys.stderr)
        return 1
    if not args.out:
        print('looks: usage: looks.py build <name> --out <file.cube> [--intensity 0..1] [--size 33]', file=sys.stderr)
        return 2
    look = LOOKS[args.name]
    try:
        out = apply_look(build_lattice(args.size), look, args.intensity)
        write_cube(args.out, args.name, out, args.size)
    except ValueError as e:
        print(f'looks: {e}', file=sys.stderr)
        return 1
    print(f'looks: wrote {args.out} ({args.name}, intensity {look["intensity"] if args.intensity is None else args.intensity}, {args.size ** 3} points)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
