"""v101: a photographed book page — the picture model gives the picture area as a crop, or says it is text only."""
import json
import re

from backend.services import vision


def test_picture_area_becomes_a_crop():
    n = vision._crop_hints("Book page, a drawing of a tooth. pics: 10 32 88 71")
    crop = json.loads(re.search(r'"crop":(\{[^}]+\})', n).group(1))
    assert crop == {"left": 9, "top": 31, "right": 11, "bottom": 28}
    assert "pics:" not in n and "drawing of a tooth" in n


def test_text_only_page():
    n = vision._crop_hints("A page of dense text. pics: none")
    assert "TEXT ONLY" in n and "do not place this photo" in n


def test_several_areas_and_bad_boxes():
    n = vision._crop_hints("Two photos. pics: 5 5 45 40; 55 50 95 95; 1 1 2 2")
    assert n.count('{"left"') == 2                       # the 1x1 % box is dropped
    assert vision._crop_hints("no area words here") == "no area words here"


def test_parse_reply_keeps_the_hint():
    notes, _ = vision.parse_reply("I1 :: Book page with a map. pics: 20 10 80 50\nANSWER :: ok", 1)
    assert '"crop":{"left":19,"top":9,"right":19,"bottom":49}' in notes[1]


def test_model_and_ai_are_told():
    assert "pics: x1 y1 x2 y2" in vision._SYS and "pics: none" in vision._SYS
    p = open("default_system_prompt.txt", encoding="utf-8").read()
    assert "PHOTO OF A PAGE" in p and "TEXT ONLY" in p
