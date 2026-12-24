"""v127: an empty / refused (HTTP 200 + "error") Wikimedia answer is asked for once more; an HTTP error is not."""
import urllib.error

import pytest

from backend import gif_search, image_search, media_search, wikimedia

REFUSED = {"error": {"code": "ratelimited", "info": "slow down"}}


def full(name="a.jpg", mime="image/jpeg"):
    return {"query": {"pages": {"1": {"index": 1, "title": "File:" + name, "imageinfo": [{"url": "https://u/" + name, "thumburl": "https://u/t" + name, "mime": mime}]}}}}


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    monkeypatch.setattr(wikimedia, "RETRY_DELAY", 0)
    image_search._COOL.clear()
    image_search._RES_CACHE.clear()


def answers(monkeypatch, mod, *seq):
    calls = []

    def fake(url, *a, **k):
        calls.append(url)
        r = seq[min(len(calls), len(seq)) - 1]
        if isinstance(r, Exception):
            raise r
        return r
    monkeypatch.setattr(mod, "_get_json", fake)
    return calls


@pytest.mark.parametrize("first", [{"batchcomplete": ""}, REFUSED])
def test_second_try_finds_the_pictures(monkeypatch, first):
    calls = answers(monkeypatch, media_search, first, full())
    assert [r["url"] for r in media_search._wikimedia("flower", 6, 1)] == ["https://u/a.jpg"] and len(calls) == 2
    calls = answers(monkeypatch, gif_search, first, full("a.gif", "image/gif"))
    assert gif_search._wikimedia("flower", 6, 1)[0][0]["url"] == "https://u/a.gif"
    calls = answers(monkeypatch, image_search, first, full())
    assert image_search._wikimedia("flower", 6)[0]["source"] == "wikimedia" and len(calls) == 2
    calls = answers(monkeypatch, image_search, first, full("a.gif", "image/gif"))
    assert image_search._wikimedia_gif("flower", 6)[0]["url"] == "https://u/a.gif" and "filemime" in calls[0]


def test_lasting_refusal_is_reported_in_the_window(monkeypatch):
    calls = answers(monkeypatch, media_search, REFUSED)
    monkeypatch.setattr(media_search, "_active", lambda kind: [])
    monkeypatch.setattr(media_search, "_fallbacks", lambda kind: [("wikimedia", media_search._wikimedia)])
    d = media_search.search("image", "v127 refused", 6, 1)
    assert d["results"] == [] and "ratelimited" in d["errors"]["wikimedia"] and len(calls) == 2


def test_lasting_refusal_does_not_cool_the_ai_search_down(monkeypatch):
    answers(monkeypatch, image_search, REFUSED)
    assert image_search._call(image_search._wikimedia, "flower", 6) == []
    assert not image_search._cooling("_wikimedia")


def test_http_429_is_not_repeated(monkeypatch):
    calls = answers(monkeypatch, media_search, urllib.error.HTTPError("u", 429, "Too Many Requests", {}, None))
    with pytest.raises(urllib.error.HTTPError):
        media_search._wikimedia("flower", 6, 1)
    assert len(calls) == 1


def test_end_of_the_list_is_not_repeated(monkeypatch):
    calls = answers(monkeypatch, media_search, {"batchcomplete": ""})
    assert media_search._wikimedia("flower", 6, 3) == [] and len(calls) == 1
