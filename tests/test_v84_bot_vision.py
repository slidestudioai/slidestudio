"""v84: AI «ko'zi» in the Telegram bot — a photo works WITHOUT the editor: the AI looks at it (describes / reads text /
answers a question / compares), makes slides from it (the photo itself on slide 1), remembers recent photos, and the
picture is priced like a search (same as the website)."""
import asyncio
import io
from types import SimpleNamespace as NS

import pytest

from backend import telegram_bot as tb
from backend.services import vision as vz

CID = 70707


def _png(color=(200, 30, 30)) -> bytes:
    from PIL import Image
    out = io.BytesIO()
    Image.new("RGB", (800, 600), color).save(out, "PNG")
    return out.getvalue()


@pytest.fixture()
def bot(monkeypatch):
    vz._cache.clear()
    monkeypatch.setattr(vz, "_down_until", 0.0)
    tb._chats.pop(CID, None)
    st = {"sent": [], "edits": [], "charges": [], "vision": [], "spawned": [], "gen": [],
          "reply": "I1 :: a red apple on a table\nANSWER :: Line one\nLine two"}

    async def fake_send(cid, text, kb=None):
        st["sent"].append((text, kb))
        return {"message_id": len(st["sent"])}

    async def fake_edit(cid, mid, text, kb=None):
        st["edits"].append((text, kb))

    async def charge(uid, email, pages, tokens, mode, details, searches=0):
        st["charges"].append({"pages": pages, "searches": searches, "details": details})
        return {"free_credits": 1000, "paid_credits": 0}, 1

    async def noop(*a, **k):
        return None

    async def ensure(user):
        return "uid-7", "tg7@t.me"

    async def download(file_id, limit=0):
        return _png()

    class _C:
        async def create(self, **kw):
            st["vision"].append(kw)
            return NS(choices=[NS(message=NS(content=st["reply"]))])

    def spawn(coro):
        st["spawned"].append(coro)

    monkeypatch.setattr(tb, "_send", fake_send)
    monkeypatch.setattr(tb, "_edit", fake_edit)
    monkeypatch.setattr(tb, "_charge", charge)
    monkeypatch.setattr(tb, "tg", noop)
    monkeypatch.setattr(tb, "_ensure_uid", ensure)
    monkeypatch.setattr(tb, "_download_tg_file", download)
    monkeypatch.setattr(tb, "_usage_now_sync", lambda uid, email: {"free_credits": 1000, "paid_credits": 0})
    monkeypatch.setattr(tb, "_get_ai", lambda: (NS(chat=NS(completions=_C())), {}))
    monkeypatch.setattr(tb, "_spawn", spawn)
    monkeypatch.setattr(tb, "_https", lambda: False)
    monkeypatch.setattr(tb, "_deps", {**tb._deps, "total_credits": lambda u: 1000, "ai_sem": None,
                                       "MODES": {"fast": {"page": 20, "chat": 5, "search": 4}, "deep": {"page": 60, "chat": 15, "search": 15}}})
    yield st
    for c in st["spawned"]:                                         # background jobs a test did not run
        c.close()


def _drain(st):
    while st["spawned"]:
        asyncio.run(st["spawned"].pop(0))


def test_photo_without_caption_offers_ai_buttons(bot):
    asyncio.run(tb._run_photo_in(CID, {"id": CID}, "f1", "foto.jpg", 1000, ""))
    text, kb = bot["sent"][-1]
    assert "Rasm #1" in text
    datas = [b.get("callback_data") for row in kb["inline_keyboard"] for b in row]
    assert {"vlook:1", "vocr:1", "vdeck:1"} <= set(datas)
    assert bot["vision"] == [] and bot["charges"] == []           # nothing is paid until the user asks


def test_caption_question_is_answered_and_priced_like_a_search(bot):
    asyncio.run(tb._run_photo_in(CID, {"id": CID}, "f1", "foto.jpg", 1000, "rasmdagi matnni o'qib ber"))
    assert len(bot["vision"]) == 1
    parts = bot["vision"][0]["messages"][-1]["content"]
    assert any(p.get("type") == "image_url" for p in parts)
    answer = bot["edits"][-1][0]
    assert "Line one\nLine two" in answer                          # OCR keeps its lines
    assert bot["charges"] == [{"pages": 0, "searches": 1, "details": {"src": "telegram", "kind": "vision", "images": 1}}]
    assert tb._photos(tb._state(CID))[-1]["note"] == "a red apple on a table"     # remembered


def test_caption_with_slides_makes_a_deck_from_the_photo(bot, monkeypatch):
    seen = {}

    async def fake_gen(cid, user, topic, n, photo=None):
        seen.update(topic=topic, n=n, photo=photo)
    monkeypatch.setattr(tb, "_run_generate", fake_gen)
    asyncio.run(tb._run_photo_in(CID, {"id": CID}, "f1", "foto.jpg", 1000, "shu rasm bo'yicha 5 ta slayd"))
    assert seen["n"] == 5 and seen["photo"] and seen["photo"]["jpeg"][:2] == b"\xff\xd8"


def test_text_after_photo_goes_to_the_eyes_only_when_it_is_about_the_photo(bot, monkeypatch):
    looked, gen = [], []

    async def fake_look(cid, user, q, photos):
        looked.append((q, [p["n"] for p in photos]))

    async def fake_gen(cid, user, topic, n, photo=None):
        gen.append((topic, photo["n"] if photo else None))
    monkeypatch.setattr(tb, "_run_photo_look", fake_look)
    monkeypatch.setattr(tb, "_run_generate", fake_gen)
    st = tb._state(CID)
    asyncio.run(tb._photo_add(st, _png((1, 2, 3))))
    asyncio.run(tb._photo_add(st, _png((4, 5, 6))))
    assert asyncio.run(tb._photo_text_route(CID, {"id": CID}, st, "bu rasmda nima yozilgan?"))
    assert asyncio.run(tb._photo_text_route(CID, {"id": CID}, st, "ikkala rasmni solishtir"))
    assert asyncio.run(tb._photo_text_route(CID, {"id": CID}, st, "shu rasm bo'yicha 4 ta slayd"))
    assert not asyncio.run(tb._photo_text_route(CID, {"id": CID}, st, "rasmlar bilan 5 ta slayd yarat"))   # internet pictures
    assert not asyncio.run(tb._photo_text_route(CID, {"id": CID}, st, "Sun'iy intellekt haqida 5 ta slayd"))
    _drain(bot)
    assert looked == [("bu rasmda nima yozilgan?", [2]), ("ikkala rasmni solishtir", [1, 2])]
    assert gen == [("shu rasm bo'yicha 4 ta slayd", 2)]


def test_only_last_photos_are_kept(bot):
    st = tb._state(CID)
    for i in range(5):
        asyncio.run(tb._photo_add(st, _png((i * 40, 0, 0))))
    assert [p["n"] for p in tb._photos(st)] == [3, 4, 5]
    assert "Photo #5" not in tb._photo_memory(st)                  # no note yet -> nothing invented
    tb._photos(st)[-1]["note"] = "a chart of sales"
    assert "Photo #5: a chart of sales" in tb._photo_memory(st)


def test_no_balance_no_look(bot, monkeypatch):
    monkeypatch.setattr(tb, "_deps", {**tb._deps, "total_credits": lambda u: 5})     # only a chat, not a picture
    asyncio.run(tb._run_photo_in(CID, {"id": CID}, "f1", "foto.jpg", 1000, "nima bor?"))
    assert bot["vision"] == [] and bot["charges"] == []


def test_vision_down_says_so_and_charges_nothing(bot, monkeypatch):
    monkeypatch.setattr(vz, "_down_until", tb.time.time() + 600)
    asyncio.run(tb._run_photo_in(CID, {"id": CID}, "f1", "foto.jpg", 1000, "nima bor?"))
    assert bot["charges"] == [] and "ko'ra olmaydi" in bot["sent"][-1][0]


def test_buttons_run_the_eyes(bot, monkeypatch):
    looked = []

    async def fake_look(cid, user, q, photos):
        looked.append(q)
    monkeypatch.setattr(tb, "_run_photo_look", fake_look)
    asyncio.run(tb._photo_add(tb._state(CID), _png()))
    asyncio.run(tb._handle_callback({"id": "c", "from": {"id": CID}, "data": "vocr:1", "message": {"chat": {"id": CID}, "message_id": 3}}))
    _drain(bot)
    assert looked == [tb._PHOTO_OCR_Q]


def test_user_photo_key_is_never_searched():
    from backend import tg_decks
    assert tg_decks.fetch_media("tgphoto:abc") is None


def test_generate_with_photo_puts_it_on_slide_1_and_charges_the_look(bot, monkeypatch):
    prompts, fetched = [], {}

    async def ai_json(system, user, mode):
        prompts.append(user)
        return {"title": "Olma", "theme": "ocean", "images": True, "slides": [
            {"layout": "title", "title": "Olma", "subtitle": "x", "image": "apple"},
            {"layout": "bullets", "title": "Foyda", "bullets": ["a", "b", "c"], "image": ""}]}, 100

    async def fetch(deck, have, enabled):
        fetched.update(have)
        return dict(have)

    async def zero(*a, **k):
        return 0
    monkeypatch.setattr(tb, "_ai_json", ai_json)
    monkeypatch.setattr(tb, "_fetch_images", fetch)
    monkeypatch.setattr(tb, "_ensure_image_queries", zero)
    monkeypatch.setattr(tb, "_deck_insert_sync", lambda *a: 5)
    monkeypatch.setattr(tb, "_maybe_ad", lambda *a, **k: asyncio.sleep(0))
    monkeypatch.setattr(tb, "_send_files", lambda *a, **k: asyncio.sleep(0, True))
    monkeypatch.setattr(tb, "_page_units", lambda mode, usage=None: 20)
    monkeypatch.setattr(tb, "_warn", lambda k, m: (_ for _ in ()).throw(AssertionError(m)))
    st = tb._state(CID)
    p = asyncio.run(tb._photo_add(st, _png()))
    asyncio.run(tb._run_generate(CID, {"id": CID}, "shu rasm bo'yicha 2 ta slayd", 2, photo=p))
    assert len(bot["vision"]) == 1                                  # looked once, the note goes into the prompt
    assert "a red apple on a table" in prompts[0]
    deck = st["deck"]
    assert deck["slides"][0]["image"] == tb._photo_key(p)
    assert fetched[tb._photo_key(p)] == p["jpeg"]                   # the user's own photo, not an internet search
    ch = bot["charges"][-1]
    assert ch["pages"] == 2 and ch["searches"] == 1
    bot["vision"].clear()
    asyncio.run(tb._run_generate(CID, {"id": CID}, "yana 2 ta slayd shu rasm bilan", 2, photo=p))
    assert bot["vision"] == [] and bot["charges"][-1]["searches"] == 0    # remembered: no second look, no second charge
