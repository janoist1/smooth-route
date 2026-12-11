#!/usr/bin/env python3
"""Build the T6 identity ("blue information sign") as plain SVG files.

Run with the repo venv: `.venv/bin/python brand/t6/build.py`.
Needs fontTools (already in the venv); the wordmark is outlined from the
bundled Archivo variable font (SIL OFL 1.1, brand/fonts), so the SVGs need
no web font. Kerning is not applied (no HarfBuzz); spacing is tuned by hand.
"""
from __future__ import annotations

import json
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

HERE = Path(__file__).resolve().parent
FONT = HERE.parent / "fonts" / "Archivo-Variable.ttf"
PALETTE = json.loads((HERE / "palette.json").read_text())
BLUE = PALETTE["colors"]["sign_blue"]
WHITE = PALETTE["colors"]["white"]
INK = PALETTE["colors"]["ink"]


# --- road pictogram -------------------------------------------------------
# Unit box, y down. A single road curving away into the distance: wide at the
# bottom, narrow at the top. Deliberately NOT the motorway sign (that one is a
# divided carriageway under an overpass).
LEFT = ((0.02, 1.0), (0.16, 0.50), (0.60, 0.32), (0.78, 0.03))
RIGHT = ((0.90, 1.0), (0.90, 0.60), (0.88, 0.30), (0.87, 0.03))
DASHES = ((0.03, 0.19), (0.31, 0.44), (0.55, 0.65), (0.74, 0.81), (0.88, 0.92))


def bez(p, t):
    """Point on a cubic Bezier."""
    u = 1 - t
    return tuple(u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d
                 for a, b, c, d in zip(*p))


def tangent(p, t):
    u = 1 - t
    return tuple(3 * u * u * (b - a) + 6 * u * t * (c - b) + 3 * t * t * (d - c)
                 for a, b, c, d in zip(*p))


def fmt(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def road(x, y, s, dash_fill):
    """SVG elements for the road pictogram in the box (x, y, s, s)."""
    def pt(q):
        return f"{fmt(x + q[0] * s)} {fmt(y + q[1] * s)}"

    l0, l1, l2, l3 = LEFT
    r0, r1, r2, r3 = RIGHT
    body = (f"M{pt(l0)} C{pt(l1)} {pt(l2)} {pt(l3)} L{pt(r3)} "
            f"C{pt(r2)} {pt(r1)} {pt(r0)} Z")
    mid = tuple(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) for a, b in zip(LEFT, RIGHT))
    dashes = []
    for ta, tb in DASHES:
        side_a, side_b = [], []
        for i in range(9):
            t = ta + (tb - ta) * i / 8
            cx, cy = bez(mid, t)
            width = abs(bez(RIGHT, t)[0] - bez(LEFT, t)[0])
            half = 0.045 * width
            tx, ty = tangent(mid, t)
            n = (tx * tx + ty * ty) ** 0.5
            nx, ny = -ty / n, tx / n
            side_a.append((cx + nx * half, cy + ny * half))
            side_b.append((cx - nx * half, cy - ny * half))
        poly = side_a + side_b[::-1]
        dashes.append("M" + " L".join(pt(q) for q in poly) + " Z")
    return (f'<path d="{body}" fill="{WHITE}"/>'
            f'<path d="{" ".join(dashes)}" fill="{dash_fill}"/>')


# --- the sign ----------------------------------------------------------------
def sign(x, y, s, rim=True):
    """Blue square sign with a white rim and the road pictogram."""
    r = s * 0.125
    out = [f'<rect x="{fmt(x)}" y="{fmt(y)}" width="{fmt(s)}" height="{fmt(s)}" rx="{fmt(r)}" fill="{BLUE}"/>']
    if rim:
        inset, sw = s * 0.055, s * 0.03
        out.append(f'<rect x="{fmt(x + inset)}" y="{fmt(y + inset)}" width="{fmt(s - 2 * inset)}" '
                   f'height="{fmt(s - 2 * inset)}" rx="{fmt(r * 0.62)}" fill="none" stroke="{WHITE}" '
                   f'stroke-width="{fmt(sw)}"/>')
        pad = s * 0.17
    else:
        pad = s * 0.12
    out.append(road(x + pad, y + pad, s - 2 * pad, BLUE))
    return "".join(out)


# --- wordmark ------------------------------------------------------------------
_font = instantiateVariableFont(TTFont(FONT), {"wght": 720, "wdth": 100})
_glyphs = _font.getGlyphSet()
_cmap = _font.getBestCmap()
UPM = _font["head"].unitsPerEm
CAP = _font["OS/2"].sCapHeight
TRACK = {"S": -10, "i": 0, "m": -6, "a": -8, "ú": -4, "t": 0}  # font units


def wordmark(text, x, baseline, cap_px, fill):
    """Outlined text; returns (svg, width_px)."""
    k = cap_px / CAP
    pen = SVGPathPen(_glyphs)
    cursor = 0.0
    for ch in text:
        name = _cmap[ord(ch)]
        _glyphs[name].draw(TransformPen(pen, (k, 0, 0, -k, x + cursor * k, baseline)))
        cursor += _glyphs[name].width + TRACK.get(ch, 0)
    return f'<path d="{pen.getCommands()}" fill="{fill}"/>', cursor * k


def svg(w, h, body, title):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {fmt(w)} {fmt(h)}" '
            f'role="img" aria-label="{title}"><title>{title}</title>{body}</svg>\n')


def write(name, content):
    (HERE / name).write_text(content)
    print("wrote", name)


def main():
    write("mark.svg", svg(512, 512, sign(0, 0, 512), "Simaút"))
    write("favicon.svg", svg(64, 64, sign(0, 0, 64, rim=False), "Simaút"))
    # App icon: full bleed (platforms round the corners), pictogram in the safe zone.
    icon = (f'<rect width="1024" height="1024" fill="{BLUE}"/>'
            f'<rect x="132" y="132" width="760" height="760" rx="84" fill="none" '
            f'stroke="{WHITE}" stroke-width="30"/>' + road(232, 232, 560, BLUE))
    write("app-icon.svg", svg(1024, 1024, icon, "Simaút"))

    h = 200
    for variant, colour in (("light", BLUE), ("dark", WHITE)):
        text, tw = wordmark("Simaút", h * 1.24, h * 0.80, h * 0.56, colour)
        body = sign(0, 0, h) + text
        write(f"logo-{variant}.svg", svg(h * 1.24 + tw + 4, h, body, "Simaút"))

    # Sign-panel lockup: the whole logo is a blue information panel.
    ph = 200
    text, tw = wordmark("Simaút", ph * 0.98, ph * 0.715, ph * 0.43, WHITE)
    pw = ph * 0.98 + tw + ph * 0.24
    panel = (f'<rect width="{fmt(pw)}" height="{ph}" rx="{ph * 0.12}" fill="{BLUE}"/>'
             f'<rect x="{ph * 0.05}" y="{ph * 0.05}" width="{fmt(pw - ph * 0.1)}" height="{ph * 0.9}" '
             f'rx="{ph * 0.08}" fill="none" stroke="{WHITE}" stroke-width="{ph * 0.03}"/>'
             + road(ph * 0.16, ph * 0.17, ph * 0.66, BLUE) + text)
    write("logo-panel.svg", svg(pw, ph, panel, "Simaút"))


if __name__ == "__main__":
    main()
