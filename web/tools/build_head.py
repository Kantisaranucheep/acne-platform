"""Build public/models/head.glb, the generic head used by the 3D acne page (/poc#face).

Source: MakeHuman base mesh + shape targets, all released as CC0
(https://github.com/makehumancommunity/makehuman, LICENSE.md section C).
The result is a blend of four generic shapes, not a scan of a real person.

    pip install numpy
    python tools/build_head.py
"""

import json
import os
import struct
import urllib.request

import numpy as np

URL = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/"
TARGETS = {
    "asian-female-young": 0.4,
    "asian-male-young": 0.25,
    "caucasian-female-young": 0.2,
    "caucasian-male-young": 0.15,
}
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "models", "head.glb")
SUBDIVISIONS = 2

SKIN = np.array([0.86, 0.64, 0.52])
LIP = np.array([0.74, 0.40, 0.37])
BROW = np.array([0.20, 0.13, 0.10])


def fetch(path):
    with urllib.request.urlopen(URL + path, timeout=90) as r:
        return r.read().decode("utf-8").splitlines()


def load():
    verts, groups, g = [], {}, None
    for line in fetch("3dobjs/base.obj"):
        p = line.split()
        if not p:
            continue
        if p[0] == "v":
            verts.append([float(x) for x in p[1:4]])
        elif p[0] == "g":
            g = p[1]
        elif p[0] == "f":
            groups.setdefault(g, []).append([int(x.split("/")[0]) - 1 for x in p[1:5]])
    verts = np.array(verts)
    base = verts.copy()
    for name, weight in TARGETS.items():
        for line in fetch(f"targets/macrodetails/{name}.target"):
            p = line.split()
            if len(p) == 4 and not line.startswith("#"):
                verts[int(p[0])] += weight * np.array([float(x) for x in p[1:]])
    print("max shape offset", np.abs(verts - base).max())
    return verts, groups


def compact(verts, faces):
    used, inv = np.unique(faces, return_inverse=True)
    return verts[used], inv.reshape(faces.shape)


def largest_component(nv, faces):
    label = np.arange(nv)
    while True:
        low = label[faces].min(axis=1)
        new = label.copy()
        np.minimum.at(new, faces.ravel(), np.repeat(low, 4))
        if (new == label).all():
            break
        label = new
    ids, n = np.unique(label[faces[:, 0]], return_counts=True)
    return faces[label[faces[:, 0]] == ids[n.argmax()]]


def catmull_clark(v, f):
    nv, nf = len(v), len(f)
    fp = v[f].mean(axis=1)
    e = np.sort(np.stack([f, np.roll(f, -1, axis=1)], axis=2).reshape(-1, 2), axis=1)
    edges, inv, cnt = np.unique(e, axis=0, return_inverse=True, return_counts=True)
    inv = inv.reshape(nf, 4)
    mid = v[edges].mean(axis=1)
    fsum = np.zeros((len(edges), 3))
    np.add.at(fsum, inv.ravel(), np.repeat(fp, 4, axis=0))
    inner = cnt == 2
    ep = mid.copy()
    ep[inner] = (2 * mid[inner] + fsum[inner]) / 4

    n = np.zeros(nv)
    favg, eavg = np.zeros((nv, 3)), np.zeros((nv, 3))
    np.add.at(n, f.ravel(), 1)
    np.add.at(favg, f.ravel(), np.repeat(fp, 4, axis=0))
    ne = np.zeros(nv)
    for k in (0, 1):
        np.add.at(ne, edges[:, k], 1)
        np.add.at(eavg, edges[:, k], mid)
    vp = (favg / n[:, None] + 2 * eavg / ne[:, None] + (n[:, None] - 3) * v) / n[:, None]
    b = edges[~inner]
    if len(b):
        s, c = np.zeros((nv, 3)), np.zeros(nv)
        for k in (0, 1):
            np.add.at(s, b[:, k], mid[~inner])
            np.add.at(c, b[:, k], 1)
        on = c > 0
        vp[on] = (s[on] / c[on, None] + v[on]) / 2
    E, F = nv + inv, nv + len(edges) + np.arange(nf)
    quads = [np.stack([f[:, k], E[:, k], F, E[:, k - 1]], axis=1) for k in range(4)]
    return np.vstack([vp, ep, fp]), np.vstack(quads)


def normals(v, tri):
    fn = np.cross(v[tri[:, 1]] - v[tri[:, 0]], v[tri[:, 2]] - v[tri[:, 0]])
    n = np.zeros_like(v)
    for k in range(3):
        np.add.at(n, tri[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def smooth_field(x, edges, rounds):
    for _ in range(rounds):
        s, c = x.copy(), np.ones(len(x))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(s, edges[:, a], x[edges[:, b]])
            np.add.at(c, edges[:, a], 1)
        x = (s.T / c).T
    return x


def write_glb(path, v, c, tri, extras):
    """Positions, vertex colours and triangles; the page computes the normals."""
    chunks = [v.astype("<f4"),
              np.hstack([np.clip(c, 0, 1) * 255, np.full((len(c), 1), 255)]).astype("u1"),
              tri.astype("<u4")]
    views, blob = [], b""
    for i, a in enumerate(chunks):
        raw = a.tobytes()
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(raw),
                      "target": 34963 if i == 2 else 34962})
        blob += raw
    doc = {
        "asset": {"version": "2.0", "generator": "build_head.py",
                  "copyright": "CC0, derived from MakeHuman assets"},
        "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "head", "extras": extras}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "COLOR_0": 1},
                                    "indices": 2}]}],
        "buffers": [{"byteLength": len(blob)}], "bufferViews": views,
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(v), "type": "VEC3",
             "min": v.min(0).tolist(), "max": v.max(0).tolist()},
            {"bufferView": 1, "componentType": 5121, "normalized": True, "count": len(v), "type": "VEC4"},
            {"bufferView": 2, "componentType": 5125, "count": tri.size, "type": "SCALAR"},
        ],
    }
    js = json.dumps(doc).encode()
    js += b" " * (-len(js) % 4)
    with open(path, "wb") as out:
        out.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob)))
        out.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        out.write(struct.pack("<II", len(blob), 0x004E4942) + blob)


def main():
    verts, groups = load()

    eyes = {}
    for side in "lr":
        p = verts[np.unique(groups[f"helper-{side}-eye"])]
        c = (p.min(0) + p.max(0)) / 2
        eyes[side] = (c, float((p.max(0) - p.min(0)).max() / 2))
    origin = (eyes["l"][0] + eyes["r"][0]) / 2
    origin = np.array([0.0, origin[1] - 0.25, origin[2] - 0.8])

    body = np.array(groups["body"])
    body = body[(verts[body][:, :, 1] > origin[1] - 1.9).all(axis=1)]
    v, f = compact(verts, body)
    v, f = compact(v, largest_component(len(v), f))
    for _ in range(SUBDIVISIONS):
        v, f = catmull_clark(v, f)
    v = v - origin
    tri = np.vstack([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])
    n = normals(v, tri)

    # cavity shading: darker where the surface is concave
    edges = np.unique(np.sort(np.stack([f, np.roll(f, -1, axis=1)], axis=2).reshape(-1, 2), axis=1), axis=0)
    cavity = np.zeros(len(v))
    for rounds in (6, 40):
        cavity += np.clip(np.einsum("ij,ij->i", smooth_field(v, edges, rounds) - v, n) / (0.004 * rounds ** 0.5), -0.4, 1)
    cavity = smooth_field(cavity, edges, 2)

    c = np.tile(SKIN, (len(v), 1))
    # slightly warmer cheeks, nose and ears
    for p, r, a in (((0.42, -0.25, 0.9), 0.32, 0.35), ((-0.42, -0.25, 0.9), 0.32, 0.35), ((0, -0.2, 1.3), 0.2, 0.3),
                    ((0.75, 0.05, 0), 0.4, 0.4), ((-0.75, 0.05, 0), 0.4, 0.4)):
        w = a * np.exp(-((v - p) ** 2).sum(1) / r ** 2)[:, None]
        c = c * (1 - w) + np.array([0.84, 0.50, 0.42]) * w
    info = {side: {"c": (eyes[side][0] - origin).round(4).tolist(), "r": round(eyes[side][1], 4)} for side in "lr"}
    c = paint_features(v, c, info)
    c *= (1 - 0.22 * np.clip(cavity, -0.3, 1.6))[:, None]
    # glTF vertex colours are linear
    c = np.clip(c, 0, 1) ** 2.2

    write_glb(OUT, v, c, tri, {"eyes": info})
    print("verts", len(v), "tris", len(tri), "KB", os.path.getsize(OUT) // 1024)
    print("bounds", v.min(0).round(2), v.max(0).round(2), info)


def ramp(x, lo, hi):
    """0 below lo, 1 above hi, smooth between."""
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def mix(c, colour, w):
    return c * (1 - w[:, None]) + colour * w[:, None]


def paint_features(v, c, eyes):
    """Lips, brows, lash line and cropped hair. Coordinates read off the model (x right, y up, z front)."""
    x, y, z = np.abs(v[:, 0]), v[:, 1], v[:, 2]
    rng = np.random.default_rng(1)

    # hair: above a line that runs from the forehead down to the sideburns and nape
    line = np.interp(z, [-1.1, -0.6, -0.25, -0.05, 0.12, 0.28, 0.42, 0.55, 0.72, 0.95],
                     [-0.55, -0.35, 0.12, 0.28, 0.02, 0.10, 0.45, 0.62, 0.76, 0.86])
    ear = ramp(x, 0.69, 0.71) * ramp(y, -0.25, -0.2) * (1 - ramp(y, 0.28, 0.32)) * ramp(z, -0.4, -0.3)
    hair = ramp(y - line, -0.03, 0.07) * (1 - ear)
    c = mix(c, BROW * 1.15, hair * (0.86 + 0.08 * rng.random(len(v))))

    # brows: a tapered stroke
    t = np.clip((x - 0.10) / 0.36, 0, 1)
    mid = 0.385 + 0.19 * t - 0.20 * t ** 2.2
    half = 0.030 * (1 - t) ** 0.5 + 0.006
    brow = (1 - ramp(np.abs(y - mid), half * 0.5, half * 1.5)) * ramp(x, 0.09, 0.13) * (1 - ramp(x, 0.43, 0.48))
    c = mix(c, BROW, 0.85 * brow * (z > 0.5))

    # lips
    u = np.clip(x / 0.215, 0, 1)
    top = -0.41 + 0.058 * (1 - u ** 2) - 0.010 * np.exp(-(x / 0.025) ** 2)
    bottom = -0.41 - 0.100 * (1 - u ** 2.4)
    lip = ramp(y, bottom - 0.006, bottom + 0.016) * (1 - ramp(y, top - 0.012, top + 0.006)) * (1 - ramp(x, 0.195, 0.22))
    c = mix(c, LIP, 0.8 * lip * (z > 0.6))

    # lash line: lid edges that touch the eyeball
    for eye in eyes.values():
        d = np.linalg.norm(v - np.array(eye["c"]), axis=1) / eye["r"]
        upper = 0.35 + 0.45 * ramp(y, eye["c"][1] - 0.02, eye["c"][1] + 0.03)
        c = mix(c, BROW, upper * (1 - ramp(d, 1.04, 1.16)))
    return c


if __name__ == "__main__":
    main()
