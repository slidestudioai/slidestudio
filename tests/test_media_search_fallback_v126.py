"""v126: the open picture sources get an honest User-Agent; a refused Wikimedia GIF search is reported."""
import urllib.error

import pytest

from backend import gif_search, media_search, wikimedia


@pytest.fixture(autouse=True)
def _no_pause(monkeypatch):
    monkeypatch.setattr(wikimedia, "RETRY_DELAY", 0)


def test_open_sources_get_an_honest_user_agent(monkeypatch):
    seen = {}

    def fake(url, headers=None):
        seen[url.split("/")[2]] = (headers or {}).get("User-Agent", "")
        return {}
    monkeypatch.setattr(media_search, "_get_json", fake)
    for fn in (media_search._openverse, media_search._wikimedia, media_search._wikimedia_videos):
        seen.clear()
        fn("cat", 6, 1)
        (ua,) = seen.values()
        assert ua.startswith("SlideStudio/") and "https://" in ua and "Mozilla" not in ua


def test_refused_wikimedia_gif_search_is_in_errors(monkeypatch):
    for k in ("KLIPY_API_KEY", "GIPHY_API_KEY", "AI_API_KEY", "DEEPSEEK_API_KEY", "API_KEY"):
        monkeypatch.delenv(k, raising=False)

    def refuse(url):
        raise urllib.error.HTTPError(url, 429, "Too Many Requests", {}, None)
    monkeypatch.setattr(gif_search, "_get_json", refuse)
    monkeypatch.setattr(gif_search, "_run", lambda *a: ([], False))
    d = gif_search.search_gif("v126 refused", 6, 1)
    assert d["results"] == [] and "429" in d["errors"]["wikimedia"]


def test_one_failed_wikimedia_query_keeps_the_other_results(monkeypatch):
    n = {"c": 0}

    def fake(url):
        n["c"] += 1
        if n["c"] == 1:
            raise OSError("timeout")
        return {"query": {"pages": {"1": {"imageinfo": [{"url": "https://u/a.gif", "mime": "image/gif"}]}}}}
    monkeypatch.setattr(gif_search, "_get_json", fake)
    items, _ = gif_search._wikimedia("cat", 6, 1)
    assert [i["url"] for i in items] == ["https://u/a.gif"]
