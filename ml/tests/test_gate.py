"""Decision rule of the paired promotion gate (ml/evaluate_artifact.decide).

Pure function, no caches or torch.
Run: .venv/bin/python -m pytest -q ml/tests/test_gate.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import evaluate_artifact as G  # noqa: E402

OK_METRICS = {"qwk": 0.767, "mae": 0.407, "bad_auc": 0.925}   # retrain 20261203-1150
OK_DELTA = {"qwk": (0.010, -0.006, 0.028), "mae": (-0.011, -0.036, 0.018),
            "bad_auc": (0.010, 0.003, 0.019)}


def test_harder_data_but_not_worse_passes():
    # Below the old fixed numbers (0.774 / 0.934), not worse on the paired test.
    assert all(G.decide(OK_METRICS, OK_DELTA).values())


def test_each_paired_margin_fails_on_its_own():
    for key, bad in (("qwk", (-0.03, -0.05, -0.01)), ("mae", (0.01, -0.01, 0.03)),
                     ("bad_auc", (-0.01, -0.02, 0.0))):
        checks = G.decide(OK_METRICS, {**OK_DELTA, key: bad})
        assert checks[f"paired {key}"] is False
        assert sum(not v for v in checks.values()) == 1


def test_floor_catches_a_broken_pipeline_even_when_paired_looks_fine():
    checks = G.decide({"qwk": 0.4, "mae": 0.7, "bad_auc": 0.7}, OK_DELTA)
    assert not checks["floor qwk"] and not checks["floor mae"] and not checks["floor bad_auc"]


def test_without_reference_only_the_floor_is_checked():
    assert set(G.decide(OK_METRICS, None)) == {"floor qwk", "floor mae", "floor bad_auc"}


def test_margin_boundaries_are_inclusive():
    edge = {"qwk": (0.0, G.MARGIN["qwk"], 0.0), "mae": (0.0, 0.0, G.MARGIN["mae"]),
            "bad_auc": (0.0, G.MARGIN["bad_auc"], 0.0)}
    assert all(G.decide(OK_METRICS, edge).values())
