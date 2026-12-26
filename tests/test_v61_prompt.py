"""v61: system prompt — til qoidasi eng boshida, bo'lim raqamlari takrorlanmaydi, ziddiyatli qoidalar yo'q."""
import re
from pathlib import Path

import main


def _prompt() -> str:
    return main._read_default_system_prompt()


def test_language_rule_is_first():
    p = _prompt()
    assert p.find("RULE #1 — LANGUAGE") < 1500
    # v134: one short rule; every turn also carries its own language note (prompt_builder)
    assert "Reply in the language of the user's latest message (if unclear, match the previous turn)." in p
    assert "NEVER answer in Uzbek" not in p
    src = (Path(main.__file__).parent / "backend/services/prompt_builder.py").read_text(encoding="utf-8")
    assert src.count("[LANGUAGE RULE] Reply in the language of the user's latest message") == 1 and "NEVER answer in Uzbek" not in src


def test_section_numbers_unique():
    nums = re.findall(r"^### ([0-9]+[A-Za-z]?)[.)]", _prompt(), re.M)
    dup = {n for n in nums if nums.count(n) > 1}
    assert not dup, dup
    assert not re.search(r"^2[789]\)", _prompt(), re.M)


def test_no_conflicting_rules():
    p = _prompt()
    assert "url set to a short ENGLISH search phrase" not in p           # GIF: faqat qidiruvdan kelgan URL
    assert "prefer 28–32" not in p and "card.left + 28" not in p          # padding hamma joyda 24
    assert "height comes from the text" not in p                         # text height majburiy
    assert "section 29" not in p
    assert "replace_slide has non-empty elements" in p
    assert p.find("### 0D. TITLE SLIDE") < p.find("### 2. LAYOUT LAW")


def test_server_balance_block_example_is_logical():
    from backend.services import prompt_builder          # Audit M5: the balance block moved here
    src = open(main.__file__, encoding="utf-8").read() + open(prompt_builder.__file__, encoding="utf-8").read()
    assert "masalan 10 ta, balans" not in src
    assert "masalan {bal + 10} ta" in src
    assert 'action = \\"create_slides\\" count=N yoki' not in src
