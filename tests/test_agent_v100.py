"""v100: the AI works like an agent — the picture model picks the best photo of every search and says where its
subject is; a new deck's pictures (server pre-search) are seen too; a deck the AI built is checked once for free."""
import asyncio
import io
from types import SimpleNamespace as NS

import pytest

import main
from backend.services import vision as vz


def _png(color):
    from PIL import Image
    out = io.BytesIO()
    Image.new("RGB", (400, 300), color).save(out, "PNG")
    return out.getvalue()


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    vz._cache.clear()
    monkeypatch.setattr(vz, "_down_until", 0.0)
    main._AUTO_CHECK_ARM.clear()
    yield
    vz._cache.clear()
    main._AUTO_CHECK_ARM.clear()


class _Client:
    def __init__(self, reply):
        self.calls = []
        outer = self

        class _C:
            async def create(self, **kw):
                outer.calls.append(kw)
                if kw.get("response_format"):                                   # pre-search query writer
                    return NS(choices=[NS(message=NS(content='{"queries": ["collagen fibers"]}'), finish_reason="stop")])
                return NS(choices=[NS(message=NS(content=reply), finish_reason="stop")])
        self.chat = NS(completions=_C())


COLORS = {"a": (200, 0, 0), "b": (0, 200, 0), "c": (0, 0, 200), "d": (90, 90, 90)}


def _fetch(url):
    return {"data": _png(COLORS[url[-1]]), "content_type": "image/png"}


def test_best_pick_and_focus_are_read():
    client = _Client("I1 :: collagen fibers under a microscope, photo. focus: left\n"
                     "I2 :: betta fish in a tank, photo. focus: center\n"
                     "I3 :: skin layers diagram, drawing. focus: top\n"
                     "ANSWER :: mismatch: I2; best: I3")
    res = [{"url": "https://x/a"}, {"url": "https://x/b"}, {"url": "https://x/c"}]
    asyncio.run(vz.see_search_results(client, [("collagen", res)], _fetch, topic="Kollagen va elastin"))
    assert res[0]["focus"] == "left" and res[2]["focus"] == "top"
    assert res[1]["fits"] is False and res[2]["best"] is True and not res[0].get("best")
    assert [r["url"] for r in main._seen_first(res)] == ["https://x/c", "https://x/a"]      # best first, fish gone
    q = client.calls[0]["messages"]
    assert "Kollagen va elastin" in str(q) and "best" in str(q)


def test_all_looked_at_are_wrong_means_no_picture():
    res = [{"url": "1", "seen": "fish", "fits": False}, {"url": "2", "seen": "fish", "fits": False}, {"url": "3"}]
    assert main._seen_first(res) == []          # unseen ones from the same bad search are not used either


def test_new_deck_presearch_pictures_are_seen(monkeypatch):
    client = _Client("I1 :: betta fish, photo. focus: center\nI2 :: collagen fibres, photo. focus: right\n"
                     "ANSWER :: mismatch: I1; best: I2")
    monkeypatch.setattr(main, "_search_images_sync", lambda q, kind="photo", n=12: [])
    monkeypatch.setattr(main, "_fetch_image_sync", _fetch)
    async def batch(ws, jobs, per_query=8):
        return [[{"url": "https://x/a", "title": "t"}, {"url": "https://x/b", "title": "t"}] for _ in jobs]
    monkeypatch.setattr(main, "_search_batch", batch)
    out = asyncio.run(main._deep_presearch(client, "Kollagen va elastin haqida 5 ta slayd", 1, None, {}, uid="u1"))
    assert "https://x/b" in out and "[BEST]" in out and "focus: right" in out
    assert "https://x/a" not in out                                     # the off-topic picture never reaches the AI


def test_auto_check_is_free_once_after_a_build():
    d_build, d_check = {"prompt": "5 ta slayd"}, {"prompt": "check", "auto_check": True}
    assert main._auto_check_bill("u1", d_check, 3, 2) == (3, 2)      # no build before: a fake «check» is billed
    assert main._auto_check_bill("u1", d_build, 5, 1) == (5, 1)      # the build is billed and arms one free check
    assert main._auto_check_armed("u1", d_check) is True
    assert main._auto_check_bill("u1", d_check, 2, 1) == (0, 0)      # the AI fixing its own work: free
    assert main._auto_check_bill("u1", d_check, 2, 1) == (2, 1)      # only once
    assert main._auto_check_bill("u2", {"prompt": "x"}, 1, 0) == (1, 0) and "u2" not in main._AUTO_CHECK_ARM


def test_auto_check_note_reaches_the_ai():
    msgs = [{"role": "user", "content": "check"}]
    t = main._Turn() if hasattr(main, "_Turn") else NS(n_vision=0)
    asyncio.run(main._vision_prepass(None, None, t, {"auto_check": True}, "chat", "check", "u1", msgs))
    assert "[AUTO-CHECK" in msgs[-1]["content"] and "Do NOT rebuild good slides" in msgs[-1]["content"]
