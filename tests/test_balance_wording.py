"""v98: an unlimited (∞) user must never read «Balansingizda 10 varaq qoldi» — the AI copied the example
sentence from the main prompt when a big deck did not fit in one answer."""
from pathlib import Path

from backend.services.prompt_builder import ai_balance_rules

ROOT = Path(__file__).resolve().parent.parent


def test_unlimited_block_forbids_balance_talk():
    txt = ai_balance_rules({"unlimited": True}, "fast")
    assert "CHEKSIZ" in txt
    assert "HECH QACHON" in txt and "davom ettiraymi" in txt
    assert "Joriy balans" not in txt


def test_main_prompt_has_no_ready_balance_sentence():
    p = (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    assert "Balansingizda X ta varaq qoldi" not in p      # the sentence lives only in the real balance block
    assert "NOT a balance problem" in p


def test_paid_block_still_gives_the_sentence():
    txt = ai_balance_rules({"credits": 0, "paid_credits": 0}, "fast")
    assert "Balansingizda" in txt
