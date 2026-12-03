"""Scale and resolve YOLO masks without loading a model or torch."""

from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass

import cv2
import numpy as np

from app.services.rqi_scoring import DAMAGE_CLASSES, MAX_DAMAGE_CLASS_ID

# Highest priority first. Vehicle exclusions also take precedence over road classes.
CLASS_PRIORITY = ("ignore", *(DAMAGE_CLASSES[i] for i in (7, 8, 6, 3, 2, 1, 0, 4, 5)))
DAMAGE_LABELS = {
    label for class_id, label in DAMAGE_CLASSES.items() if class_id <= MAX_DAMAGE_CLASS_ID
}


@dataclass(frozen=True)
class MaskPrediction:
    label: str
    confidence: float
    mask: np.ndarray


@dataclass(frozen=True)
class MaskRegion:
    label: str
    confidence: float
    x: int
    y: int
    mask: np.ndarray  # cropped binary mask, with (x, y) as its image origin
    area: int


def scale_mask(mask: np.ndarray, image_shape: tuple[int, int]) -> np.ndarray:
    """Undo YOLO's centered LetterBox padding before resizing and thresholding."""
    if mask.shape == image_shape:
        return mask > 0.5

    image_h, image_w = image_shape
    mask_h, mask_w = mask.shape
    gain = min(mask_h / image_h, mask_w / image_w)
    scaled_h, scaled_w = round(image_h * gain), round(image_w * gain)
    top, left = (mask_h - scaled_h) // 2, (mask_w - scaled_w) // 2
    unpadded = mask[top:top + scaled_h, left:left + scaled_w]
    return cv2.resize(unpadded.astype(np.float32), (image_w, image_h)) > 0.5


def resolve_masks(
    predictions: Iterable[MaskPrediction],
    image_shape: tuple[int, int],
    *,
    roi: np.ndarray | None = None,
) -> Iterator[MaskRegion]:
    """Union each class and yield disjoint connected regions in priority order."""
    by_label: dict[str, list[MaskPrediction]] = defaultdict(list)
    for prediction in predictions:
        by_label[prediction.label].append(prediction)

    claimed = np.zeros(image_shape, dtype=bool) if roi is None else roi == 0
    for label in dict.fromkeys((*CLASS_PRIORITY, *by_label)):
        if label not in by_label:
            continue

        union = np.zeros(image_shape, dtype=bool)
        for prediction in by_label[label]:
            union |= prediction.mask
        visible = union & ~claimed
        claimed |= union
        if not visible.any():
            continue

        # Determine confidence before clipping can split a merged instance.
        n_merged, merged = cv2.connectedComponents(union.astype(np.uint8))
        confidence = np.zeros(n_merged)
        for prediction in by_label[label]:
            np.maximum.at(confidence, merged[prediction.mask], prediction.confidence)

        count, components, stats, _ = cv2.connectedComponentsWithStats(
            visible.astype(np.uint8)
        )
        for region_id in range(1, count):
            x, y, w, h, area = map(int, stats[region_id])
            region = components[y:y + h, x:x + w] == region_id
            merged_id = merged[y:y + h, x:x + w][region][0]
            yield MaskRegion(label, float(confidence[merged_id]), x, y, region, area)


def damage_pixel_count(regions: Iterable[MaskRegion]) -> int:
    """Count the union of damage pixels from the disjoint resolved regions."""
    return sum(region.area for region in regions if region.label in DAMAGE_LABELS)


def mask_polygons(region: MaskRegion, min_area: float) -> Iterator[list[list[int]]]:
    mask = region.mask.astype(np.uint8)
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for contour in contours:
        if cv2.contourArea(contour) > min_area:
            yield from _fit_contour(mask, contour, region.x, region.y)


def _fit_contour(
    mask: np.ndarray, contour: np.ndarray, origin_x: int, origin_y: int
) -> Iterator[list[list[int]]]:
    if cv2.contourArea(contour) == 0:
        return

    x, y, w, h = cv2.boundingRect(contour)
    local = mask[y:y + h, x:x + w]
    epsilon = 0.005 * cv2.arcLength(contour, True)
    approx = cv2.approxPolyDP(contour, epsilon, True)
    # Simplification can cross a class boundary at a concave edge.
    for points in (approx, contour):
        if cv2.contourArea(points) == 0:
            continue
        filled = np.zeros_like(local)
        cv2.fillPoly(filled, [points - np.array([x, y], dtype=np.int32)], 1)
        if not np.any(filled > local):
            yield (points.reshape(-1, 2) + [origin_x, origin_y]).tolist()
            return

    # A single outer contour would fill a hole. Split the accepted component
    # into smaller polygons so each filled pixel still belongs to this class.
    if w >= h:
        parts = ((local[:, :w // 2], 0, 0), (local[:, w // 2:], w // 2, 0))
    else:
        parts = ((local[:h // 2], 0, 0), (local[h // 2:], 0, h // 2))
    for part, dx, dy in parts:
        contours, _ = cv2.findContours(part, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for subcontour in contours:
            yield from _fit_contour(part, subcontour, origin_x + x + dx, origin_y + y + dy)
