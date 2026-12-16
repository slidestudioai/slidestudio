"""v101: «Topilgan rasmlarni ko'rib bo'lmadi — nomi bo'yicha tanlanadi». 12 downloads + one model call with every
picture did not fit in the time budget and the whole check was dropped. Now the pictures go in small parallel
batches; a batch that is too slow is dropped alone, the others are kept."""
import asyncio
import io
from types import SimpleNamespace as NS

import pytest

from backend.services import vision as vz


def _png(i):
    from PIL import Image
    out = io.BytesIO()
    Image.new("RGB", (300, 200), ((i * 37) % 256, (i * 91) % 256, (i * 53) % 256)).save(out, "PNG")
    return out.getvalue()


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    vz._cache.clear()
    monkeypatch.setattr(vz, "_down_until", 0.0)
    monkeypatch.setattr(vz, "VISION_SEARCH_TIMEOUT", 3.0)
    monkeypatch.setattr(vz, "VISION_SEARCH_BATCH", 3)
    yield
    vz._cache.clear()


class _Client:
    """The batch whose first picture label says «slow» never answers in time."""
    def __init__(self):
        self.calls = 0
        outer = self

        class _C:
            async def create(self, **kw):
                outer.calls += 1
                content = kw["messages"][1]["content"]
                labels = [c["text"] for c in content if c.get("type") == "text" and c["text"].startswith("I")]
                if "slow" in labels[0]:
                    await asyncio.sleep(10)
                reply = "\n".join(f"I{i} :: a real photo of the subject" for i in range(1, len(labels) + 1))
                return NS(choices=[NS(message=NS(content=reply + "\nANSWER :: mismatch: I2"), finish_reason="stop")])
        self.chat = NS(completions=_C())


def _fetch(url):
    return {"data": _png(int(url.rsplit("/", 1)[1])), "content_type": "image/png"}


def test_pictures_are_checked_in_parallel_batches_and_a_slow_batch_does_not_drop_the_rest(monkeypatch):
    monkeypatch.setattr(vz, "VISION_SEARCH_PER_QUERY", 3)
    client = _Client()
    groups = [("fast one", [{"url": f"https://x/{i}"} for i in range(1, 4)]),
              ("slow two", [{"url": f"https://x/{i}"} for i in range(4, 7)])]
    n = asyncio.run(asyncio.wait_for(vz.see_search_results(client, groups, _fetch), timeout=8))
    assert client.calls == 2                                         # two batches, sent at the same time
    fast, slow = groups[0][1], groups[1][1]
    assert n == 3 and all(r.get("seen") for r in fast)               # the fast batch is kept
    assert fast[1].get("fits") is False                              # mismatch numbers are per batch
    assert not any(r.get("seen") for r in slow)                      # the slow one is dropped alone
