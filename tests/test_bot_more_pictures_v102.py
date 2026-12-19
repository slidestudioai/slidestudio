"""v102: bot decks get pictures on most slides (every slide on request), and «rasm qo'sh» edits use an "image" op."""
import asyncio
import json

from backend import telegram_bot as tb


def _deck(n=7):
    sl = [{"layout": "title", "title": "Qora tuynuklar", "subtitle": "", "image": "black hole"}]
    sl += [{"layout": "bullets", "title": f"Mavzu {i}", "bullets": ["a", "b", "c"], "image": ""} for i in range(1, n - 1)]
    sl += [{"layout": "table", "title": "Jadval", "rows": [["a", "b"], ["1", "2"]], "image": ""}]
    return {"title": "Qora tuynuklar", "theme": "office", "slides": sl}


def _fake_ai(monkeypatch, seen):
    async def ai_json(system, prompt, mode):
        seen.append(prompt)
        nums = [int(l.split(":")[0]) for l in prompt.split("Slides:\n")[1].split("\n\n")[0].splitlines()]
        return {"queries": {str(i): f"query {i}" for i in nums}}, 10
    monkeypatch.setattr(tb, "_ai_json", ai_json)


def test_prompts_ask_for_pictures_on_most_slides():
    assert "at most 40%" not in tb.GEN_SYSTEM
    assert "NO limit on pictures" in tb.GEN_SYSTEM and "EVERY title and bullets slide" in tb.GEN_SYSTEM
    assert '"op":"image"' in tb.EDIT_SYSTEM


def test_missing_queries_are_filled_to_two_thirds(monkeypatch):
    seen = []
    _fake_ai(monkeypatch, seen)
    d = _deck(8)                                   # title + 6 bullets + table -> 7 candidates, target 5
    asyncio.run(tb._ensure_image_queries(d, "Qora tuynuklar"))
    with_img = [s for s in d["slides"] if s.get("image")]
    assert len(with_img) == 5 and d["slides"][-1]["image"] == ""
    assert d["slides"][0]["image"] == "black hole"            # the AI's own query is kept


def test_many_pictures_request_fills_every_slide(monkeypatch):
    seen = []
    _fake_ai(monkeypatch, seen)
    d = _deck(8)
    asyncio.run(tb._ensure_image_queries(d, "Qora tuynuklar, ko'p rasm bo'lsin"))
    assert all(s.get("image") for s in d["slides"] if s["layout"] in ("title", "bullets"))


def test_image_op_sets_pictures_without_page_charge():
    d = _deck(5)
    new, changed = tb._apply_ops(d, [{"op": "image", "index": 2, "query": "accretion disk"},
                                     {"op": "image", "index": 5, "query": "table photo"}])
    assert new["slides"][1]["image"] == "accretion disk"
    assert new["slides"][4]["layout"] == "table" and new["slides"][4]["image"] == ""
    assert changed == 0
    assert d["slides"][1]["image"] == ""                      # the original deck is untouched


def test_edit_many_pictures_works_even_when_ai_only_chats(monkeypatch):
    calls = []

    async def ai_json(system, prompt, mode):
        if system is tb.EDIT_SYSTEM or "editor of an existing" in system:
            return {"intent": "chat", "reply": "Rasmlar qo'shildi"}, 20
        calls.append(prompt)
        nums = [int(l.split(":")[0]) for l in prompt.split("Slides:\n")[1].split("\n\n")[0].splitlines()]
        return {"queries": {str(i): f"q {i}" for i in nums}}, 10

    async def ensure(user):
        return ("u", "tg@t.me")

    async def noop(*a, **k):
        return {"message_id": 1}

    async def charge(*a, **k):
        return ({"free_credits": 1000, "paid_credits": 0}, 0)

    async def no_see(deck, have, topic, uid, usage, step=None):
        return dict(have), 0
    monkeypatch.setattr(tb, "_ai_json", ai_json)
    monkeypatch.setattr(tb, "_ensure_uid", ensure)
    monkeypatch.setattr(tb, "_usage_now_sync", lambda u, e: {"free_credits": 4000, "paid_credits": 0})
    for name in ("_send", "_edit", "tg", "_maybe_ad"):
        monkeypatch.setattr(tb, name, noop)
    monkeypatch.setattr(tb, "_charge", charge)
    monkeypatch.setattr(tb, "_see_images", no_see)
    monkeypatch.setattr(tb, "_spawn", lambda c: c.close())
    monkeypatch.setattr(tb, "_deck_insert_sync", lambda *a: 3)
    monkeypatch.setattr(tb, "_deps", {**tb._deps, "total_credits": lambda u: 4000,
                                       "MODES": {"fast": {"page": 20, "chat": 1, "search": 4}, "deep": {"page": 60, "chat": 3, "search": 15}}})
    monkeypatch.setattr(tb, "_page_units", lambda mode, usage=None: 20)
    tb._chats.pop(31, None)
    st = tb._state(31)
    st.update(mode="fast", deck=_deck(6), deck_id=None)
    asyncio.run(tb._run_edit(31, {"id": 31}, "rasmlar ko'p bo'lsin"))
    assert calls and all(s.get("image") for s in st["deck"]["slides"] if s["layout"] in ("title", "bullets"))
