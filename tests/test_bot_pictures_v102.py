"""v102: the bot picks pictures like the site (the picture model looks at search results) and puts a user's photo
onto a slide of the open deck."""
import asyncio
import io

from PIL import Image

from backend import telegram_bot as tb
from backend import tg_decks as decks


def _jpeg(color=(200, 30, 30)) -> bytes:
    b = io.BytesIO()
    Image.new("RGB", (320, 200), color).save(b, "JPEG")
    return b.getvalue()


def test_seen_order_prefers_best_then_seen_and_skips_rejected():
    res = [{"url": "http://a/1.jpg"}, {"url": "http://a/2.jpg", "seen": "x", "fits": False},
           {"url": "http://a/3.jpg", "seen": "ok"}, {"url": "http://a/4.jpg", "seen": "ok", "best": True},
           {"url": "http://a/5.gif", "seen": "ok"}]
    assert decks.seen_order(res) == ["http://a/4.jpg", "http://a/3.jpg", "http://a/1.jpg"]


class _FakeVision:
    def __init__(self):
        self.groups = None

    def available(self):
        return True

    def units_for(self, n):
        return (n + 3) // 4 if n else 0

    async def see_search_results(self, client, groups, fetch_sync, user_id="", topic="", research=None, on_step=None):
        self.groups = groups
        for _q, res in groups:
            res[0]["seen"], res[0]["fits"] = "watermark alamy", False       # first result rejected
            res[1]["seen"], res[1]["best"] = "a black hole", True
        return 2 * len(groups)


def test_see_images_downloads_the_checked_picture(monkeypatch):
    fv = _FakeVision()
    monkeypatch.setattr(tb, "_vz", lambda: fv)
    monkeypatch.setattr(tb, "_get_ai", lambda: (object(), {}))
    monkeypatch.setattr(tb, "_vision_afford", lambda usage, n: True)
    import backend.image_search as isr
    monkeypatch.setattr(isr, "search_images", lambda q, kind, n: [{"url": f"http://x/{q}/bad.jpg"}, {"url": f"http://x/{q}/good.jpg"}])
    got_urls = []

    def dl(u, timeout=8.0):
        got_urls.append(u)
        return _jpeg() if u.endswith("good.jpg") else None
    monkeypatch.setattr(decks, "download_image", dl)
    decks._IMG_URL_CACHE.clear()
    deck = {"title": "Qora tuynuklar", "slides": [
        {"layout": "title", "title": "Qora tuynuklar", "image": "black hole space"},
        {"layout": "bullets", "title": "Tuzilishi", "bullets": ["a"], "image": "event horizon"},
        {"layout": "table", "title": "Jadval", "rows": [["a"]], "image": ""}]}
    imgs, n = asyncio.run(tb._see_images(deck, {}, "Qora tuynuklar", "u1", {}))
    assert n == 4 and set(imgs) == {"black hole space", "event horizon"}
    assert not any(u.endswith("bad.jpg") for u in got_urls)                # rejected picture never downloaded
    assert decks._IMG_URL_CACHE["event horizon"] == "http://x/event horizon/good.jpg"   # re-exports reuse it
    # already chosen queries are not searched / looked at again
    imgs2, n2 = asyncio.run(tb._see_images(deck, {}, "Qora tuynuklar", "u1", {}))
    assert n2 == 0


def test_see_images_off_when_vision_unavailable(monkeypatch):
    class Off(_FakeVision):
        def available(self):
            return False
    monkeypatch.setattr(tb, "_vz", lambda: Off())
    imgs, n = asyncio.run(tb._see_images({"slides": [{"layout": "title", "image": "x"}]}, {"a": b"1"}, "", "u", {}))
    assert imgs == {"a": b"1"} and n == 0


def test_put_target_phrases():
    assert tb._photo_put_target("3-slaydga qo'sh") == "2"
    assert tb._photo_put_target("shu rasmni 2-slaydga qo'y") == "1"
    assert tb._photo_put_target("добавь на слайд 4") == "3"
    assert tb._photo_put_target("put it on slide 5") == "4"
    assert tb._photo_put_target("yangi slayd qilib qo'sh") == "new"
    assert tb._photo_put_target("5 ta slayd yasa") is None
    assert tb._photo_put_target("rasmda nima bor") is None


def _setup(monkeypatch, cid):
    sent, files = [], []

    async def fake_send(c, text, kb=None):
        sent.append((text, kb))
        return {"message_id": 1}

    async def fake_files(c, fmt, followup=True):
        files.append(fmt)
        return True
    monkeypatch.setattr(tb, "_send", fake_send)
    monkeypatch.setattr(tb, "_send_files", fake_files)
    monkeypatch.setattr(tb, "_deck_update_sync", lambda *a: None)
    tb._chats.pop(cid, None)
    st = tb._state(cid)
    st.update(deck_id=9, imgs={}, deck={"title": "T", "theme": "office", "slides": [
        {"layout": "title", "title": "T", "image": "space"},
        {"layout": "table", "title": "Jadval", "rows": [["a", "b"]], "image": ""},
        {"layout": "bullets", "title": "B", "bullets": ["x"], "image": ""}]})
    p = {"n": 1, "hash": "abcdef0123456789zz", "jpeg": _jpeg(), "note": "a cat", "ts": 1e12}
    st["photos"] = [p]
    return st, p, sent, files


def test_put_photo_on_slide_with_picture_place(monkeypatch):
    st, p, sent, files = _setup(monkeypatch, 501)
    asyncio.run(tb._put_photo(501, {"id": 501}, p, "2"))
    assert st["deck"]["slides"][2]["image"] == tb._photo_key(p)
    assert st["imgs"][tb._photo_key(p)] == p["jpeg"]
    assert files == ["pptx"] and "Rasm qo'shildi" in sent[0][0]


def test_put_photo_after_a_table_keeps_the_table(monkeypatch):
    st, p, sent, files = _setup(monkeypatch, 502)
    asyncio.run(tb._put_photo(502, {"id": 502}, p, "1"))
    sl = st["deck"]["slides"]
    assert len(sl) == 4 and sl[1]["layout"] == "table" and sl[2]["layout"] == "image"
    assert sl[2]["image"] == tb._photo_key(p)


def test_put_photo_as_new_slide_and_index_check(monkeypatch):
    st, p, sent, files = _setup(monkeypatch, 503)
    asyncio.run(tb._put_photo(503, {"id": 503}, p, "new"))
    assert st["deck"]["slides"][-1]["layout"] == "image" and len(st["deck"]["slides"]) == 4
    asyncio.run(tb._put_photo(503, {"id": 503}, p, "19"))
    assert "Bunday slayd yo'q" in sent[-1][0] and len(st["deck"]["slides"]) == 4


def test_photo_buttons_offer_adding_when_a_deck_is_open():
    kb = tb._photo_kb(3, True)["inline_keyboard"]
    assert kb[0][0]["callback_data"] == "vadd:3"
    assert all(b["callback_data"] != "vadd:3" for row in tb._photo_kb(3)["inline_keyboard"] for b in row)
    place = tb._photo_place_kb(3, {"slides": [{}] * 7})["inline_keyboard"]
    assert [b["callback_data"] for b in place[0]] == [f"vput:3:{i}" for i in range(5)]
    assert place[-1][0]["callback_data"] == "vput:3:new"


def test_bot_downloads_pictures_with_the_site_fetcher(monkeypatch):
    calls = []

    def site_fetch(u):
        calls.append(u)
        return {"data": _jpeg(), "content_type": "image/jpeg", "final_url": u}
    monkeypatch.setattr(decks, "_EXT_FETCH", None)
    tb.configure(fetch_image=site_fetch)
    try:
        assert decks.download_image("https://upload.wikimedia.org/x.jpg") and calls == ["https://upload.wikimedia.org/x.jpg"]
    finally:
        decks.set_fetcher(None)


def test_site_fetcher_is_wired_in_main():
    src = open("main.py", encoding="utf-8").read()
    assert "fetch_image=lambda u: _fetch_image_sync(u)" in src


def test_download_seen_falls_back_to_the_thumbnail(monkeypatch):
    def dl(u, timeout=8.0):
        return _jpeg() if u.endswith("_t.jpg") else None
    monkeypatch.setattr(decks, "download_image", dl)
    res = [{"url": "http://h/1.jpg", "thumb": "http://h/1_t.jpg", "seen": "ok", "best": True}]
    assert decks.download_seen("q thumb", res)
    assert decks._IMG_URL_CACHE["q thumb"] == "http://h/1_t.jpg"
