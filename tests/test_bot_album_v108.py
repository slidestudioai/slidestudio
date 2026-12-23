"""v108: several pictures (+ caption / a text right after them) are ONE bot request with numbered pictures.
Before, each picture of an album was its own request (the 2nd and 3rd got «⏳ Oldingi so'rov hali bajarilmoqda»)
and the text after them became a separate topic without the pictures."""
import asyncio
from urllib.parse import unquote, urlparse, parse_qs

from fastapi.testclient import TestClient

from backend import telegram_bot as tb

CID = 9301


def _setup(monkeypatch):
    sent, edits = [], []

    async def fake_send(cid, text, kb=None, **kw):
        sent.append((text, kb))
        return {"message_id": len(sent)}

    async def fake_edit(cid, mid, text, kb=None, **kw):
        edits.append((text, kb))

    async def fake_dl(file_id, limit):
        return b"\xff\xd8\xff" + file_id.encode()

    monkeypatch.setattr(tb, "_send", fake_send)
    monkeypatch.setattr(tb, "_edit", fake_edit)
    monkeypatch.setattr(tb, "_download_tg_file", fake_dl)
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    monkeypatch.setattr(tb, "ALBUM_WAIT", 0.05)

    async def nop(*a, **k):
        return None

    monkeypatch.setattr(tb, "_use_lang", nop)
    monkeypatch.setattr(tb, "_activity", lambda u: None)
    tb._rl.pop(CID, None)
    monkeypatch.setattr(tb, "_spawn", lambda coro: asyncio.get_running_loop().create_task(coro))
    tb._chats.pop(CID, None)
    return sent, edits


def _photo(fid, caption=""):
    m = {"chat": {"id": CID, "type": "private"}, "from": {"id": CID, "first_name": "A"}, "message_id": 1,
         "photo": [{"file_id": fid, "file_size": 1000}]}
    if caption:
        m["caption"] = caption
    return {"update_id": 1, "message": m}


def _text(t):
    return {"update_id": 2, "message": {"chat": {"id": CID, "type": "private"}, "from": {"id": CID, "first_name": "A"}, "message_id": 2, "text": t}}


def _url(kb):
    return [b["web_app"]["url"] for row in kb["inline_keyboard"] for b in row][0]


async def _run(updates, wait=0.3):
    for u in updates:
        await tb.handle_update(u)
    await asyncio.sleep(wait)


def test_three_photos_and_text_are_one_request(monkeypatch):
    sent, edits = _setup(monkeypatch)
    asyncio.run(_run([_photo("a"), _photo("b"), _photo("c"), _text("Manshu rasmlar haquda bolsn")]))
    assert not any("Oldingi so'rov" in t for t, _ in sent)
    assert len(edits) == 1
    text, kb = edits[0]
    assert "3 ta rasm" in text and "#1, #2, #3" in text and "«Manshu rasmlar haquda bolsn»" in text
    url = _url(kb)
    q = parse_qs(urlparse(url).query)
    assert q["tgalbum"] and unquote(q["topic"][0]) == "Manshu rasmlar haquda bolsn"
    assert "Slaydni yaratish" in str(kb)


def test_caption_is_the_topic(monkeypatch):
    sent, edits = _setup(monkeypatch)
    asyncio.run(_run([_photo("a", "Mushuklar"), _photo("b")]))
    text, kb = edits[-1]
    assert "2 ta rasm" in text and "«Mushuklar»" in text and "topic=" in _url(kb)


def test_text_later_becomes_the_topic_for_the_pictures(monkeypatch):
    sent, edits = _setup(monkeypatch)

    async def go():
        await _run([_photo("a"), _photo("b")])
        assert "Endi mavzuni yozing" in edits[-1][0] and "topic=" not in _url(edits[-1][1])
        await _run([_text("Hayvonlar haqida 5 ta slayd")], 0.05)
        await _run([_text("Kosmos")], 0.05)               # used once: the next text is a normal topic

    asyncio.run(go())
    t1, kb1 = sent[-2]
    assert "2 ta rasm" in t1 and "«Hayvonlar haqida 5 ta slayd»" in t1 and "tgalbum=" in _url(kb1)
    t2, kb2 = sent[-1]
    assert "tgalbum=" not in _url(kb2) and "Kosmos" in unquote(_url(kb2))


def test_album_endpoint_gives_the_files(monkeypatch):
    sent, edits = _setup(monkeypatch)
    asyncio.run(_run([_photo("a"), _photo("b")]))
    tok = parse_qs(urlparse(_url(edits[-1][1])).query)["tgalbum"][0]
    monkeypatch.setattr(tb, "ENABLED", True)
    from fastapi import FastAPI
    app = FastAPI(); app.include_router(tb.router)
    c = TestClient(app)
    j = c.get("/api/telegram/album", params={"t": tok}).json()
    assert [f["name"] for f in j["files"]] == ["foto.jpg", "foto.jpg"]
    r = c.get("/api/telegram/file", params={"t": j["files"][1]["t"]})
    assert r.status_code == 200 and r.content.endswith(b"b")
    assert c.get("/api/telegram/album", params={"t": tok + "x"}).status_code == 410


def test_ten_photo_album_is_not_rate_limited(monkeypatch):
    sent, edits = _setup(monkeypatch)
    ups = []
    for i in range(10):
        u = _photo("p%d" % i)
        u["message"]["media_group_id"] = "g1"
        ups.append(u)
    asyncio.run(_run(ups + [_text("Rasmlar haqida")]))
    assert "10 ta rasm" in edits[-1][0] and "#10" in edits[-1][0] and "«Rasmlar haqida»" in edits[-1][0]
