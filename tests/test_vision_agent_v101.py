"""v101 «like an AI agent»: the text model reads ALL search result titles and picks which pictures to look at;
a picture that does not fit is replaced by another pick; a search where nothing fits is searched again."""
import asyncio
import io
import json
from types import SimpleNamespace as NS

import pytest

from backend.services import vision as vz


def _png(i):
    from PIL import Image
    out = io.BytesIO()
    Image.new("RGB", (300, 200), ((i * 37) % 256, (i * 91) % 256, (i * 53) % 256)).save(out, "PNG")
    return out.getvalue()


def _fetch(url):
    return {"data": _png(int(url.rsplit("/", 1)[1])), "content_type": "image/png"}


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    vz._cache.clear()
    monkeypatch.setattr(vz, "_down_until", 0.0)
    monkeypatch.setattr(vz, "VISION_SEARCH_TIMEOUT", 40.0)
    monkeypatch.setattr(vz, "VISION_SEARCH_PER_QUERY", 2)
    monkeypatch.setattr(vz, "VISION_SEARCH_NEED", 2)
    yield
    vz._cache.clear()


class _Agent:
    """picker: answers with `picks` (a list, one reply per picker call); vision: pictures whose url number is in
    `bad` are a mismatch."""
    def __init__(self, picks, bad=()):
        self.picks, self.bad, self.looked, self.pick_calls = list(picks), set(bad), [], []
        outer = self

        class _C:
            async def create(self, **kw):
                if kw.get("response_format"):                       # the picker (text model)
                    outer.pick_calls.append(kw["messages"][1]["content"])
                    reply = outer.picks.pop(0) if outer.picks else {}
                    return NS(choices=[NS(message=NS(content=json.dumps(reply)), finish_reason="stop")])
                content = kw["messages"][1]["content"]
                nums = [int(c["text"].split("#")[1]) for c in content if c.get("type") == "text" and "#" in c["text"]]
                outer.looked.extend(nums)
                lines = [f"I{i} :: photo number {n}" for i, n in enumerate(nums, 1)]
                badi = [f"I{i}" for i, n in enumerate(nums, 1) if n in outer.bad]
                return NS(choices=[NS(message=NS(content="\n".join(lines) + "\nANSWER :: mismatch: " + ", ".join(badi)),
                                      finish_reason="stop")])
        self.chat = NS(completions=_C())


def _res(nums, title="x"):
    return [{"url": f"https://x/{n}", "title": f"{title} #{n}", "width": 1600, "height": 1000, "source": "pexels"} for n in nums]


@pytest.fixture(autouse=True)
def _labels(monkeypatch):
    # put the url number into the label so the fake vision model knows which picture it got
    real = vz.prepare

    async def prepare(raw, *a, **k):
        for r in raw:
            r["label"] = r["label"] + " #" + r["src"].rsplit("/", 1)[1]
        return await real(raw, *a, **k)
    monkeypatch.setattr(vz, "prepare", prepare)


def test_the_picker_reads_all_titles_and_chooses_later_results():
    res = _res(range(1, 11), "BMW")
    agent = _Agent([{"look": {"S1": [7, 9]}}])
    asyncio.run(vz.see_search_results(agent, [("BMW M car", res)], _fetch, topic="BMW M"))
    assert "10. BMW #10" in agent.pick_calls[0]                     # it saw every title, not only the first 4
    assert sorted(agent.looked) == [7, 9]                           # and only the chosen ones were looked at
    assert res[6]["seen"] and res[8]["seen"] and "seen" not in res[0]


def test_a_picture_that_does_not_fit_is_replaced_by_another_pick():
    res = _res(range(1, 11))
    agent = _Agent([{"look": {"S1": [1, 2]}}, {"look": {"S1": [5]}}], bad={2})
    asyncio.run(vz.see_search_results(agent, [("q", res)], _fetch))
    assert agent.looked == [1, 2, 5]
    assert "does NOT fit" in agent.pick_calls[1]                    # the picker is told which one failed
    assert res[1].get("fits") is False and res[4]["seen"] and res[4].get("fits") is not False


def test_nothing_fits_and_nothing_left_the_agent_searches_again():
    res = _res([1, 2, 3])
    agent = _Agent([{"look": {"S1": [1, 2]}}, {"search": {"S1": "bmw m3 track"}}], bad={1, 2, 3})
    asked = []

    async def research(q, gi):
        asked.append((q, gi))
        return _res([21, 22, 23], "bmw m3")
    steps = []

    async def on_step(t):
        steps.append(t)
    asyncio.run(vz.see_search_results(agent, [("q", res)], _fetch, research=research, on_step=on_step))
    assert asked == [("bmw m3 track", 0)]
    assert any("mos kelmadi" in t for t in steps) and any("qayta qidiryapman" in t for t in steps)   # the user sees the steps
    assert {21, 22} <= set(agent.looked)                            # the new results were looked at
    assert res[0]["url"] == "https://x/21" and res[0]["seen"]        # and they lead the list the AI chooses from


def test_no_picker_call_when_there_is_nothing_to_choose():
    res = _res([1, 2])
    agent = _Agent([])
    asyncio.run(vz.see_search_results(agent, [("q", res)], _fetch))
    assert agent.pick_calls == [] and sorted(agent.looked) == [1, 2]


def test_a_watermarked_picture_is_replaced():
    from backend.services import vision as v
    res = _res(range(1, 11))

    class _WM(_Agent):
        pass
    agent = _Agent([{"look": {"S1": [1, 2]}}, {"look": {"S1": [6]}}])
    real = agent.chat.completions.create

    async def create(**kw):
        r = await real(**kw)
        if not kw.get("response_format"):
            txt = r.choices[0].message.content.replace("photo number 2", "photo number 2, alamy watermark across it")
            r.choices[0].message.content = txt
        return r
    agent.chat.completions.create = create
    asyncio.run(v.see_search_results(agent, [("q", res)], _fetch))
    assert res[1].get("fits") is False                              # the watermarked one is out
    assert agent.looked == [1, 2, 6] and res[5]["seen"]             # and another one was looked at instead
    assert v._watermarked("photo without watermark") is False
