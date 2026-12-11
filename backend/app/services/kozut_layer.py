"""The compact national Magyar Közút layer (kozut.layer, migration 0017).

Derived from the full local import (kozut.meres): one row per measured 100 m
section with a valid IRI, only the columns the map shows, geometry simplified
by ~2 m. This is what the public site serves to research participants and
admins (published by publish.py --with-kozut); kozut.meres stays local.
"""
from __future__ import annotations

from sqlalchemy import text

# ~2 m: invisible at the segment zooms, roughly halves the vertex count.
SIMPLIFY_DEG = 0.00002

REFRESH_SQL = f"""
    INSERT INTO kozut.layer (section, road_number, iri, rut_m, measured, geom)
    SELECT region || ':' || rid, kszam, irij::float8, nyvertj::float8,
           NULLIF(greatest(NULLIF(roadev, ''), NULLIF(rstev, '')), ''),
           ST_Multi(ST_CollectionExtract(ST_Simplify(geom, {SIMPLIFY_DEG}, true), 2))
    FROM kozut.meres
    WHERE irij IS NOT NULL AND irij >= 0 AND kszam IS NOT NULL
      AND geom IS NOT NULL AND NOT ST_IsEmpty(geom)
"""


def refresh_kozut_layer(conn) -> int:
    """Rebuild kozut.layer from kozut.meres; returns the row count."""
    conn.execute(text("TRUNCATE kozut.layer RESTART IDENTITY"))
    conn.execute(text(REFRESH_SQL))
    # Simplification can empty a tiny piece; drop those.
    conn.execute(text("DELETE FROM kozut.layer WHERE ST_IsEmpty(geom)"))
    conn.execute(text("ANALYZE kozut.layer"))
    return int(conn.execute(text("SELECT count(*) FROM kozut.layer")).scalar() or 0)
