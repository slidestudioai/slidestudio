"""v133/v134: «qo'lda yasalgandek» = plain slides, «sodda» = few easy words with a design; a labelled scheme is accepted when a scheme was asked for."""
import re
from pathlib import Path

import pytest

import main
from backend.services import prompt_builder as pb

ROOT = Path(__file__).resolve().parent.parent


@pytest.mark.parametrize("t", [
    "unversetet uchun soddaroq bolsn qolda yaslgandek", "qolda yaslgandek bolsn", "qo'lda qilingandek", "qo‘lda yasalganga o‘xshasin", "dizaynsiz qil",
    "talaba o'zi qilgandek bo'lsin", "как будто сам студент делал", "make plain slides", "handmade look", "AI yasaganga o'xshamasin",
    "ai haqida unverstet uchun ai qilagni bilnb qolmasn", "AI qilgani bilinmasin", "ai yozgani bilinib qolmasin", "чтобы не было видно, что это сделал ИИ"])
def test_handmade_is_heard(t):
    assert pb.design_mode(t) == "hand", t


@pytest.mark.parametrize("t", [
    "unversetet uchun soddaroq bolsn", "Yurak haqida 10 ta slayd, sodda bo'lsin", "oddiy slayd yasab ber", "sodda dizayn", "сделай попроще", "простой дизайн",
    "simple design please", "soddaroq tilda yoz", "oddiy so'zlar bilan yoz", "sodda qilib tushuntir", "простыми словами"])
def test_simple_is_not_handmade(t):
    assert pb.design_mode(t) == "simple", t


@pytest.mark.parametrize("t", [
    "Oddiy kasrlar haqida 8 ta slayd", "Sodda gaplar mavzusida slayd", "Простые числа, 10 слайдов", "simple machines physics", "Kosmos haqida 10 ta slayd", "qo'lda yozilgan kitoblar tarixi", "AI qilgan xatolar haqida slayd", "AI qilgan ishlar bilan tanishtir"])
def test_a_topic_is_not_a_mode(t):
    assert pb.design_mode(t) == "", t


def test_simple_keeps_the_design():
    plan = [{"title": "Yurak", "layout": "cover"}, {"title": "A", "layout": "mindmap"}, {"title": "B", "layout": "open_columns"}, {"title": "C", "layout": "stairs"}, {"title": "D", "layout": "split_panel"}]
    lays = [x["layout"] for x in main._easy_layouts(plan)]
    assert lays == ["cover", "open_columns", "open_list", "flow", "open_list"]
    txt, _qs = main._deck_plan_block(main._easy_layouts(plan), 2, "labor")
    assert "labor" in txt and "hand_" not in txt
    assert "not a white page" in pb._MODE_NOTES["simple"] and "White page" in pb._MODE_NOTES["bare"]


def test_hand_plan():
    plan = [{"title": "Yurak", "layout": "cover", "picture": "x"}, {"title": "Anatomiya", "layout": "photo_side", "picture": "human heart anatomy", "kind": "diagram"},
            {"title": "Farqlar", "layout": "table"}, {"title": "Kameralar", "layout": "hand_blocks"}, {"title": "Garvey", "layout": "flow", "picture": "William Harvey portrait"}, {"title": "Xulosa", "layout": "conclusion", "backdrop": "sea"}]
    txt, qs = main._hand_plan_block(plan, 1, plain=True)
    assert qs == ["human heart anatomy"] and "QO'LDA REJIM" in txt and "sea" not in txt
    rows = re.findall(r"^\d+\. .*$", txt, re.M)
    assert [r.split(" | ")[1] for r in rows] == ["hand_cover", "hand_photo", "table", "hand_blocks", "hand_text", "hand_text"]
    assert "Dizayn (mavzu)" not in txt


def test_items_are_known_and_documented():
    js, p = (ROOT / "js/79_hand_slides.js").read_text(encoding="utf-8"), (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    for k in ("hand_cover", "hand_text", "hand_blocks", "hand_photo"):
        assert f"addItem('{k}'" in js and f'"item":"{k}"' in p


def test_a_scheme_is_kept_when_the_looked_at_ones_failed():
    f = [{"url": "a", "seen": "a red paper heart", "fits": False}, {"url": "b", "title": "Diagram of the human heart (cropped)"}, {"url": "c", "title": "Lung"}]
    assert [x["url"] for x in main._seen_first(f, "human heart anatomy diagram")] == ["b"]
    assert main._seen_first(f, "red bridge") == []


def test_a_labelled_drawing_is_never_a_background():
    _t, qs = main._deck_plan_block([{"title": "A", "layout": "cover"}, {"title": "B", "layout": "big_quote", "backdrop": "human heart anatomy illustration"}], 3, "labor")
    assert qs == []


def test_the_prompt_agrees_with_itself():
    p = (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    js = "".join(f.read_text(encoding="utf-8") for f in (ROOT / "js").glob("*.js"))
    listed = p[p.index("### 13. ACTIONS"):p.index("Action semantics")]
    for a in set(re.findall(r'"action":"([a-z_]+)"', p)):
        assert a in listed, f"{a}: used in the prompt, not in the list of actions"
        assert f"'{a}'" in js, f"{a}: the editor does not know it"
    heads = set(re.findall(r"^#{3,4} (\d+[A-Z]?\d?[a-z]?)\.", p, re.M))
    assert not set(re.findall(r"[Ss]ections? (\d+[A-Z]?\d?[a-z]?)\b", p)) - heads
    assert p.index("### DESIGN MODE") < p.index("### 0A.") and p.count("### 0E5.") == 1
    assert "≥ 30% of the slide empty" not in p and "update_object" not in p
    assert p.index("### 0E5.") < p.index("### 0E6.") and len(p) < 92_000          # it had grown to 113 000 by saying things 3-4 times
