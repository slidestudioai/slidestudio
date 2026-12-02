"""«Ko'rib chiq / taklif qil» turns: the edits block never reaches the browser (no edit, no page charge)."""
import main


def _run(chunks):
    cut = main._ReviewCut()
    return "".join(cut.feed(c) for c in chunks), cut


def test_review_cut_drops_everything_from_the_fence():
    out, cut = _run(["Xatolar: 1. Sarlavha kichik.\n", "Qo'llaymi?\n``", "`json\n{\"actions\":[{\"action\":\"replace_slide\"}]}", "\n```"])
    assert out.rstrip() == "Xatolar: 1. Sarlavha kichik.\nQo'llaymi?"
    assert cut.cut and "replace_slide" not in out


def test_review_cut_keeps_plain_text_and_single_backticks():
    out, cut = _run(["Matn `kod` bor", " va ", "oxiri."])
    assert out == "Matn `kod` bor va oxiri."
    assert not cut.cut


def test_review_note_and_vision_rules_name_the_editor_labels():
    assert "Do NOT output" in main._REVIEW_ONLY_NOTE
    assert "NOT part of the slides" in main._vision._SYS
