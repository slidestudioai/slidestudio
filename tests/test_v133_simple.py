"""v133: «sodda / qo'lda yasalgandek» = plain slides; a labelled scheme is accepted when a scheme was asked for."""
import re
from pathlib import Path

import pytest

import main
from backend.services import prompt_builder as pb

ROOT = Path(__file__).resolve().parent.parent


@pytest.mark.parametrize("t", [
    "unversetet uchun soddaroq bolsn", "qolda yaslgandek bolsn", "Yurak haqida 10 ta slayd, sodda bo'lsin", "oddiy slayd yasab ber", "qo'lda qilingandek",
    "qo‘lda yasalganga o‘xshasin", "sodda dizayn", "dizaynsiz qil", "сделай попроще", "простой дизайн", "как будто сам студент делал", "make plain slides", "simple design please", "handmade look"])
def test_simple_is_heard(t):
    assert pb.wants_simple(t), t


@pytest.mark.parametrize("t", [
    "Oddiy kasrlar haqida 8 ta slayd", "Sodda gaplar mavzusida slayd", "sodda qilib tushuntir", "Простые числа, 10 слайдов", "simple machines physics", "Kosmos haqida 10 ta slayd",
    "oddiy so'zlar bilan yoz", "soddaroq tilda yoz"])
def test_a_topic_is_not_a_design(t):
    assert not pb.wants_simple(t), t


def test_simple_plan():
    plan = [{"title": "Yurak", "layout": "cover", "picture": "x"}, {"title": "Anatomiya", "layout": "photo_side", "picture": "human heart anatomy", "kind": "diagram"},
            {"title": "Farqlar", "layout": "table"}, {"title": "Kameralar", "layout": "simple_blocks"}, {"title": "Garvey", "layout": "flow", "picture": "William Harvey portrait"}, {"title": "Xulosa", "layout": "conclusion", "backdrop": "sea"}]
    txt, qs = main._simple_plan_block(plan, 1)
    assert qs == ["human heart anatomy"] and "SODDA REJIM" in txt and "sea" not in txt
    rows = re.findall(r"^\d+\. .*$", txt, re.M)
    assert [r.split(" | ")[1] for r in rows] == ["simple_cover", "simple_photo", "table", "simple_blocks", "simple_text", "simple_text"]
    assert "Dizayn (mavzu)" not in txt


def test_items_are_known_and_documented():
    js, p = (ROOT / "js/79_simple_slides.js").read_text(encoding="utf-8"), (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    for k in ("simple_cover", "simple_text", "simple_blocks", "simple_photo"):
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
