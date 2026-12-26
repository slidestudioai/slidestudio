"""v132: pictures with printed words go last, complete lists, the planner asks for a portrait."""
from pathlib import Path

import main
from backend import image_search

ROOT = Path(__file__).resolve().parent.parent


def test_a_photo_with_writing_goes_last():
    stand = {"url": "s", "seen": "museum display board with a headline and an old photo of Yuri Gagarin", "best": True, "fits": True}
    face = {"url": "f", "seen": "portrait of Yuri Gagarin in uniform, no text, no watermark", "fits": True}
    r = main._seen_first([stand, face], "Yuri Gagarin")
    assert [x["url"] for x in r] == ["f", "s"] and "best" not in r[1]
    assert main._seen_first([stand], "Yuri Gagarin")[0]["url"] == "s"            # nothing else: better than no picture
    assert main._seen_first([stand, face], "Gagarin museum poster")[0]["url"] == "s"
    assert stand["best"] is True                                                  # the cached result is not changed


def test_title_score():
    s = image_search._score
    a, b = ({"title": t, "width": 1600, "height": 1000} for t in ("Yuri Gagarin portrait", "Yuri Gagarin museum exhibit poster"))
    assert s(a, ["yuri", "gagarin"]) > s(b, ["yuri", "gagarin"])
    assert s(b, ["museum", "poster"]) > s(b, ["yuri", "gagarin"])


def test_complete_sets_rule():
    p = (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    assert "COMPLETE SETS" in p and "Uran, Neptun" in p
    assert "listed COMPLETE" in main._deck_plan_system(5, 10)
