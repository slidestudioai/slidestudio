"""v84: one AI turn per ACCOUNT across every worker and device (backend/services/turn_lock.py + SQL ai_turn_lock)."""
import asyncio
import threading
import time
from types import SimpleNamespace as NS

import pytest

from backend.services import turn_lock


class FakeDB:
    """public.ai_turn_lock / ai_turn_unlock as the SQL functions behave."""
    def __init__(self, missing=False):
        self.locks, self.missing, self.mx = {}, missing, threading.Lock()

    def rpc(self, name, args):
        db = self

        def execute():
            if db.missing:
                raise RuntimeError("PGRST202 Could not find the function public.ai_turn_lock")
            with db.mx:
                uid, holder = args["p_user_id"], args["p_holder"]
                if name == "ai_turn_lock":
                    cur = db.locks.get(uid)
                    if cur is None or cur[1] < time.time() or cur[0] == holder:
                        db.locks[uid] = (holder, time.time() + args["p_seconds"])
                        return NS(data=True)
                    return NS(data=False)
                if db.locks.get(uid, ("",))[0] == holder:
                    db.locks.pop(uid, None)
                return NS(data=None)
        return NS(execute=execute)


@pytest.fixture(autouse=True)
def _clean():
    turn_lock._state.update(off=False, warned=False)
    turn_lock._holders.clear()
    yield
    turn_lock._state.update(off=False, warned=False)
    turn_lock._holders.clear()


def run(coro):
    return asyncio.run(coro)


def test_second_device_waits_until_the_first_turn_ends():
    db = FakeDB()
    assert run(turn_lock.acquire(lambda: db, "u1", 300)) is True          # computer
    assert run(turn_lock.acquire(lambda: db, "u1", 300)) is False         # phone, at the same time (any worker)
    assert run(turn_lock.acquire(lambda: db, "u2", 300)) is True          # another account is not affected
    turn_lock.release(lambda: db, "u1")
    for _ in range(50):
        if "u1" not in db.locks:
            break
        time.sleep(0.02)
    assert run(turn_lock.acquire(lambda: db, "u1", 300)) is True          # free again


def test_a_lock_left_by_a_dead_worker_expires():
    db = FakeDB()
    db.locks["u1"] = ("dead-worker", time.time() - 1)
    assert run(turn_lock.acquire(lambda: db, "u1", 300)) is True


def test_not_installed_or_no_database_never_blocks():
    db = FakeDB(missing=True)
    assert run(turn_lock.acquire(lambda: db, "u1", 300)) is True
    assert run(turn_lock.acquire(lambda: db, "u1", 300)) is True          # the per-worker guard still applies in main.py
    assert run(turn_lock.acquire(lambda: None, "u9", 300)) is True
    assert run(turn_lock.acquire(lambda: db, "dev-user", 300)) is True


class SlowDB(FakeDB):
    """The database answers after `delay` seconds (a busy free-plan database)."""
    def __init__(self, delay):
        super().__init__()
        self.delay = delay

    def rpc(self, name, args):
        inner = super().rpc(name, args)
        if name != "ai_turn_lock":
            return inner

        def execute():
            time.sleep(self.delay)
            return inner.execute()
        return NS(execute=execute)


def test_a_lock_taken_after_the_timeout_is_given_back():
    # v96: the turn ran without the lock (timeout), the late lock had no owner and blocked the account for minutes
    db = SlowDB(0.3)

    async def go():
        ok = await turn_lock.acquire(lambda: db, "u1", 300, timeout=0.05)
        await asyncio.sleep(1.2)
        return ok
    assert run(go()) is True
    for _ in range(50):
        if "u1" not in db.locks:
            break
        time.sleep(0.02)
    assert "u1" not in db.locks
    assert run(turn_lock.acquire(lambda: FakeDB(), "u1", 300)) is True


def test_unlock_is_retried_when_the_database_fails_once():
    db = FakeDB()
    assert run(turn_lock.acquire(lambda: db, "u1", 300)) is True
    real, calls = db.rpc, []

    def flaky(name, args):
        if name == "ai_turn_unlock":
            calls.append(1)
            if len(calls) == 1:
                return NS(execute=lambda: (_ for _ in ()).throw(RuntimeError("network")))
        return real(name, args)
    db.rpc = flaky
    turn_lock.release(lambda: db, "u1")
    for _ in range(200):
        if "u1" not in db.locks:
            break
        time.sleep(0.02)
    assert "u1" not in db.locks and len(calls) == 2


def test_v99_short_lock_renewed_while_the_turn_runs(monkeypatch):
    """A dead worker keeps the account locked only BEAT_TTL seconds; a live one renews the lock."""
    monkeypatch.setattr(turn_lock, "BEAT_EVERY", 0.05)
    db = FakeDB()

    async def go():
        assert await turn_lock.acquire(lambda: db, "u1", 300) is True
        first = db.locks["u1"][1] - time.time()
        assert first <= turn_lock.BEAT_TTL + 1                            # short, not 300 s
        await asyncio.sleep(0.2)                                          # heartbeats
        renewed = db.locks["u1"][1]
        turn_lock.release(lambda: db, "u1")
        await asyncio.sleep(0.2)
        return renewed, first
    renewed, first = run(go())
    assert renewed > time.time() + turn_lock.BEAT_TTL - 5                 # the heartbeat pushed it forward
    assert "u1" not in db.locks


def test_v99_crashed_worker_frees_the_account_soon():
    db = FakeDB()
    assert run(turn_lock.acquire(lambda: db, "u1", 360)) is True           # loop ends: no heartbeat (worker «died»)
    holder, until = db.locks["u1"]
    assert until - time.time() <= turn_lock.BEAT_TTL + 1
