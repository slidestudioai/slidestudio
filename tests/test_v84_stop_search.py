"""«To'xtatish» while pictures are being searched: the server stops waiting for the searches at once
(before: every search ran to the end and its rows kept coming to the browser)."""
import asyncio
import time

import pytest

import main

pytestmark = pytest.mark.timeout(30)


class _WS:
    def __init__(self):
        self.sent = []
        self.stop = False

    async def send_json(self, d):
        self.sent.append(d)

    def cancelled(self):
        return self.stop


def test_search_batch_stops_when_the_user_presses_stop(monkeypatch):
    monkeypatch.setattr(main, "_search_images_sync", lambda q, kind, n: (time.sleep(4), [])[1])
    monkeypatch.setattr(main, "SEARCH_STAGGER", 0)
    ws = _WS()

    async def run():
        async def press():
            await asyncio.sleep(0.3)
            ws.stop = True
        t0 = time.monotonic()
        res, _ = await asyncio.gather(main._search_batch(ws, [("cat", "photo"), ("dog", "photo")], stagger=0), press())
        return res, time.monotonic() - t0
    res, took = asyncio.run(run())
    assert took < 2.0, took                                        # not the 4 s of the searches
    assert res == [[], []]
    assert not [m for m in ws.sent if m.get("type") == "search_done"]   # no late «topildi» rows
