#!/usr/bin/env python3
"""Check every map-colour pair in palette.json; standard library only.

sRGB -> linear RGB -> Machado (severity 1.0) -> clip to display gamut ->
D65 XYZ -> CIELAB -> Euclidean dE76. Normal vision skips the Machado matrix.
No 8-bit re-quantization occurs after simulation. This tests separation, not
line/background contrast, ordering, or universal accessibility.

Machado, Oliveira & Fernandes (2009), supplementary matrices:
https://www.inf.ufrgs.br/~oliveira/pubs_files/CVD_Simulation/CVD_Simulation.html
Cross-check: https://github.com/colour-science/colour/blob/develop/colour/blindness/datasets/machado2010.py
"""

import argparse
import json
import math
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MATRICES = {
    "Normal": ((1, 0, 0), (0, 1, 0), (0, 0, 1)),
    "Deutan": (
        (0.367322, 0.860646, -0.227968),
        (0.280085, 0.672501, 0.047413),
        (-0.011820, 0.042940, 0.968881),
    ),
    "Protan": (
        (0.152286, 1.052583, -0.204868),
        (0.114503, 0.786281, 0.099216),
        (-0.003882, -0.048116, 1.051998),
    ),
}
THRESHOLDS = {"Normal": 20, "Deutan": 12, "Protan": 12}
RGB_TO_XYZ = (
    (0.4124564, 0.3575761, 0.1804375),
    (0.2126729, 0.7151522, 0.0721750),
    (0.0193339, 0.1191920, 0.9503041),
)
D65 = (0.95047, 1.0, 1.08883)


def multiply(matrix, vector):
    return tuple(sum(a * b for a, b in zip(row, vector)) for row in matrix)


def linear_channel(channel):
    return channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4


def lab(hex_color, vision):
    rgb = tuple(int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5))
    linear = tuple(linear_channel(c) for c in rgb)
    simulated = tuple(max(0.0, min(1.0, c)) for c in multiply(MATRICES[vision], linear))
    xyz = multiply(RGB_TO_XYZ, simulated)
    delta = 6 / 29

    def f(t):
        return t ** (1 / 3) if t > delta ** 3 else t / (3 * delta ** 2) + 4 / 29

    x, y, z = (f(c / white) for c, white in zip(xyz, D65))
    return (116 * y - 16, 500 * (x - y), 200 * (y - z))


def pairs(colors, vision):
    values = {key: lab(color, vision) for key, color in colors.items()}
    return sorted(
        (math.dist(values[a], values[b]), a, b)
        for a, b in combinations(values, 2)
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--all-pairs", action="store_true", help="Also print every pair")
    args = parser.parse_args()
    palette = json.loads((ROOT / "palette.json").read_text())
    scale = json.loads((ROOT.parent / "shared/rqi_scale.json").read_text())
    keys = [level["key"] for level in scale["levels"]]
    labels = {level["key"]: level["label_en"] for level in scale["levels"]}
    print("| Direction | Normal min dE76 | Deutan min dE76 | Protan min dE76 | Gate |")
    print("|---|---:|---:|---:|---|")
    passed = True
    details = []
    for direction in palette["directions"]:
        colors = direction["map_levels"]
        if list(colors) != keys:
            raise ValueError(f"{direction['name']}: map keys/order must match shared/rqi_scale.json")
        results = {vision: pairs(colors, vision) for vision in MATRICES}
        okay = all(results[v][0][0] >= THRESHOLDS[v] for v in MATRICES)
        passed &= okay
        minima = " | ".join(f"{results[v][0][0]:.2f}" for v in MATRICES)
        print(f"| {direction['id']}. {direction['name']} | {minima} | {'PASS' if okay else 'FAIL'} |")
        for vision, comparisons in results.items():
            shown = comparisons if args.all_pairs else comparisons[:1]
            for distance, a, b in shown:
                details.append(f"{direction['id']} / {vision}: {labels[a]} - {labels[b]} = {distance:.4f}")
    print("\nThresholds: normal >= 20; deutan >= 12; protan >= 12. All pairs, full severity.")
    print("\n".join(details))
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
