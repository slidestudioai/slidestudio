"""v97: the AI chose search results by their title only and never looked at them — unrelated pictures landed on
slides. Now the first results of every photo search are shown to the picture model in one call: each gets "seen",
clear mismatches are removed before the AI chooses. The tool message stays valid JSON (it was cut at 6000 chars)."""
import asyncio
import io
import json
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
    yield
    vz._cache.clear()


class _Client:
    def __init__(self, reply):
        self.calls = []
        outer = self

        class _C:
            async def create(self, **kw):
                outer.calls.append(kw)
                return NS(choices=[NS(message=NS(content=reply), finish_reason="stop")])
        self.chat = NS(completions=_C())


def _fetch(url):
    color = {"a": (200, 0, 0), "b": (0, 200, 0), "c": (0, 0, 200)}[url[-1]]
    return {"data": _png(color), "content_type": "image/png"}


def test_results_are_seen_and_a_clear_mismatch_is_marked():
    client = _Client("I1 :: Registan square in Samarkand, real photo\nI2 :: a company logo on white\n"
                     "I3 :: madrasa tiled facade, photo\nANSWER :: mismatch: I2")
    res = [{"url": "https://x/a", "title": "registan"}, {"url": "https://x/b", "title": "registan logo"},
           {"url": "https://x/c", "title": "registan madrasa"}, {"url": "https://x/d", "title": "not looked at"}]
    n = asyncio.run(vz.see_search_results(client, [("Registan Samarkand", res)], _fetch))
    assert n == 3 and len(client.calls) == 1                       # ONE call for all results
    assert "Registan" in res[0]["seen"] and res[1].get("fits") is False and "seen" not in res[3]
    ordered = main._seen_first(res)
    assert [r["url"] for r in ordered] == ["https://x/a", "https://x/c"]   # the logo is gone; v101: unseen "d" too


def test_the_same_picture_is_not_looked_at_twice():
    client = _Client("I1 :: red square\nANSWER :: ok")
    asyncio.run(vz.see_search_results(client, [("red", [{"url": "https://x/a"}])], _fetch))
    again = [{"url": "https://x/a"}]
    asyncio.run(vz.see_search_results(client, [("red", again)], _fetch))
    assert len(client.calls) == 1 and again[0]["seen"] == "red square"


def test_when_the_picture_model_is_down_results_stay_as_they_were(monkeypatch):
    monkeypatch.setattr(vz, "_down_until", 10 ** 12)
    res = [{"url": "https://x/a"}]
    assert asyncio.run(vz.see_search_results(_Client("x"), [("q", res)], _fetch)) == 0
    assert res == [{"url": "https://x/a"}]


def test_tool_message_is_always_valid_json():
    result = {"query": "q", "results": [{"url": "https://x/" + str(i) * 300, "seen": "s" * 280} for i in range(12)],
              "session_unused_images": [{"url": "https://y/" + "u" * 300} for _ in range(8)]}
    out = main._tool_json(result, 6000)
    assert len(out) <= 6000
    back = json.loads(out)                                          # before: cut in the middle -> broken JSON
    assert back["results"] and back["session_unused_images"] == []


def test_topic_is_in_the_question():
    """v98: the AI searched «betta fish» for a collagen deck — the pictures matched the query but not the topic."""
    from backend.services import vision
    q = vision._see_question("Kollagen va elastin sintezi haqida 10 ta slayd")
    assert "Kollagen va elastin" in q and "even if it matches its search words" in q
    assert vision._see_question("") == vision._SEE_QUESTION


def test_prompt_has_topic_lock():
    from pathlib import Path
    p = (Path(__file__).resolve().parent.parent / "default_system_prompt.txt").read_text(encoding="utf-8")
    assert "TOPIC LOCK" in p
