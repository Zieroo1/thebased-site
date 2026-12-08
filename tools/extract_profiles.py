"""Shade wall profiles for the web lathe geometry, from the printable STLs.

Run: python tools/extract_profiles.py  ->  src/data/shades.json
For every 0.4 mm of height: outer envelope (97th percentile of vertex radius) and inner envelope (3rd percentile)
inside a +-0.45 mm window, simplified with Ramer-Douglas-Peucker to 0.08 mm.
"""
import json
import os
import re

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = os.path.join(os.path.dirname(ROOT), "mochi_lamps")


def load_stl(path):
    with open(path, "rb") as f:
        f.read(80)
        n = int(np.frombuffer(f.read(4), "<u4")[0])
        dt = np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
        return np.frombuffer(f.read(), dtype=dt, count=n)["v"].reshape(-1, 3)


def rdp(pts, eps):
    keep = np.zeros(len(pts), bool)
    keep[[0, -1]] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        if j - i < 2:
            continue
        a, b = pts[i], pts[j]
        ab = b - a
        seg = pts[i + 1:j] - a
        d = np.abs(ab[0] * seg[:, 1] - ab[1] * seg[:, 0]) / max(np.hypot(*ab), 1e-9)
        k = int(np.argmax(d))
        if d[k] > eps:
            m = i + 1 + k
            keep[m] = True
            stack += [(i, m), (m, j)]
    return pts[keep]


def main():
    report = open(os.path.join(MODELS, "report.txt"), encoding="utf-8").read()
    info = {}
    for m in re.finditer(r"shade_(\w+): ([\d.]+) x [\d.]+ x ([\d.]+) mm, woven (\d+) rows x (\d+) waves.*?"
                         r"top opening (\d+) mm, narrowest inside (\d+) mm, ([\d.]+) cm3", report):
        info[m[1]] = dict(diameter=float(m[2]), height=float(m[3]), rows=int(m[4]), waves=int(m[5]),
                          top_opening=int(m[6]), narrowest=int(m[7]), volume_cm3=float(m[8]))
    out = {}
    for name, meta in info.items():
        v = load_stl(os.path.join(MODELS, "stl", f"shade_{name}.stl"))[::3]
        r = np.hypot(v[:, 0], v[:, 1])
        z = v[:, 2]
        order = np.argsort(z, kind="stable")
        zs, rs = z[order], r[order]
        top = float(zs[-1])
        floor_r = float(rs[: np.searchsorted(zs, 0.05)].min())
        outer, inner = [], []
        for h in np.arange(3.0, top + 1e-3, 0.4):
            lo, hi = np.searchsorted(zs, [h - 0.45, h + 0.45])
            if hi - lo < 8:
                continue
            seg = rs[lo:hi]
            k_hi, k_lo = int(0.97 * (len(seg) - 1)), int(0.03 * (len(seg) - 1))
            part = np.partition(seg, [k_lo, k_hi])
            outer.append((part[k_hi], h))
            inner.append((part[k_lo], h))
        outer = rdp(np.array(outer), 0.08)
        inner = rdp(np.array(inner), 0.08)
        out[name] = dict(meta, top=top, floor_r=round(floor_r, 2),
                         outer=np.round(outer, 2).tolist(), inner=np.round(inner, 2).tolist())
        print(name, len(outer), len(inner), floor_r, flush=True)
    with open(os.path.join(ROOT, "src", "data", "shades.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))


main()
