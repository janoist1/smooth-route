"""Manage personal research-access codes (Magyar Közút data) in the LOCAL DB.

    research_access.py add "Kovács Anna"     # prints the invite link ONCE
    research_access.py list
    research_access.py revoke "Kovács Anna"  # or: revoke 7  (the id)

Only a SHA-256 of each code is stored; a lost link cannot be recovered, only
revoked and replaced. Changes take effect on the public site after
`scripts/publish.py --access-only` (needs PUBLISH_DATABASE_URL), within
about a minute (per-instance lookup cache). See docs/SECURITY.md.
"""
import argparse
import os
import sys
from urllib.parse import quote

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import text  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.services.research_access import generate_code, hash_code  # noqa: E402

DEFAULT_BASE_URL = "https://simaut.hu/"
INVITE_PARAM = "kutatas"


def invite_link(code: str, base_url: str) -> str:
    """`<base>#kutatas=<code>`: a fragment never reaches a server, so the code
    stays out of Vercel request logs and Referer headers."""
    base = base_url.split("#", 1)[0]
    return f"{base}#{INVITE_PARAM}={quote(code, safe='')}"


def add(db, name: str) -> tuple[int, str]:
    name = name.strip()
    if not name:
        raise SystemExit("A name is required (who the code belongs to).")
    clash = db.execute(text(
        "SELECT id FROM research_access WHERE label = :n AND revoked_at IS NULL"), {"n": name}).first()
    if clash:
        raise SystemExit(f"An active code for {name!r} exists (id {clash.id}); revoke it first.")
    code = generate_code()
    row_id = db.execute(text(
        "INSERT INTO research_access (code_hash, label) VALUES (:h, :n) RETURNING id"),
        {"h": hash_code(code), "n": name}).scalar_one()
    db.commit()
    return row_id, code


def list_rows(db) -> list:
    return db.execute(text(
        "SELECT id, label, created_at, revoked_at, last_seen_at FROM research_access ORDER BY id"
    )).fetchall()


def revoke(db, who: str) -> list[int]:
    if who.isdigit():
        rows = db.execute(text(
            "UPDATE research_access SET revoked_at = now() WHERE id = :id AND revoked_at IS NULL "
            "RETURNING id"), {"id": int(who)}).fetchall()
    else:
        rows = db.execute(text(
            "UPDATE research_access SET revoked_at = now() WHERE label = :n AND revoked_at IS NULL "
            "RETURNING id"), {"n": who}).fetchall()
    db.commit()
    return [r.id for r in rows]


def _fmt(value) -> str:
    if not value:
        return "-"
    return value.strftime("%Y-%m-%d %H:%M") if hasattr(value, "strftime") else str(value)[:16]


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p_add = sub.add_parser("add", help="create a code and print the invite link once")
    p_add.add_argument("name")
    p_add.add_argument("--base-url", default=os.environ.get("RESEARCH_INVITE_BASE_URL", DEFAULT_BASE_URL),
                       help=f"site the link opens (default {DEFAULT_BASE_URL})")
    sub.add_parser("list", help="list codes (never the codes themselves)")
    p_rev = sub.add_parser("revoke", help="revoke by name or id")
    p_rev.add_argument("who")
    args = ap.parse_args(argv)
    if settings.PUBLIC_READ_ONLY:
        ap.error("manage research access against the local full backend DB")

    from app.core.database import SessionLocal

    db = SessionLocal()
    try:
        if args.cmd == "add":
            row_id, code = add(db, args.name)
            print(f"Created research access #{row_id} for {args.name.strip()}.")
            print("Invite link (shown only now; send it privately):")
            print(f"  {invite_link(code, args.base_url)}")
            print("Live after: scripts/publish.py --access-only (PUBLISH_DATABASE_URL set).")
        elif args.cmd == "list":
            rows = list_rows(db)
            if not rows:
                print("No research-access codes.")
            for r in rows:
                state = f"revoked {_fmt(r.revoked_at)}" if r.revoked_at else "active"
                print(f"#{r.id:<4} {r.label or '-':<30} created {_fmt(r.created_at)}  "
                      f"last seen {_fmt(r.last_seen_at)}  {state}")
        else:
            ids = revoke(db, args.who)
            if not ids:
                raise SystemExit(f"No active code matches {args.who!r}.")
            print(f"Revoked #{', #'.join(map(str, ids))}. "
                  "Live after: scripts/publish.py --access-only.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
