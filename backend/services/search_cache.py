"""v131: found pictures are kept in public.image_search_cache, so a server restart (or a second worker) does not ask the
free picture sites the same thing again. Only links and titles are kept, never the pictures; no user is written there.

Keys: sha256(kind | limit | query) + filter_version. A new filter rule = FILTER_VERSION + 1 = old rows are not read any more.
«Nothing found» is NOT written: a site that was down for a minute must not hide the pictures for a week.
Without the table (or without Supabase) everything works as before: memory only.
"""
from __future__ import annotations

import hashlib
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, List, Optional

FILTER_VERSION = 2        # 2: photos of posters / museum stands go last (v132)
TTL_DAYS = 7
_state = {"ok": True, "checked": 0.0}
_get_sb: Callable[[], Any] = lambda: None


def configure(supabase_getter: Callable[[], Any]) -> None:
    global _get_sb
    _get_sb = supabase_getter


def key_of(query: str, kind: str, limit: int) -> str:
    return hashlib.sha256(f"{kind}|{limit}|{' '.join(query.lower().split())}".encode()).hexdigest()


def _db():
    if not _state["ok"] and time.time() - _state["checked"] < 600:
        return None
    return _get_sb()


def _off(e: Exception) -> None:
    if _state["ok"]:
        print(f"[IMG-CACHE] o'chirildi (10 daqiqa), faqat xotira: {str(e)[:140]}")
    _state.update(ok=False, checked=time.time())


def get(query: str, kind: str, limit: int) -> Optional[List[dict]]:
    sb = _db()
    if not sb:
        return None
    try:
        rows = (sb.table("image_search_cache").select("results").eq("query_hash", key_of(query, kind, limit))
                .eq("filter_version", FILTER_VERSION).gt("expires_at", datetime.now(timezone.utc).isoformat())
                .limit(1).execute().data or [])
        _state["ok"] = True
    except Exception as e:
        _off(e)
        return None
    res = rows[0].get("results") if rows else None
    return [x for x in res if isinstance(x, dict) and x.get("url")] or None if isinstance(res, list) else None


def put(query: str, kind: str, limit: int, results: List[dict]) -> None:
    sb = _db() if results else None
    if not sb:
        return
    keep = [{k: r.get(k) for k in ("url", "thumb", "title", "width", "height", "source")} for r in results
            if len(str(r.get("url") or "")) < 1500]
    try:
        sb.table("image_search_cache").upsert({
            "query_hash": key_of(query, kind, limit), "filter_version": FILTER_VERSION, "kind": kind, "results": keep,
            "expires_at": (datetime.now(timezone.utc) + timedelta(days=TTL_DAYS)).isoformat(),
        }, on_conflict="query_hash").execute()
    except Exception as e:
        _off(e)
