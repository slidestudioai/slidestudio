"""One AI turn at a time per ACCOUNT — across every server process and every device.

main.py already allows one turn per user, but its counter lives in the memory of ONE worker process. With two workers
(Render: 2 on 512 MB) the computer and the phone of the same account could land on different workers and run two AI
turns at once: both passed the balance check (up to MAX_DEBT_PAGES of debt) and both rebuilt the same deck.

The lock is a row in public.ai_turn_locks (SUPABASE_SCHEMA.sql, section 23), taken and given back by two SQL
functions. It expires by itself (`ttl`) if a worker dies in the middle of a turn. When the functions are not installed
yet (or the database does not answer in time) the turn is allowed: the per-worker guard still applies, nothing gets
worse than before.
"""
from __future__ import annotations

import asyncio
import threading
import time
import uuid
from typing import Any, Callable, Dict, Optional

_state: Dict[str, Any] = {"off": False, "warned": False}
_holders: Dict[str, str] = {}                 # user -> holder id of the turn this worker runs
_lock = threading.Lock()


def _missing(err: Exception) -> bool:
    m = str(err).lower()
    return "pgrst202" in m or "could not find the function" in m or ("ai_turn_lock" in m and "does not exist" in m)


def _acquire_sync(sb: Any, uid: str, holder: str, ttl: int) -> Optional[bool]:
    try:
        r = sb.rpc("ai_turn_lock", {"p_user_id": uid, "p_holder": holder, "p_seconds": int(ttl)}).execute()
    except Exception as e:
        if _missing(e):
            _state["off"] = True
            if not _state["warned"]:
                _state["warned"] = True
                print("[TURN-LOCK] ⚠️ public.ai_turn_lock yo'q (SUPABASE_SCHEMA.sql 23-bo'lim) — faqat jarayon ichidagi himoya.")
        else:
            print(f"[TURN-LOCK] {type(e).__name__}: {str(e)[:120]}")
        return None
    d = r.data
    if isinstance(d, list):
        d = d[0] if d else None
    if isinstance(d, dict):
        d = next(iter(d.values()), None)
    return bool(d)


async def acquire(get_sb: Callable[[], Any], uid: str, ttl: int, timeout: float = 2.0) -> bool:
    """True = this turn may run. False = another turn of the same account is running (on any server / device)."""
    uid = str(uid or "")
    if not uid or uid.startswith(("dev-", "anon-", "guest-")) or _state["off"]:
        return True
    sb = get_sb()
    if not sb:
        return True
    holder = uuid.uuid4().hex
    fut = asyncio.ensure_future(asyncio.to_thread(_acquire_sync, sb, uid, holder, lock_seconds(ttl)))
    try:
        ok = await asyncio.wait_for(asyncio.shield(fut), timeout)
    except asyncio.TimeoutError:
        # v96: the database answered late. Before, the lock it then took had no owner here: nobody gave it back,
        # and every later message of this account got «AI hali javob yozyapti» for the whole ttl (6-11 min).
        # Now a late lock is given back as soon as it arrives (the turn already runs without it).
        def _late(f, _sb=sb, _u=uid, _h=holder):
            try:
                got = f.result()
            except BaseException:            # cancelled (loop shutting down) or failed: nothing was taken
                return
            if got:
                threading.Thread(target=_unlock_sync, args=(_sb, _u, _h), daemon=True).start()
        fut.add_done_callback(_late)
        print("[TURN-LOCK] baza javob bermadi — ruxsat berildi")
        return True
    if ok is None:                            # not installed / error: never block a paying user because of the lock
        return True
    if ok:
        with _lock:
            _holders[uid] = holder
        _start_beat(sb, uid, holder, ttl)
    return bool(ok)


BEAT_TTL = 90                 # v99: the lock lives this long without a heartbeat
BEAT_EVERY = 30               # … and is renewed this often while the turn runs


def _start_beat(sb: Any, uid: str, holder: str, ttl: int) -> None:
    """v99: the server fell over mid-turn (out of memory) and the lock stayed for the whole ttl (6 min of
    «AI hali javob yozyapti»). Now the lock is short and renewed while this worker really runs the turn,
    so a dead worker frees the account within BEAT_TTL seconds."""
    if ttl <= BEAT_TTL:
        return

    async def beat() -> None:
        left = float(ttl)
        while left > 0:
            await asyncio.sleep(BEAT_EVERY)
            left -= BEAT_EVERY
            with _lock:
                if _holders.get(uid) != holder:
                    return
            try:
                await asyncio.to_thread(_acquire_sync, sb, uid, holder, int(min(BEAT_TTL, left + 10)))
            except Exception:
                pass
    try:
        asyncio.get_running_loop().create_task(beat())
    except RuntimeError:
        pass


def lock_seconds(ttl: int) -> int:
    """What the database row gets first: short when the heartbeat keeps it alive."""
    return int(min(ttl, BEAT_TTL))


def release(get_sb: Callable[[], Any], uid: str) -> None:
    """Gives the lock back (in the background — never slows the answer down)."""
    uid = str(uid or "")
    with _lock:
        holder = _holders.pop(uid, None)
    if not holder or _state["off"]:
        return
    sb = get_sb()
    if not sb:
        return

    threading.Thread(target=_unlock_sync, args=(sb, uid, holder), daemon=True).start()


def _unlock_sync(sb: Any, uid: str, holder: str) -> None:
    for attempt in range(3):                  # v96: one failed call used to keep the lock for the whole ttl
        try:
            sb.rpc("ai_turn_unlock", {"p_user_id": uid, "p_holder": holder}).execute()
            return
        except Exception as e:
            print(f"[TURN-LOCK] unlock ({attempt + 1}/3): {str(e)[:120]}")
            time.sleep(1.0 + attempt)
