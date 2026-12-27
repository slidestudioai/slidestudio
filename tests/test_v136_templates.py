"""v136: «qo'lda yasalgandek» keeps colours and a simple template; only «dizaynsiz», «oq fon», "plain" give the bare white page."""
import re
from pathlib import Path

import pytest

import main
from backend.services import prompt_builder as pb

ROOT = Path(__file__).resolve().parent.parent
PLAN = [{"title": "AI", "layout": "cover"}, {"title": "Tarix", "layout": "timeline"}, {"title": "Turlar", "layout": "hand_blocks"}, {"title": "Jarayon", "layout": "flow"},
        {"title": "Farq", "layout": "compare"}, {"title": "Reja", "layout": "mindmap"}]


@pytest.mark.parametrize("t,plain", [
    ("AI haqida slayd, qo'lda yasalgandek", False), ("ai haqida unverstet uchun ai qilagni bilnb qolmasn", False), ("handmade look", False),
    ("dizaynsiz qil", True), ("qo'lda yasalgandek, oq fonda", True), ("make plain slides", True), ("без дизайна", True)])
def test_who_gets_the_white_page(t, plain):
    assert pb.design_mode(t) == "hand" and pb.hand_plain(t) is plain


def test_the_plan_names_one_template():
    txt, _ = main._hand_plan_block(PLAN, 2, "tidy_green")
    assert txt.count("tidy_green") >= 3 and '"action":"set_theme"' in txt
    assert [r.split(" | ")[1] for r in re.findall(r"^\d+\. .*$", txt, re.M)] == ["hand_cover", "timeline", "hand_blocks", "flow", "hand_text", "hand_text"]
    assert re.search(r'Shablon: "tidy_\w+"', main._hand_plan_block(PLAN, 2, "neural")[0])                # a Pro theme or nothing: a template by the topic
    many = {re.search(r'Shablon: "(\w+)"', main._hand_plan_block([{"title": t}], 2)[0])[1] for t in ("Yurak", "Kosmos", "Amir Temur", "Ekologiya", "Iqtisod", "Kimyo")}
    assert len(many) > 2


def test_a_plain_plan_has_no_colours():
    txt, _ = main._hand_plan_block(PLAN, 2, "tidy_green", plain=True)
    assert "tidy_" not in txt and '"plain":true' in txt and "timeline" not in txt
    assert "tidy_" not in main._hand_plan_system(2, 6, True) and "tidy_blue" in main._hand_plan_system(2, 6)


def test_templates_are_the_same_everywhere():
    js, p = (ROOT / "js/79_hand_slides.js").read_text(encoding="utf-8"), (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    ids = set(re.findall(r"\[\['(tidy_\w+)'", js))
    assert ids == set(main._TIDY) and len(ids) == 10
    sec = p[p.index("### 0E5."):p.index("### 0E6.")]
    assert ids <= set(re.findall(r"tidy_\w+", sec))


def test_the_same_topic_does_not_always_get_the_same_design():
    got = {main._one_theme({"themes": ["orbit", "atom", "chip"]}, main._PRO_THEMES) for _ in range(80)}
    assert got == {"orbit", "atom", "chip"}
    assert main._one_theme({"themes": ["tidy_red"]}, main._TIDY) == "tidy_red" == main._one_theme({"theme": "Tidy_Red"}, main._TIDY)
    assert main._one_theme({"themes": ["none", None, 5]}, main._TIDY) == "" == main._one_theme(None, main._TIDY)
    assert '"themes"' in main._deck_plan_system(3, 8) and '"themes"' in main._hand_plan_system(3, 8)


def test_no_example_of_the_prompt_is_tied_to_one_design():
    p = (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    named = set(re.findall(r'"(?:style|theme)":"([a-z_]+)"', p))
    assert not named & (set(main._PRO_THEMES) | set(main._TIDY)), named
