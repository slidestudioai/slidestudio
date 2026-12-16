import pathlib, re

ROOT = pathlib.Path(__file__).resolve().parents[1]


def test_references_slide_is_opt_in():
    p = (ROOT / "default_system_prompt.txt").read_text(encoding="utf-8")
    assert "NOTHING EXTRA (v101)" in p
    assert '"Foydalanilgan adabiyotlar" — ONLY when the user asks for it' in p
    assert "summary/thanks" not in p


def test_vision_no_images_ends_the_step():
    m = (ROOT / "main.py").read_text(encoding="utf-8")
    i = m.index('"error": "no_images"')
    assert 'return [], "", "no_images"' in m[i:i + 400]
    v = (ROOT / "js" / "60_vision.js").read_text(encoding="utf-8")
    assert "data.error === 'no_images'" in v
    w = (ROOT / "js" / "04_websocket_stream.js").read_text(encoding="utf-8")
    assert re.search(r"ss-step\.searching", w)
