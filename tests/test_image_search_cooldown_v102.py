"""v102: a picture source that refused (429 / timeout) is skipped for a while; results are remembered."""
import urllib.error

from backend import image_search as isr


def _reset():
    isr._COOL.clear()
    isr._RES_CACHE.clear()


def test_refusing_source_is_skipped_and_others_still_answer(monkeypatch):
    _reset()
    calls = {"ov": 0}

    def ov(q, n):
        calls["ov"] += 1
        raise urllib.error.HTTPError("u", 429, "Too Many Requests", {"Retry-After": "30"}, None)

    def wm(q, n):
        return [{"url": f"https://upload.wikimedia.org/{q}/{i}.jpg", "thumb": "", "title": q, "source": "wikimedia"} for i in range(3)]
    ov.__name__, wm.__name__ = "_openverse", "_wikimedia"
    for name in ("_pexels", "_unsplash", "_pixabay", "_duckduckgo"):
        f = (lambda q, n: [])
        f.__name__ = name
        monkeypatch.setattr(isr, name, f)
    monkeypatch.setattr(isr, "_openverse", ov)
    monkeypatch.setattr(isr, "_wikimedia", wm)
    r1 = isr.search_images("black hole", "photo", 12)
    assert r1 and calls["ov"] == 1 and isr._cooling("_openverse")
    isr._RES_CACHE.clear()
    isr.search_images("event horizon", "photo", 12)
    assert calls["ov"] == 1                                       # cooling: not asked again


def test_results_are_cached(monkeypatch):
    _reset()
    n = {"c": 0}

    def wm(q, n_):
        n["c"] += 1
        return [{"url": f"https://x/{i}.jpg", "thumb": "", "title": q, "source": "wikimedia"} for i in range(12)]
    wm.__name__ = "_wikimedia"
    for name in ("_pexels", "_unsplash", "_pixabay", "_duckduckgo", "_openverse"):
        f = (lambda q, n_: [])
        f.__name__ = name
        monkeypatch.setattr(isr, name, f)
    monkeypatch.setattr(isr, "_wikimedia", wm)
    a = isr.search_images("galaxy", "photo", 12)
    b = isr.search_images("Galaxy", "photo", 12)
    assert a == b and n["c"] == 1


def test_user_agent_has_contact_for_wikimedia():
    assert "https://" in isr._UA["User-Agent"]
