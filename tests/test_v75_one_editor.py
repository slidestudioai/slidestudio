"""v75: «Toza bot» — bitta kirish nuqtasi (Muharrir), Mini App telefonda fullscreen emas, fayl chatga keladi."""
import asyncio
import pytest
import hashlib
import hmac
import json
import os
import time
from urllib.parse import urlencode

import main  # noqa: F401
from backend import telegram_bot as tb
from tests.test_v66_i18n import _bot, _cb, _msg, _texts

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _init_data(uid=5551, token="123:TEST"):
    pairs = {"auth_date": str(int(time.time())), "user": json.dumps({"id": uid, "first_name": "Ali"})}
    check = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    pairs["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return urlencode(pairs)


# ------------------------------------------------------------------ bot: toza oqim
def test_big_reply_keyboard_is_gone():
    assert tb.kb_reply() == {"remove_keyboard": True}


def test_home_keyboard_three_buttons(monkeypatch):
    """v78: /start — faqat 🆕 Yangi slayd · 🚀 Muharrir (Mini App) · 💳 Balans."""
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    rows = tb.kb_home()["inline_keyboard"]
    assert [len(r) for r in rows] == [1, 1, 2, 2]
    assert rows[0][0]["callback_data"] == "new" and rows[2][0]["callback_data"] == "bal"
    assert rows[2][1]["callback_data"] == "set"                      # visible settings button (language is there)
    assert rows[1][0]["text"] == "🚀 Muharrir" and "web_app" in rows[1][0]


def test_start_greets_short_and_sets_menu_button(sb, monkeypatch):
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    http = _bot(monkeypatch)
    tb._chats.pop(5551, None)                     # boshqa testlardan qolgan chat holati
    asyncio.run(tb.handle_update(_msg("/start")))
    first = list(http.calls)                      # v78: /start darhol salomlashadi (til so'ralmaydi)
    http.calls.clear()
    asyncio.run(tb.handle_update(_cb("lang:en")))
    greet = [p for m, p in http.calls if m == "sendMessage" and "inline_keyboard" in (p.get("reply_markup") or {})][-1]
    assert "Write a topic" in greet["text"] and len(greet["text"]) < 200 and greet["text"].count("\n") <= 2
    assert greet["reply_markup"]["inline_keyboard"][1][0]["text"] == "🚀 Editor"
    menu = [p for m, p in http.calls if m == "setChatMenuButton"]
    assert menu and menu[-1]["menu_button"]["text"] == "✨ Editor" and "lang=en" in menu[-1]["menu_button"]["web_app"]["url"]
    # v83: no «⌛» helper message any more (it flashed for a second on the first message after a pause)
    assert not any(m == "sendMessage" and p.get("text") == "⌛" for m, p in first)
    assert not any(m == "deleteMessage" for m, p in first)


def test_old_keyboard_buttons_still_work(sb, monkeypatch):
    http = _bot(monkeypatch)
    tb._lang_remember(5551, "uz")
    asyncio.run(tb.handle_update(_msg("ℹ️ Yordam")))
    assert any("PPTX" in t and "3" in t for t in _texts(http))           # v83: the new guide (features, 3-day storage)


# ------------------------------------------------------------------ Mini App → chatga fayl
def _send_setup(monkeypatch):
    monkeypatch.setattr(tb, "ENABLED", True)
    monkeypatch.setattr(tb, "BOT_TOKEN", "123:TEST")
    tb._send_hits.clear()
    tb._lang_cache[5551] = "uz"
    sent = []

    async def fake_doc(chat_id, filename, data, mime, caption=""):
        sent.append((chat_id, filename, data.read(), mime, caption))
        return True
    monkeypatch.setattr(tb, "tg_send_document", fake_doc)
    return sent


def test_send_file_goes_to_the_same_user(client, monkeypatch):
    sent = _send_setup(monkeypatch)
    body = b"PK\x03\x04" + b"x" * 100
    r = client.post("/api/telegram/send-file?name=Mavzu.pptx", content=body,
                    headers={"X-Tg-Init-Data": _init_data(), "Content-Type": "application/octet-stream"})
    assert r.status_code == 200 and r.json()["ok"]
    assert sent[0][0] == 5551 and sent[0][1] == "Mavzu.pptx" and sent[0][2] == body
    assert "Muharrirdan" in sent[0][4]


def test_send_file_rejects_bad_auth_type_and_fake_content(client, monkeypatch):
    sent = _send_setup(monkeypatch)
    h = {"X-Tg-Init-Data": _init_data()}
    assert client.post("/api/telegram/send-file?name=a.pptx", content=b"PK\x03\x04", headers={"X-Tg-Init-Data": "bad"}).status_code == 401
    assert client.post("/api/telegram/send-file?name=a.exe", content=b"MZ", headers=h).status_code == 415
    assert client.post("/api/telegram/send-file?name=a.pdf", content=b"<html>", headers=h).status_code == 415
    assert client.post("/api/telegram/send-file?name=a.pdf", content=b"", headers=h).status_code == 400
    assert not sent


def test_send_file_rate_limited(client, monkeypatch):
    _send_setup(monkeypatch)
    h = {"X-Tg-Init-Data": _init_data()}
    codes = [client.post("/api/telegram/send-file?name=a.pdf", content=b"%PDF-1.4", headers=h).status_code for _ in range(8)]
    assert codes[:6] == [200] * 6 and codes[-1] == 429


# ------------------------------------------------------------------ Mini App JS
def _read(p):
    with open(os.path.join(ROOT, p), encoding="utf-8") as f:
        return f.read()


def test_phone_does_not_request_fullscreen():
    js = _read("js/33_v43_telegram.js")
    assert "isPhone" in js and "!isPhone && typeof tg.requestFullscreen" in js and "exitFullscreen" in js


def test_tg_send_module_loaded_and_exports_use_it():
    html = _read("index.html")
    assert "js/58_tg_send.js" in html
    assert "/api/telegram/send-file" in _read("js/58_tg_send.js")
    assert "(window.downloadBlob || downloadBlob)(outBlob" in _read("js/14_pptx_io.js")
    assert "doc.save(" not in _read("js/10_export_present.js")


def test_settings_button_opens_settings_with_language(sb, monkeypatch):
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    http = _bot(monkeypatch)
    asyncio.run(tb.handle_update(_cb("set")))
    sent = [p for m, p in http.calls if m in ("sendMessage", "editMessageText") and "⚙️" in str(p.get("text"))]
    assert sent, "the ⚙️ Sozlamalar button did nothing"
    datas = [b.get("callback_data") for row in sent[-1]["reply_markup"]["inline_keyboard"] for b in row]
    assert "langpick" in datas


def test_bot_deep_mode_is_locked_for_a_free_user(sb, monkeypatch):
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    http = _bot(monkeypatch)
    tb._chats.pop(5551, None)
    sb.tables.setdefault("user_usage", [])
    asyncio.run(tb.handle_update(_cb("smode:deep")))
    st = tb._state(5551)
    assert st.get("mode") != "deep"
    assert any("🔒" in str(p.get("text")) for m, p in http.calls if m == "sendMessage")


@pytest.mark.parametrize("text", ["salom", "Assalomu alaykum aka", "salooom", "Ассалому алайкум", "Привет бот",
                                  "Доброе утро", "Hiii", "Good morning!", "xayrli tong", "👋", "Salom, bot!"])
def test_many_greetings_are_recognised(text):
    assert tb.is_greeting(text)


@pytest.mark.parametrize("text", ["salom kosmos haqida slayd", "Assalomu alaykum, menga 5 ta slayd kerak",
                                  "Amir Temur", "Hello world prezentatsiyasi", "привет мир"])
def test_topics_are_not_greetings(text):
    assert not tb.is_greeting(text)


def test_after_new_slide_even_a_greeting_is_the_topic(sb, monkeypatch):
    """v83 (owner's rule): after «🆕 Yangi slayd» the greeting filter is OFF — «salom» becomes the topic."""
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    _bot(monkeypatch)
    tb._chats.pop(5551, None)
    st = tb._state(5551)
    st.update(ui="new", ui_ts=time.time())
    started = []

    async def fake_gen(cid, user, topic, n):
        started.append((topic, n))
    monkeypatch.setattr(tb, "_run_generate", fake_gen)
    monkeypatch.setattr(tb, "_spawn", lambda c: asyncio.get_event_loop().create_task(c))

    async def run():
        await tb.handle_update(_msg("Assalomu alaykum"))
        await asyncio.sleep(0.01)
    asyncio.run(run())
    assert started == [("Assalomu alaykum", tb.DEFAULT_SLIDES)]
    # without «🆕 Yangi slayd» the same text is just a greeting (no deck)
    started.clear()
    tb._chats.pop(5551, None)
    asyncio.run(run())
    assert started == []


@pytest.mark.parametrize("text", ["slm", "asalm", "privt", "helo", "slaom", "hormang", "kak dela", "how r u", "are you there"])
def test_misspelled_greetings_are_recognised(text):
    assert tb.is_greeting(text)


def test_repeated_greetings_get_the_same_standard_answer(sb, monkeypatch):
    """v83.1 (owner's choice): like a bot — the same greeting always gets the same main welcome (balance + menu)."""
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    http = _bot(monkeypatch)
    tb._chats.pop(5551, None)
    asked = []
    monkeypatch.setattr(tb, "_run_new", lambda *a: asked.append(a))
    sent = []
    for t in ("salom", "salom", "slm", "salom"):
        asyncio.run(tb.handle_update(_msg(t)))
        p = [p for m, p in http.calls if m == "sendMessage" and "inline_keyboard" in (p.get("reply_markup") or {})][-1]
        sent.append((p["text"], json.dumps(p["reply_markup"], sort_keys=True)))
    assert len(set(sent)) == 1                                                  # identical every time
    assert "Mavzuni yozing" in sent[0][0] or "Write a topic" in sent[0][0] or "Напишите тему" in sent[0][0]
    assert asked == []                                                         # no AI, nothing charged
    # thanks: one fixed answer too
    texts = []
    for _ in range(2):
        asyncio.run(tb.handle_update(_msg("rahmat")))
        texts.append([p for m, p in http.calls if m == "sendMessage"][-1]["text"])
    assert texts[0] == texts[1]


def test_what_can_you_do_is_answered_without_ai(sb, monkeypatch):
    http = _bot(monkeypatch)
    tb._chats.pop(5551, None)
    asyncio.run(tb.handle_update(_msg("sen nima qila olasan?")))
    t = [p for m, p in http.calls if m == "sendMessage"][-1]["text"]
    assert "PPTX" in t and ("taqdimot" in t or "презентац" in t or "presentation" in t)



def test_about_button_sends_the_guide_with_3_day_rule(sb, monkeypatch):
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    http = _bot(monkeypatch)
    tb._chats.pop(5551, None)
    rows = tb.kb_home()["inline_keyboard"]
    assert rows[3][0]["callback_data"] == "inv" and rows[3][1]["callback_data"] == "about"
    asyncio.run(tb.handle_update(_cb("about")))
    t = [p for m, p in http.calls if m == "sendMessage"][-1]["text"]
    assert "3" in t and "PPTX" in t and "PDF" in t and ("Yangi slayd" in t or "Новые слайды" in t or "New slides" in t)


@pytest.mark.parametrize("text", ["nimalar qila olasan", "imkoniyatlar", "qanday ishlaydi", "yordam", "help",
                                  "что ты умеешь", "возможности", "помощь", "what can you do", "features"])
def test_capability_questions_get_the_feature_list(sb, monkeypatch, text):
    http = _bot(monkeypatch)
    tb._chats.pop(5551, None)
    asyncio.run(tb.handle_update(_msg(text)))
    t = [p for m, p in http.calls if m == "sendMessage"][-1]["text"]
    assert "PPTX" in t and "PDF" in t



def test_home_menu_has_the_referral_button(sb, monkeypatch):
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    http = _bot(monkeypatch)
    tb._chats.pop(5551, None)
    shown = []

    async def fake_invite(cid, user):
        shown.append(cid)
    monkeypatch.setattr(tb, "_show_invite", fake_invite)
    datas = [b.get("callback_data") for r in tb.kb_home()["inline_keyboard"] for b in r]
    assert "inv" in datas
    asyncio.run(tb.handle_update(_cb("inv")))
    assert shown == [5551]



def test_first_message_after_a_pause_answers_at_once_and_adds_the_balance_in_place(sb, monkeypatch):
    """v83: the welcome is not held back by a slow account read; the balance line is edited into the same message."""
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    http = _bot(monkeypatch)
    monkeypatch.setattr(tb, "WELCOME_WAIT_SEC", 0.01)

    async def slow_info(user):
        await asyncio.sleep(0.1)
        return {"free": 10, "paid": 0, "fast": 10, "deep": 5, "daily": 10, "wait": "", "linked": False, "email": "",
                "suspended": False, "plan": "free", "until": "", "unlimited": False, "ad_free": False, "deep_ok": False}
    monkeypatch.setattr(tb, "_balance_info", slow_info)
    monkeypatch.setattr(tb, "_spawn", lambda c: asyncio.get_event_loop().create_task(c))
    tb._chats.pop(5551, None)

    async def run():
        await tb.handle_update(_msg("salom"))
        first = [(m, p) for m, p in http.calls if m == "sendMessage"]
        await asyncio.sleep(0.3)
        return first
    first = asyncio.run(run())
    assert len(first) == 1 and "Akkauntingiz tayyor" not in first[0][1]["text"]       # sent at once
    edits = [p for m, p in http.calls if m == "editMessageText"]
    assert edits and ("Akkauntingiz tayyor" in edits[-1]["text"] or "account" in edits[-1]["text"].lower()
                      or "Аккаунт" in edits[-1]["text"])


def test_topic_right_after_start_makes_a_deck_without_pressing_new(sb, monkeypatch):
    """v83: the welcome says «Mavzuni yozing» — a topic typed right after /start must start a deck (it was refused)."""
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    http = _bot(monkeypatch)
    tb._chats.pop(5551, None)
    started = []

    async def fake_new(cid, user, text):
        started.append(text)
    monkeypatch.setattr(tb, "_run_new", fake_new)
    monkeypatch.setattr(tb, "_spawn", lambda c: asyncio.get_event_loop().create_task(c))

    async def run(t):
        await tb.handle_update(_msg(t))
        await asyncio.sleep(0.01)
    asyncio.run(run("/start"))
    asyncio.run(run("Kosmos haqida taqdimot"))
    assert started == ["Kosmos haqida taqdimot"]
    assert not any("avval" in str(p.get("text")) for m, p in http.calls if m == "sendMessage")
    # with a deck already open the bot still asks (new deck or edit the last one) — nothing is mixed
    tb._state(5551)["deck"] = {"title": "Eski", "slides": [{}]}
    tb._state(5551)["ui"] = None
    asyncio.run(run("Yana bir mavzu"))
    assert started == ["Kosmos haqida taqdimot"]


def test_funnel_counts_bot_steps(sb, monkeypatch):
    from backend.services import funnel
    funnel._pending.clear()
    monkeypatch.setattr(funnel, "FLUSH_SEC", 10 ** 9)
    http = _bot(monkeypatch)
    tb._chats.pop(5551, None)
    asyncio.run(tb.handle_update(_msg("/start")))
    asyncio.run(tb.handle_update(_cb("new")))
    st = funnel.stats(7)["total"]
    assert st["start"] >= 1 and st["new_btn"] >= 1
    assert funnel.flush() >= 1 and not funnel._pending
    assert sum(r["n"] for r in sb.tables["funnel_daily"] if r["event"] == "start") >= 1
