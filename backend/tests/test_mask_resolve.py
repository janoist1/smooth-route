import cv2
import numpy as np
import pytest

from app.services.mask_resolve import (
    MaskPrediction,
    damage_pixel_count,
    mask_polygons,
    resolve_masks,
    scale_mask,
)


@pytest.mark.parametrize(
    ("image_shape", "letterbox_shape", "padding"),
    [
        ((400, 600), (448, 640), (10, 11, 0, 0)),
        ((600, 400), (640, 448), (0, 0, 10, 11)),
    ],
)
def test_scale_mask_removes_letterbox_padding(image_shape, letterbox_shape, padding):
    expected = np.zeros(image_shape, dtype=np.uint8)
    expected[:180, :220] = 1
    expected[300:390, 320:390] = 1
    top, bottom, left, right = padding
    h, w = letterbox_shape
    resized = cv2.resize(
        expected, (w - left - right, h - top - bottom), interpolation=cv2.INTER_NEAREST_EXACT
    )
    padded = np.pad(resized, ((top, bottom), (left, right)), constant_values=1)

    np.testing.assert_array_equal(scale_mask(padded, image_shape), expected)


def test_damage_priority_ignores_confidence_and_input_order():
    priority = ["pothole", "alligator_crack", "trans_crack", "long_crack", "patch", "degradation"]
    shape = (4, len(priority))
    predictions = []
    for column, label in enumerate(priority):
        mask = np.zeros(shape, dtype=bool)
        mask[:, :column + 1] = True
        predictions.append(MaskPrediction(label, 0.3 + column / 10, mask))

    resolved = list(resolve_masks(reversed(predictions), shape))

    assert [region.label for region in resolved] == priority
    for column, region in enumerate(resolved):
        assert (region.x, region.y, region.area) == (column, 0, 4)
        np.testing.assert_array_equal(region.mask, np.ones((4, 1), dtype=bool))


def test_overlapping_instances_merge_with_max_confidence_per_component():
    shape = (12, 12)
    a = np.zeros(shape, dtype=bool)
    b = np.zeros(shape, dtype=bool)
    separate = np.zeros(shape, dtype=bool)
    a[1:5, 1:5] = True
    b[3:7, 3:7] = True
    separate[8:11, 8:11] = True

    merged, isolated = sorted(resolve_masks([
        MaskPrediction("patch", 0.4, a),
        MaskPrediction("patch", 0.8, b),
        MaskPrediction("patch", 0.5, separate),
    ], shape), key=lambda region: region.x)

    assert (merged.confidence, merged.area) == (0.8, 28)
    np.testing.assert_array_equal(merged.mask, (a | b)[1:7, 1:7])
    assert (isolated.confidence, isolated.area) == (0.5, 9)


@pytest.mark.parametrize("non_damage", ["manhole", "marking", "shadow", "ignore"])
def test_non_damage_wins_and_damage_counts_only_the_union_in_roi(non_damage):
    shape = (8, 8)
    crack = np.zeros(shape, dtype=bool)
    crack[:, :5] = True
    patch = np.zeros(shape, dtype=bool)
    patch[:, 3:7] = True
    obstruction = np.zeros(shape, dtype=bool)
    obstruction[2:6, 2:5] = True
    roi = np.zeros(shape, dtype=bool)
    roi[3:] = True

    resolved = list(resolve_masks([
        MaskPrediction("long_crack", 0.9, crack),
        MaskPrediction("patch", 0.8, patch),
        MaskPrediction(non_damage, 0.25, obstruction),
    ], shape, roi=roi))

    assert resolved[0].label == non_damage
    assert resolved[0].area == 9
    assert damage_pixel_count(resolved) == 26
    assert sum(region.area for region in resolved) == np.count_nonzero((crack | patch) & roi)


def test_emitted_polygons_preserve_a_nested_class_and_vehicle_exclusion():
    shape = (40, 40)
    damage = np.zeros(shape, dtype=bool)
    damage[2:38, 2:38] = True
    pothole = np.zeros(shape, dtype=bool)
    pothole[7:18, 19:32] = True
    vehicle = np.zeros(shape, dtype=bool)
    vehicle[20:32, 8:22] = True

    predictions = [
        MaskPrediction("degradation", 0.9, damage),
        MaskPrediction("pothole", 0.8, pothole),
        MaskPrediction("ignore", 0.8, vehicle),
    ]
    covered = np.zeros(shape, dtype=np.uint8)
    for region in resolve_masks(predictions, shape):
        rendered = np.zeros(shape, dtype=np.uint8)
        polygons = list(mask_polygons(region, 50 if region.label == "ignore" else 20))
        assert polygons
        for points in polygons:
            cv2.fillPoly(rendered, [np.asarray(points, dtype=np.int32)], 1)
        expected = np.zeros(shape, dtype=bool)
        h, w = region.mask.shape
        expected[region.y:region.y + h, region.x:region.x + w] = region.mask
        assert not np.any(rendered & ~expected)
        if region.label != "degradation":
            np.testing.assert_array_equal(rendered, expected)
        assert not np.any(rendered & covered)
        covered |= rendered

    assert np.count_nonzero(covered) >= 0.99 * np.count_nonzero(damage)
