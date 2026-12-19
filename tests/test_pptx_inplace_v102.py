"""v102: «🤖 AI bilan matnini tahrirlash» in the bot keeps the user's own design — text is replaced inside the file."""
import asyncio
import io
import zipfile

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.util import Inches, Pt

from backend import telegram_bot as tb
from backend.services import pptx_inplace as px


def _designed_pptx() -> bytes:
    prs = Presentation()
    for i, (title, body) in enumerate([("Qora tuynuklar", "Koinotning sirli obyektlari"),
                                       ("Tuzilishi", "Voqealar gorizonti\nSingulyarlik")]):
        s = prs.slides.add_slide(prs.slide_layouts[6])
        s.background.fill.solid()
        s.background.fill.fore_color.rgb = RGBColor(0x10, 0x10, 0x30)
        tb_ = s.shapes.add_textbox(Inches(1), Inches(1), Inches(6), Inches(1))
        r = tb_.text_frame.paragraphs[0].add_run()
        r.text = title
        r.font.size, r.font.bold, r.font.name = Pt(40), True, "Georgia"
        r.font.color.rgb = RGBColor(0xFF, 0xCC, 0x00)
        box = s.shapes.add_textbox(Inches(1), Inches(3), Inches(6), Inches(2))
        for k, line in enumerate(body.split("\n")):
            p = box.text_frame.paragraphs[0] if k == 0 else box.text_frame.add_paragraph()
            a, b = p.add_run(), p.add_run()
            a.text, b.text = line[:4], line[4:]
            a.font.size = b.font.size = Pt(22)
            a.font.color.rgb = b.font.color.rgb = RGBColor(0xEE, 0xEE, 0xFF)
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


def test_paragraphs_have_ids_in_slide_order():
    slides = px.paragraphs(_designed_pptx())
    assert [s["n"] for s in slides] == [1, 2]
    texts = [p["text"] for p in slides[1]["paras"]]
    assert texts == ["Tuzilishi", "Voqealar gorizonti", "Singulyarlik"]
    assert all(p["id"].startswith("2.") for p in slides[1]["paras"])


def test_apply_keeps_design_and_only_changes_text():
    data = _designed_pptx()
    slides = px.paragraphs(data)
    pid = slides[1]["paras"][1]["id"]
    title_id = slides[0]["paras"][0]["id"]
    edits = px.clean_edits([{"id": pid, "text": "Hodisalar gorizonti"}, {"id": "9.9", "text": "x"},
                            {"id": title_id, "text": "Qora tuynuklar"}], slides)
    assert edits == {pid: "Hodisalar gorizonti"}          # unknown id and unchanged text dropped
    new, changed = px.apply(data, edits)
    assert changed == {2}
    prs = Presentation(io.BytesIO(new))
    para = prs.slides[1].shapes[1].text_frame.paragraphs[0]
    assert para.text == "Hodisalar gorizonti"
    run = para.runs[0]
    assert run.font.size == Pt(22) and run.font.color.rgb == RGBColor(0xEE, 0xEE, 0xFF)
    assert prs.slides[1].background.fill.fore_color.rgb == RGBColor(0x10, 0x10, 0x30)
    t = prs.slides[0].shapes[0].text_frame.paragraphs[0].runs[0]
    assert t.font.name == "Georgia" and t.font.bold and t.text == "Qora tuynuklar"
    # every other package part is byte-for-byte the same
    a, b = zipfile.ZipFile(io.BytesIO(data)), zipfile.ZipFile(io.BytesIO(new))
    assert a.namelist() == b.namelist()
    diff = [n for n in a.namelist() if a.read(n) != b.read(n)]
    assert diff == ["ppt/slides/slide2.xml"]


def test_line_breaks_become_breaks():
    data = _designed_pptx()
    slides = px.paragraphs(data)
    pid = slides[0]["paras"][1]["id"]
    new, _ = px.apply(data, {pid: "Birinchi qator\nIkkinchi qator"})
    para = Presentation(io.BytesIO(new)).slides[0].shapes[1].text_frame.paragraphs[0]
    assert para.text == "Birinchi qator\vIkkinchi qator"


def _bot(monkeypatch, ai_reply):
    sent, edited, docs = [], [], []

    async def ensure(user):
        return ("u-7", "tg7@t.me")

    async def ai_json(system, prompt, mode):
        assert system == px.SYSTEM and "USER REQUEST" in prompt
        return ai_reply, 50

    async def fake_send(cid, text, kb=None):
        sent.append((text, kb))
        return {"message_id": 3}

    async def fake_edit(cid, mid, text, kb=None):
        edited.append((text, kb))

    async def fake_doc(cid, name, data, mime, caption=""):
        docs.append((name, data))
        return True

    async def charge(uid, email, pages, tokens, mode, meta):
        return ({"free_credits": 1000, "paid_credits": 0}, pages * 20)

    async def noop(*a, **k):
        return None
    monkeypatch.setattr(tb, "_ensure_uid", ensure)
    monkeypatch.setattr(tb, "_usage_now_sync", lambda uid, email: {"free_credits": 4000, "paid_credits": 0})
    monkeypatch.setattr(tb, "_ai_json", ai_json)
    monkeypatch.setattr(tb, "_send", fake_send)
    monkeypatch.setattr(tb, "_edit", fake_edit)
    monkeypatch.setattr(tb, "tg_send_document", fake_doc)
    monkeypatch.setattr(tb, "_charge", charge)
    monkeypatch.setattr(tb, "tg", noop)
    monkeypatch.setattr(tb, "_deck_insert_sync", lambda *a: 55)
    monkeypatch.setattr(tb, "_deps", {**tb._deps, "total_credits": lambda u: 4000,
                                       "MODES": {"fast": {"page": 20, "chat": 1}, "deep": {"page": 60, "chat": 3}}})
    monkeypatch.setattr(tb, "_page_units", lambda mode, usage=None: 20)
    return sent, edited, docs


def test_bot_flow_edits_the_users_own_file(monkeypatch):
    data = _designed_pptx()
    pid = px.paragraphs(data)[1]["paras"][0]["id"]
    sent, edited, docs = _bot(monkeypatch, {"reply": "Sarlavha o'zgardi", "edits": [{"id": pid, "text": "Ichki tuzilishi"}]})
    tb._chats.pop(7, None)
    st = tb._state(7)
    st.update(mode="fast")
    key = tb._file_put(7, "qora.pptx", data)
    asyncio.run(tb._run_import(7, {"id": 7}, "", "qora.pptx", data, keep_key=key))
    assert st["src_pptx"] == {"key": key, "deck_id": 55} and st["ui"] == "edit"
    assert "Dizayningiz saqlanadi" in edited[-1][0]
    asyncio.run(tb._run_edit(7, {"id": 7}, "2-slayd sarlavhasini o'zgartir"))
    assert len(docs) == 1 and docs[0][0] == "qora.pptx"
    prs = Presentation(io.BytesIO(docs[0][1]))
    assert prs.slides[1].shapes[0].text_frame.text == "Ichki tuzilishi"
    assert prs.slides[1].shapes[0].text_frame.paragraphs[0].runs[0].font.name == "Georgia"
    assert tb._files[key]["data"] == docs[0][1]              # the editor button opens the edited file
    assert "Dizayn o'zgarmadi" in edited[-1][0]


def test_bot_flow_chat_only_sends_no_file(monkeypatch):
    data = _designed_pptx()
    sent, edited, docs = _bot(monkeypatch, {"reply": "Men faqat matnni o'zgartira olaman.", "edits": []})
    tb._chats.pop(8, None)
    st = tb._state(8)
    st.update(mode="fast")
    key = tb._file_put(8, "a.pptx", data)
    asyncio.run(tb._run_import(8, {"id": 8}, "", "a.pptx", data, keep_key=key))
    asyncio.run(tb._run_edit(8, {"id": 8}, "yangi rasm qo'sh"))
    assert not docs and "faqat matnni" in edited[-1][0]
