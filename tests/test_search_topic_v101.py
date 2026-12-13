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


def test_uzbek_queries_are_found_and_english_kept():
    for q in ("tish shifokori bemor qabulida", "stomatologiya talabalari amaliyotda", "stomatologik asboblar va jihozlar"):
        assert main._NOT_ENGLISH_RE.search(q), q
    for q in ("dentist examining patient", "solar panels on roof", "molecular biology lab", "Hippocrates bust statue"):
        assert not main._NOT_ENGLISH_RE.search(q), q


def test_uzbek_query_is_translated():
    import asyncio

    class _Msg:
        content = '{"queries": ["dentist with patient"]}'

    class _C:
        class chat:
            class completions:
                @staticmethod
                async def create(**kw):
                    return type("R", (), {"choices": [type("Ch", (), {"message": _Msg})]})
    jobs = asyncio.run(main._english_queries(_C, [("tish shifokori bemor qabulida", "photo"), ("DNA helix", "photo")]))
    assert jobs == [("dentist with patient", "photo"), ("DNA helix", "photo")]


def test_pool_offers_only_seen_fitting_pictures():
    from backend.services import image_pool as P
    P.add_results("k101", "q", "photo", [{"url": "https://x/a"}, {"url": "https://x/b"}, {"url": "https://x/c"}])
    P.mark_seen("k101", [{"url": "https://x/a", "seen": "tractor in a field", "fits": False}, {"url": "https://x/b", "seen": "dentist"}])
    assert [i["url"] for i in P.unused("k101", "photo", seen_only=True)] == ["https://x/b"]
    assert "https://x/a" not in [i["url"] for i in P.unused("k101", "photo")]


def test_rejected_and_seen_flags_go_to_the_browser():
    from backend.services import image_pool as P
    P.add_results("k102", "q", "photo", [{"url": "https://x/t"}, {"url": "https://x/d"}])
    P.mark_seen("k102", [{"url": "https://x/t", "seen": "tractor", "fits": False}, {"url": "https://x/d", "seen": "dentist"}])
    assert P.rejected("k102") == ["https://x/t"]
    assert P.client_list("k102") == [{"url": "https://x/d", "kind": "photo", "seen": 1}]
