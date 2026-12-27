"""v130: the deck is planned first, pictures only where they are needed; Pro designs; small memory for big photos."""
import asyncio
import io
import json
import re
from pathlib import Path
from types import SimpleNamespace as NS

import main
from backend.services import image_shrink, prompt_builder as pb

ROOT = Path(__file__).resolve().parents[1]


def _client(answer, seen):
    class _C:
        async def create(self, **kw):
            seen.append(kw)
            return NS(choices=[NS(message=NS(content=json.dumps(answer)))])
    return NS(chat=NS(completions=_C()))


def test_picture_quota():
    assert main._picture_quota("Sun'iy intellekt haqida 10 ta slayd", 10) == 3
    assert main._picture_quota("Kosmos haqida 10 ta slayd, har bir slaydga rasm qo'y", 10) == 10
    assert main._picture_quota("Kosmos haqida 10 ta slayd rasm bilan", 10) == 5
    assert main._picture_quota("10 ta slayd, 2 ta rasm", 10) == 2


def test_plan_gives_pictures_only_to_the_chosen_slides(monkeypatch):
    found, seen = [], []
    monkeypatch.setattr(main, "_search_images_sync", lambda q, kind, n: found.append(q) or [{"url": f"https://m.example/{q}.jpg"}])
    plan = {"slides": [{"title": "Muqova", "layout": "cover", "picture": "robot hand"},
                       {"title": "Tarix", "layout": "timeline", "picture": ""},
                       {"title": "Alan Turing", "layout": "photo_text", "picture": "alan turing portrait"}]}
    txt = asyncio.run(main._deep_presearch(_client(plan, seen), "AI 3 ta slayd", 3, None, {}, plan_for="AI 3 ta slayd"))
    assert found == ["alan turing portrait"]                       # never the cover
    assert "TAQDIMOT REJASI" in txt and re.search(r'3\. Alan Turing \| photo_\w+ \| rasm: "alan turing portrait"', txt)
    assert "2. Tarix | timeline | rasmsiz" in txt and "m.example" in txt
    assert "art director" in seen[0]["messages"][0]["content"]


def test_plan_without_pictures_still_reaches_the_writer(monkeypatch):
    monkeypatch.setattr(main, "_search_images_sync", lambda *a: (_ for _ in ()).throw(AssertionError("no search")))
    plan = {"slides": [{"title": "A", "layout": "cover", "picture": ""}, {"title": "B", "layout": "pyramid", "picture": ""}]}
    txt = asyncio.run(main._deep_presearch(_client(plan, []), "2 ta slayd", 3, None, {}, plan_for="2 ta slayd"))
    assert "TAQDIMOT REJASI" in txt and "TAYYOR" not in txt


def test_too_many_pictures_are_cut(monkeypatch):
    found = []
    monkeypatch.setattr(main, "_search_images_sync", lambda q, kind, n: found.append(q) or [{"url": f"https://m.example/{q}.jpg"}])
    plan = {"slides": [{"title": str(i), "layout": "photo_text", "picture": f"thing {i}"} for i in range(1, 11)]}
    asyncio.run(main._deep_presearch(_client(plan, []), "x", 10, None, {}, plan_for="Mavzu haqida 10 ta slayd"))
    assert sorted(set(found)) == ["thing 2", "thing 3", "thing 4"]


def test_backdrop_goes_behind_at_most_two_slides():
    plan = [{"title": str(i), "layout": "quote", "picture": "", "backdrop": f"calm {i}"} for i in range(1, 5)]
    txt, qs = main._deck_plan_block(plan, 3)
    assert qs == ["calm 1", "calm 2"] and txt.count("ORQA FON (set_background_url)") == 2


def test_prompt_and_js_have_the_same_pro_themes():
    js = "\n".join((ROOT / f"js/{f}.js").read_text(encoding="utf-8") for f in ("76_pro_design", "80_pro_more"))
    prompt = (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    rows = re.findall(r"^    \['([a-z]+)', (?:'[^'\\]*'|'Cho\\'qqi'), '(#\w{6})', '(#\w{6})', '(#\w{6})', '(#\w{6})', '(#\w{6})', '#\w{6}', '(#\w{6})'", js, re.M)
    rows += re.findall(r"^    \['(aurora)', 'Shimol yog\\'dusi', '(#\w{6})', '(#\w{6})', '(#\w{6})', '(#\w{6})', '(#\w{6})', '#\w{6}', '(#\w{6})'", js, re.M)
    assert len({r[0] for r in rows}) == 32 == len(main._PRO_THEMES) and {r[0] for r in rows} == set(main._PRO_THEMES)
    assert main._DARK_THEMES == {r[0] for r in rows if sum(int(r[1][i:i + 2], 16) for i in (1, 3, 5)) < 300}
    for tid, bg, title, body, a1, a2, card in rows:
        assert re.search(rf'"{tid}" — .*: bg {bg}, title {title}, body {body}, accents {a1} {a2}, card {card}', prompt), tid
    for item in re.findall(r"KIT\.addItem\('(\w+)'", js):
        assert f'"item":"{item}"' in prompt, item
    assert "DEFAULT for NEW slides / presentations = include real" not in prompt


def test_theme_art_is_not_sent_as_content():
    src = (ROOT / "backend/services/prompt_builder.py").read_text(encoding="utf-8")
    assert 'o.get("ssRole") == "bgdecor"' in src and hasattr(pb, "sanitize_inline")


def test_big_photo_is_shrunk():
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (6000, 4000), (200, 80, 20)).save(buf, "JPEG", quality=95)
    out = image_shrink.shrink(buf.getvalue(), "image/jpeg")
    data = out[0] if isinstance(out, tuple) else out
    assert max(Image.open(io.BytesIO(data)).size) <= image_shrink.MAX_SIDE


def test_background_photo_is_wide(monkeypatch):
    pics = [{"url": "https://m.example/tall.jpg", "width": 800, "height": 1200}, {"url": "https://m.example/wide.jpg", "width": 1600, "height": 900}]
    monkeypatch.setattr(main, "_search_images_sync", lambda q, kind, n: [dict(p) for p in pics])
    monkeypatch.setattr(main._vision, "available", lambda: False)
    plan = {"slides": [{"title": "A", "layout": "cover"}, {"title": "B", "layout": "big_quote", "backdrop": "calm sea"}]}
    txt = asyncio.run(main._deep_presearch(_client(plan, []), "2 ta slayd", 3, None, {}, plan_for="2 ta slayd"))
    assert "wide.jpg" in txt and "tall.jpg" not in txt
    assert main._wide_only(pics[:1]) == pics[:1]


def test_one_tap_changes_search_pictures_only_when_asked():
    js = (ROOT / "js/76_pro_design.js").read_text(encoding="utf-8")
    prompts = dict(re.findall(r"^    \['(\w+)', '.*?', '\w+', \"(\{n\}-slayd.*?)\"\]", js, re.M))
    assert set(prompts) == {"cards", "table", "flow", "short", "photo"}
    for k, p in prompts.items():
        p = p.replace("{n}", "3")
        assert not main._new_deck_topic(p, {"total_slides": 5, "presentation": [{"slide": 1, "objects": [{"text": "A"}]}]}), k
        assert main._turn_may_search(p) == (k == "photo"), k


def test_a_picture_that_is_not_found_leaves_no_hole(monkeypatch):
    monkeypatch.setattr(main, "_search_images_sync", lambda q, kind, n: [{"url": "https://m.example/a.jpg"}] if "turing" in q else [])
    plan = {"slides": [{"title": "A", "layout": "cover"}, {"title": "B", "layout": "photo_text", "picture": "alan turing"},
                       {"title": "C", "layout": "photo_text", "picture": "zzz qqq"}, {"title": "D", "layout": "big_quote", "backdrop": "xxx yyy"}]}
    txt = asyncio.run(main._deep_presearch(_client(plan, []), "10 ta slayd", 3, None, {}, plan_for="10 ta slayd"))
    assert 'rasm: "alan turing"' in txt and "a.jpg" in txt
    assert "zzz qqq" not in txt and "rasm topilmadi" in txt and "xxx yyy" not in txt
