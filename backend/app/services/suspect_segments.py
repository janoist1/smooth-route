"""Unchecked main roads worth labelling, matching tools/label_todo.py.

One read of the segment table; ordering and area totals need no database.
"""
from dataclasses import dataclass
from typing import Any, Iterable, Mapping

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.rqi_scale import SCALE
from app.models.models import RoadSegment
from app.services.label_queue import DUP_RADIUS_M

# Inclusive centroid bounds, west/south/east/north (not municipal boundaries).
BUDAPEST_BBOX = (18.92, 47.35, 19.34, 47.62)
HIGHWAY_RANK = {"trunk": 0, "primary": 1, "secondary": 2, "tertiary": 3, "motorway": 4}
AREAS = ("budapest", "other")
MAX_LIMIT = 1000


@dataclass(frozen=True)
class SuspectSegment:
    id: str
    road_name: str
    highway: str
    length_m: float
    n_images: int
    rqi: int
    score: float | None
    area: str
    estimated_frames: int


@dataclass(frozen=True)
class AreaTotal:
    area: str
    count: int
    estimated_frames: int


@dataclass(frozen=True)
class SuspectList:
    items: list[SuspectSegment]
    totals: list[AreaTotal]


def organize_segments(
    rows: Iterable[Mapping[str, Any]], area: str | None = None, limit: int = 300,
) -> SuspectList:
    """Order eligible SQL rows and count both areas before filtering/limiting.

    Names are trimmed once, so empty names form a single unnamed-road group.
    Frame estimates deliberately use Python's round, like the local report.
    """
    west, south, east, north = BUDAPEST_BBOX
    items = []
    for row in rows:
        region = "budapest" if (
            west <= row["longitude"] <= east and south <= row["latitude"] <= north
        ) else "other"
        items.append(SuspectSegment(
            id=row["id"], road_name=(row["road_name"] or "").strip(), highway=row["highway"],
            length_m=row["length_m"], n_images=row["n_images"], rqi=row["rqi"],
            score=row["score"], area=region,
            estimated_frames=max(1, round(row["length_m"] / DUP_RADIUS_M) + 1),
        ))
    items.sort(key=lambda s: (AREAS.index(s.area), HIGHWAY_RANK[s.highway], s.road_name, s.id))
    totals = [AreaTotal(
        area=region, count=sum(s.area == region for s in items),
        estimated_frames=sum(s.estimated_frames for s in items if s.area == region),
    ) for region in AREAS]
    selected = [s for s in items if area is None or s.area == area]
    return SuspectList(items=selected[:max(0, min(limit, MAX_LIMIT))], totals=totals)


def fetch_suspect_segments(db: Session, area: str | None = None, limit: int = 300) -> SuspectList:
    centroid = func.ST_Centroid(RoadSegment.geom)
    query = select(
        RoadSegment.id, RoadSegment.road_name, RoadSegment.highway, RoadSegment.length_m,
        RoadSegment.n_images, RoadSegment.rqi, RoadSegment.score,
        func.ST_X(centroid).label("longitude"), func.ST_Y(centroid).label("latitude"),
    ).where(
        RoadSegment.human_checked.is_(False),
        RoadSegment.n_images >= 5,
        SCALE.at_or_worse(RoadSegment.rqi, SCALE.value_of("fair")),
        RoadSegment.highway.in_(HIGHWAY_RANK),
    )
    rows = (dict(row) for row in db.execute(query).mappings())
    return organize_segments(rows, area, limit)
