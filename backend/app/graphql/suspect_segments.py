"""Admin-only suspect segment list for the owner's labelling pass."""
from enum import Enum

import strawberry

from app.graphql.permissions import IsAdmin
from app.graphql.resolver_helpers import get_db_session
from app.services.suspect_segments import fetch_suspect_segments


@strawberry.enum
class SuspectArea(Enum):
    BUDAPEST = "budapest"
    OTHER = "other"


@strawberry.type
class SuspectSegment:
    id: strawberry.ID
    road_name: str
    highway: str
    length_m: float
    n_images: int
    rqi: int
    score: float | None
    area: SuspectArea
    estimated_frames: int


@strawberry.type
class SuspectAreaTotal:
    area: SuspectArea
    count: int
    estimated_frames: int


@strawberry.type
class SuspectSegmentList:
    items: list[SuspectSegment]
    totals: list[SuspectAreaTotal]


@strawberry.type
class SuspectSegmentsQuery:
    @strawberry.field(permission_classes=[IsAdmin])
    def suspect_segments(self, area: SuspectArea | None = None, limit: int = 300) -> SuspectSegmentList:
        """Unchecked main roads rated fair or worse; Budapest first. Totals are unbounded."""
        db = get_db_session()
        try:
            result = fetch_suspect_segments(db, area.value if area else None, limit)
        finally:
            db.close()
        return SuspectSegmentList(
            items=[SuspectSegment(
                id=strawberry.ID(s.id), road_name=s.road_name, highway=s.highway,
                length_m=s.length_m, n_images=s.n_images, rqi=s.rqi, score=s.score,
                area=SuspectArea(s.area), estimated_frames=s.estimated_frames,
            ) for s in result.items],
            totals=[SuspectAreaTotal(
                area=SuspectArea(t.area), count=t.count, estimated_frames=t.estimated_frames,
            ) for t in result.totals],
        )
