"""v83: bot / Mini App «voronka» (funnel) — WHERE new users stop, per day, for the admin panel.

Before, the owner could only guess from the balances whether anybody used the bot. Now each step is counted:
  start        /start pressed
  new_btn      «🆕 Yangi slayd» pressed
  topic_direct a topic typed right after /start (no deck open) — a deck is started at once
  ask_new      the bot asked to press «🆕 Yangi slayd» first (a deck was open)
  topic        a deck generation started
  deck_ok      a deck was made and sent
  no_pages     refused: not enough pages
  deck_fail    the AI / export failed
  miniapp      the Mini App was opened (signed in)
Counts are kept in RAM and written in batches (one small upsert per event per ~30 s), so the bot is never slowed down.
Table + function: SUPABASE_SCHEMA.sql section 22 (funnel_daily, funnel_bump). Without them nothing breaks.
"""
from __future__ import annotations

import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

EVENTS = ("start", "new_btn", "topic_direct", "ask_new", "topic", "deck_ok", "no_pages", "deck_fail", "miniapp")
FLUSH_SEC = 30.0
_pending: Dict[Tuple[str, str], int] = {}
_lock = threading.Lock()
_state = {"flushed": 0.0, "flushing": False, "warned": False}
_deps: Dict[str, Callable[..., Any]] = {}


def configure(get_supabase: Callable[[], Any]) -> None:
    _deps["sb"] = get_supabase


def _sb():
    fn = _deps.get("sb")
    return fn() if fn else None


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def bump(event: str, n: int = 1) -> None:
    """Count one step (never raises, never waits for the DB)."""
    if event not in EVENTS:
        return
    with _lock:
        k = (_today(), event)
        _pending[k] = _pending.get(k, 0) + int(n)
    if time.time() - _state["flushed"] > FLUSH_SEC and not _state["flushing"]:
        threading.Thread(target=flush, daemon=True).start()


def flush() -> int:
    """Writes the counted steps to the DB. Returns how many (day, event) rows were written."""
    sb = _sb()
    if not sb or _state["flushing"]:
        return 0
    _state["flushing"] = True
    _state["flushed"] = time.time()
    with _lock:
        items = list(_pending.items())
        _pending.clear()
    done = 0
    try:
        for (day, event), n in items:
            try:
                sb.rpc("funnel_bump", {"p_day": day, "p_event": event, "p_n": int(n)}).execute()
            except Exception:
                try:                                   # the SQL function is not installed yet: plain read + write
                    rows = sb.table("funnel_daily").select("n").eq("day", day).eq("event", event).limit(1).execute().data or []
                    if rows:
                        sb.table("funnel_daily").update({"n": int(rows[0].get("n") or 0) + n}).eq("day", day).eq("event", event).execute()
                    else:
                        sb.table("funnel_daily").insert({"day": day, "event": event, "n": n}).execute()
                except Exception as e:
                    if not _state["warned"]:
                        _state["warned"] = True
                        print(f"[FUNNEL] ⚠️ funnel_daily jadvali yo'q — SUPABASE_SCHEMA.sql 22-bo'lim: {str(e)[:100]}")
                    with _lock:                         # keep the count for the next try
                        _pending[(day, event)] = _pending.get((day, event), 0) + n
                    continue
            done += 1
    finally:
        _state["flushing"] = False
    return done


def stats(days: int = 7) -> Dict[str, Any]:
    """Totals and per-day numbers for the last `days` days (the not-yet-written RAM counts included)."""
    days = max(1, min(60, int(days)))
    since = (datetime.now(timezone.utc).date() - timedelta(days=days - 1)).isoformat()
    by_day: Dict[str, Dict[str, int]] = {}
    sb = _sb()
    ok = True
    if sb:
        try:
            for r in sb.table("funnel_daily").select("day,event,n").gte("day", since).execute().data or []:
                d = str(r.get("day"))[:10]
                by_day.setdefault(d, {})[str(r.get("event"))] = int(r.get("n") or 0)
        except Exception:
            ok = False
    with _lock:
        for (d, e), n in _pending.items():
            if d >= since:
                by_day.setdefault(d, {})[e] = by_day.get(d, {}).get(e, 0) + n
    total = {e: sum(v.get(e, 0) for v in by_day.values()) for e in EVENTS}
    days_list: List[Dict[str, Any]] = [dict({"day": d}, **{e: by_day[d].get(e, 0) for e in EVENTS}) for d in sorted(by_day, reverse=True)]
    return {"days": days, "total": total, "by_day": days_list, "table_ok": ok}
