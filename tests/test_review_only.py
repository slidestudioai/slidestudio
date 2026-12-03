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


def test_varoq_spelling_is_understood_like_varaq():
    # the site itself writes «varoq»; before, «5 ta varoq» / «3-varoqni» were not recognised
    assert main._N_SLIDES_RE.search("O'zbekiston, 5 ta varoq").group(1) == "5"
    assert main._N_SLIDES_RE.search("5 ta varaq").group(1) == "5"
    from backend import telegram_bot
    assert telegram_bot._NUM_A.search("3-varoqni qisqartir").group(1) == "3"
    assert telegram_bot.COUNT_RE.search("8 ta varoq").group(1) == "8"


def test_paid_stock_previews_are_not_offered():
    from backend.image_search import usable
    assert not usable({"url": "https://img.freepik.com/premium-photo/students-studying-library_1-1655.jpg?w=2000"})
    assert not usable({"url": "https://image.shutterstock.com/image-photo/x-600w-1.jpg"})
    assert usable({"url": "https://img.freepik.com/free-photo/doctor_1.jpg"})
    assert usable({"url": "https://images.pexels.com/photos/1/a.jpeg"})


def test_promised_edit_without_actions_is_recognised():
    r = main._PROMISED_EDIT_RE
    assert r.search("Tushundim — matnlarni to'g'rilab, joylashuvini tekislayman.")
    assert r.search("I'll fix the layout now.") and r.search("Сейчас исправлю.")
    assert not r.search("Salom! Qanday yordam kerak?") and not r.search("Rasmda mushuk bor.")
