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
