"""v101: search results in the auto-check turn were judged against «👁 Avtomatik tekshiruv…», not the deck."""
import json
import main
from backend.services import vision


DECK = json.dumps({"presentation": [
    {"slide": 1, "elements": [{"type": "text", "text": "Stomatologiya tarixi"}]},
    {"slide": 2, "elements": [{"type": "text", "text": "Antik davr: Yunoniston va Rim"}, {"type": "text", "text": "Gippokrat"}]},
]})


def test_deck_topic_takes_slide_titles():
    t = main._deck_topic(DECK)
    assert "Stomatologiya tarixi" in t and "Antik davr" in t and "Gippokrat" not in t


def test_auto_check_turn_uses_deck_not_prompt():
    t = main._search_topic("👁 Avtomatik tekshiruv — tayyor slaydlar", {"auto_check": True, "deck_state": DECK})
    assert "Avtomatik" not in t and "Stomatologiya tarixi" in t


def test_normal_turn_keeps_user_words_and_deck():
    t = main._search_topic("3-slaydga rasm qo'y", {"deck_state": DECK})
    assert t.startswith("3-slaydga rasm qo'y") and "Stomatologiya" in t
    assert main._search_topic("Amir Temur", {}) == "Amir Temur"


def test_dark_pictures_count_as_mismatch():
    assert "very dark" in vision._SEE_QUESTION


def test_only_seen_fitting_pictures_when_some_fit():
    res = [{"url": "1"}, {"url": "2", "seen": "Hippocrates bust", "best": True}, {"url": "3", "seen": "dark", "fits": False}]
    assert [r["url"] for r in main._seen_first(res)] == ["2"]
    assert [r["url"] for r in main._seen_first([{"url": "a"}, {"url": "b"}])] == ["a", "b"]   # nothing seen: keep order
