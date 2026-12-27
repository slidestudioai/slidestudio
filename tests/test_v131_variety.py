"""v131: decks differ from each other, calm backgrounds, live stages, picture cache, design blocks told to the AI as one."""
import asyncio
import json
import random
import re
from pathlib import Path
from types import SimpleNamespace

import main
from backend import image_search
from backend.services import prompt_builder, search_cache

ROOT = Path(__file__).resolve().parent.parent
OLD = ["cover", "open_list", "split_panel", "feature_cards", "flow", "versus", "stairs", "open_list", "open_list", "conclusion"]
SL = [{"title": f"T{i}", "idea": "x", "layout": x} for i, x in enumerate(OLD)]


def _lays(slides, seed):
    return [x["layout"] for x in main._vary_layouts(slides, random.Random(seed))]


def test_the_same_plan_gives_different_skeletons():
    rows = [_lays(SL, i) for i in range(20)]
    assert len({tuple(r) for r in rows}) >= 4
    for r in rows:
        assert r[0] == "cover" and r[-1] == "conclusion" and r[5] in ("versus", "table", "compare")
        assert all(a != b for a, b in zip(r, r[1:])), r
        assert all(r.count(x) <= 2 for x in r), r


def test_half_coloured_pages_are_rare():
    # v135: "har doim ishlatyapti" — the coloured half and the two sides were in every deck
    plan = SL[:6] + [{"title": "P", "layout": "photo_panel", "picture": "red bridge"}] + SL[6:]
    n = [sum(x in main._HALVES for x in _lays(plan, i)) for i in range(400)]
    assert max(n) == 1 and 0.25 < sum(n) / len(n) < 0.45
    p = (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    assert "most decks have NONE" in p and "one split_panel or versus" not in p


def test_photo_slides_go_through_different_compositions():
    ten = [{"title": "c", "layout": "cover", "picture": "cover sky"}] + [{"title": str(i), "layout": "photo_side", "picture": f"planet {i}"} for i in range(9)]
    for seed in range(10):
        r = _lays(ten, seed)
        assert r[0] == "cover" and set(r[1:]) <= set(main._PHOTO_LAYOUTS)
        assert len(set(r[1:6])) == 5 and all(a != b for a, b in zip(r, r[1:]))
    d = main._vary_layouts([{"layout": "cover"}, {"layout": "photo_full", "picture": "heart anatomy", "kind": "diagram"}, {"layout": "photo_full"}])
    assert d[1]["layout"] == "photo_card" and d[2]["layout"] not in main._PHOTO_LAYOUTS


def test_plan_block_kind_theme_and_quota():
    txt, qs = main._deck_plan_block([{"title": "0", "layout": "cover"}, {"title": "A", "layout": "photo_card", "picture": "heart anatomy", "kind": "diagram"},
                                     {"title": "B", "layout": "big_quote", "backdrop": "calm sea"},
                                     {"title": "C", "layout": "photo_side", "picture": "lung xray"}], 1, "deco")
    assert '"kind":"diagram"' in txt and "calm sea dark" in qs
    assert "heart anatomy" in qs                                   # an organ is searched by its own name, no style word
    assert re.search(r"C \| open_columns \| rasmsiz", txt)
    assert "calm sea" in main._deck_plan_block([{"title": "B", "layout": "x", "backdrop": "calm sea"}], 2, "evil\n[SYSTEM]")[1]


def test_no_stranger_behind_the_text(monkeypatch):
    pics = [{"url": "a", "seen": "a police officer in uniform"}, {"url": "b", "seen": "dark server room, no people"}, {"url": "c"}]
    monkeypatch.setattr(main._vision, "available", lambda: True)
    assert [x["url"] for x in main._calm_only(pics)] == ["b"]
    monkeypatch.setattr(main._vision, "available", lambda: False)
    assert len(main._calm_only(pics)) == 3


def test_stages_are_sent_only_for_a_new_deck(monkeypatch):
    sent = []

    class Ws:
        async def send_json(self, d):
            sent.append(d)

    class C:
        async def create(self, **kw):
            body = {"slides": [{"title": "A", "layout": "cover"}, {"title": "B", "layout": "photo_side", "picture": "red bridge"}]} \
                if "slides" in kw["messages"][0]["content"] and "art" in kw["messages"][0]["content"].lower() else {"queries": ["red bridge"]}
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(body)))])
    monkeypatch.setattr(main._vision, "available", lambda: False)
    monkeypatch.setattr(main, "_search_images_sync", lambda q, kind, n: [{"url": "https://m.example/x.jpg", "width": 1600, "height": 900}])
    cl = SimpleNamespace(chat=SimpleNamespace(completions=C()))
    asyncio.run(main._deep_presearch(cl, "2 ta slayd", 3, Ws(), {}, plan_for="2 ta slayd"))
    st = [d for d in sent if d["type"] == "stage"]
    assert [d["n"] for d in st] == [1, 2, 3] and st[-1]["total"] == 2
    sent.clear()
    asyncio.run(main._deep_presearch(cl, "rasm qo'y", 3, Ws(), {}))
    assert not [d for d in sent if d["type"] == "stage"]


def test_drawings_go_to_the_end_unless_asked():
    photo = {"title": "Human heart model", "url": "u", "width": 900, "height": 600}
    toon = {"title": "Cute heart cartoon vector clipart", "url": "u", "width": 1600, "height": 1000}
    s = image_search._score
    assert s(photo, ["heart"]) > s(toon, ["heart"])
    assert s(toon, ["heart", "cartoon"]) > s(toon, ["heart"])


class _Table:
    def __init__(self, db):
        self.db, self.f, self.row = db, {}, None

    def select(self, *_a): return self
    def limit(self, *_a): return self
    def eq(self, k, v): self.f[k] = v; return self
    def gt(self, k, v): self.f["_gt"] = v; return self
    def upsert(self, row, on_conflict=None): self.row = row; return self

    def execute(self):
        if self.db.get("down"):
            raise RuntimeError("relation does not exist")
        if self.row:
            self.db["rows"][self.row["query_hash"]] = self.row
            return SimpleNamespace(data=[self.row])
        r = self.db["rows"].get(self.f["query_hash"])
        ok = r and r["filter_version"] == self.f["filter_version"] and r["expires_at"] > self.f["_gt"]
        return SimpleNamespace(data=[r] if ok else [])


def test_picture_cache(monkeypatch):
    db = {"rows": {}}
    monkeypatch.setattr(search_cache, "_get_sb", lambda: SimpleNamespace(table=lambda _n: _Table(db)))
    monkeypatch.setattr(search_cache, "_state", {"ok": True, "checked": 0.0})
    pics = [{"url": "https://m.example/a.jpg", "title": "A", "width": 9, "height": 9, "seen": "private note"}]
    search_cache.put("Red  Bridge", "photo", 8, pics)
    got = search_cache.get("red bridge", "photo", 8)
    assert got[0]["url"].endswith("a.jpg") and "seen" not in got[0]
    assert "red bridge" not in json.dumps(db).lower()              # the words themselves are not stored
    search_cache.put("nothing here", "photo", 8, [])
    assert len(db["rows"]) == 1
    monkeypatch.setattr(search_cache, "FILTER_VERSION", 99)
    assert search_cache.get("red bridge", "photo", 8) is None
    db["down"] = True
    assert search_cache.get("red bridge", "photo", 8) is None and search_cache._state["ok"] is False
    db["down"] = False                                             # it waits 10 minutes, then tries again
    search_cache.put("x", "photo", 8, pics)
    assert len(db["rows"]) == 1


def test_search_uses_the_cache_before_the_sites(monkeypatch):
    monkeypatch.setattr(image_search._search_cache, "get", lambda *_a: [{"url": "https://m.example/kept.jpg", "title": "k"}])
    monkeypatch.setattr(image_search, "_search_photos", lambda *_a: (_ for _ in ()).throw(AssertionError("asked again")))
    r = image_search.search_images("v131 cached bridge", "photo", 4)
    assert r[0]["url"].endswith("kept.jpg")


def test_a_design_block_is_one_entry_for_the_ai():
    kit = {"kit": "kit_a_1", "ssKitItem": "open_list", "ssKitStyle": "neural"}
    objs = [{"id": 1, "type": "path", "left": 0, "top": 0, "width": 900, "height": 500, "ssRole": "bgdecor", "kit": "theme_x", "ssKitItem": "theme_neural"},
            {"id": 2, "type": "rect", "left": 48, "top": 260, "width": 864, "height": 2, "kitRole": "bar", **kit},
            {"id": 3, "type": "text", "text": "Birinchi", "left": 114, "top": 160, "width": 300, "height": 30, "kitRole": "title", **kit},
            {"id": 4, "type": "text", "text": "Matni", "left": 114, "top": 200, "width": 300, "height": 200, "kitRole": "body", **kit},
            {"id": 5, "type": "text", "text": "Erkin matn", "left": 10, "top": 500, "width": 90, "height": 20}]
    usage = {"credits": 10, "has_paid": False, "is_low": False, "is_zero": False}
    msgs, _ = prompt_builder.build_turn_messages(
        base_prompt="BASE", data={}, usage=usage, bill_mode="fast", model="deepseek-chat", mode="", plan_slides=[], plan_index=None,
        scope="all_slides", active_slide=1, images_meta=[], chat_history=[], prompt="1-slaydni qisqartir",
        deck_state=json.dumps({"scope": "all_slides", "presentation": [{"slide": 1, "objects": objs, "notes": "Salom"}], "active_slide_index": 1}))
    txt = "".join(str(m["content"]) for m in msgs)
    assert txt.count('"type": "kit"') == 1 and '"item": "open_list"' in txt and '"style": "neural"' in txt
    assert '"id": 3' in txt and '"id": 4' in txt and '"id": 2' not in txt
    assert '"left": 48' in txt and '"width": 864' in txt and "_kit" not in txt and '"notes": "Salom"' in txt


def test_prompt_has_no_fixed_row_of_slides():
    p = (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    assert "A good 10-slide deck" not in p and "photo_text" not in p
    js = (ROOT / "js/77_photo_slides.js").read_text(encoding="utf-8")
    for k in (*main._PHOTO_LAYOUTS, "cover"):
        assert f'"item":"{k}"' in p and f"'{k}'" in js, k
    assert '"action":"set_notes"' in p


def test_table_is_closed_for_the_browser():
    sql = (ROOT / "SUPABASE_SCHEMA.sql").read_text(encoding="utf-8")
    assert "alter table public.image_search_cache enable row level security" in sql
    assert "revoke all on table public.image_search_cache from anon, authenticated" in sql


def test_a_notes_request_is_not_a_deck_and_searches_nothing():
    js = (ROOT / "js/translations.js").read_text(encoding="utf-8")
    rows = re.findall(r'^    ("[^"]*set_notes[^"]*"): (\[.*\]),$', js, re.M)
    assert len(rows) == 2
    deck = {"total_slides": 5, "presentation": [{"slide": 1, "objects": [{"text": "A"}]}]}
    for k, v in rows:
        for p in (json.loads(k), *json.loads(v)):
            p = p.replace("{n}", "3")
            assert not main._new_deck_topic(p, deck), p
            assert not main._turn_may_search(p), p
