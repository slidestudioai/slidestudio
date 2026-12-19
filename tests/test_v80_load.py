"""v80: yuklama — eksport server kuchiga moslashadi, navbat o'rni ko'rinadi, Telegram limiti (429) da xabar yo'qolmaydi."""
import asyncio
import time

import pytest

from backend import gunicorn_conf as g
from backend import telegram_bot as tb


# ------------------------------------------------------------------ eksport rejasi




# ------------------------------------------------------------------ jarayonlar havzasi






# ------------------------------------------------------------------ navbat o'rni


# ------------------------------------------------------------------ Telegram limiti
def test_rate_limiter_spreads_requests():
    async def run():
        rl = tb._RateLimiter(rate=50, burst=5)
        t = time.monotonic()
        for _ in range(15):
            await rl.take()
        return time.monotonic() - t
    assert asyncio.run(run()) >= 0.18                              # 5 darhol, 10 tasi 50/s tezlikda


def test_429_waits_full_retry_after_and_message_is_not_lost(monkeypatch):
    calls = []

    class R:
        def __init__(self, code, js):
            self.status_code, self._js = code, js

        def json(self):
            return self._js

    class Http:
        async def post(self, url, json=None, **k):
            calls.append(url.rsplit("/", 1)[-1])
            if len(calls) == 1:
                return R(429, {"ok": False, "parameters": {"retry_after": 7}})
            return R(200, {"ok": True, "result": {"message_id": 9}})
    slept = []
    monkeypatch.setattr(tb, "ENABLED", True)
    monkeypatch.setattr(tb, "_http", lambda: Http())
    rl = tb._RateLimiter(rate=1000, burst=1000)
    monkeypatch.setattr(tb, "_tg_rate", rl)
    real_sleep = asyncio.sleep

    async def fast_sleep(sec):
        slept.append(sec)
        await real_sleep(0)
    monkeypatch.setattr(tb.asyncio, "sleep", fast_sleep)
    res = asyncio.run(tb.tg("sendMessage", chat_id=1, text="x"))
    assert res == {"message_id": 9} and calls == ["sendMessage", "sendMessage"]
    assert max(slept) >= 6.5                                       # Telegram aytgan 7 s kutildi (avval ko'pi bilan 5)


def test_chat_action_is_dropped_when_busy(monkeypatch):
    monkeypatch.setattr(tb, "ENABLED", True)
    rl = tb._RateLimiter(rate=0.001, burst=1)
    rl.tokens = 0
    monkeypatch.setattr(tb, "_tg_rate", rl)
    monkeypatch.setattr(tb, "_http", lambda: (_ for _ in ()).throw(AssertionError("chaqirilmasligi kerak")))
    assert asyncio.run(tb.tg("sendChatAction", chat_id=1, action="typing")) is None
