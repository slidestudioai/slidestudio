"""v102 «bot lite»: the bot no longer builds decks itself — a typed topic, «🆕 Yangi slayd» and files go to the
Mini App (the site editor: its design and pictures the AI picked by looking at them)."""
import asyncio
from urllib.parse import unquote

from backend import telegram_bot as tb


def _setup(monkeypatch):
    sent = []

    async def fake_send(cid, text, kb=None, **kw):
        sent.append((text, kb))
        return {"message_id": 1}

    monkeypatch.setattr(tb, "_send", fake_send)
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    spawned = []
    monkeypatch.setattr(tb, "_spawn", lambda coro: (spawned.append(coro), coro.close()))
    return sent, spawned


def _web_apps(kb):
    return [b["web_app"]["url"] for row in (kb or {}).get("inline_keyboard", []) for b in row if "web_app" in b]


def test_topic_opens_mini_app_with_the_topic(monkeypatch):
    sent, spawned = _setup(monkeypatch)
    asyncio.run(tb._handle_text(9101, {"id": 9101, "first_name": "A"}, "Sun'iy intellekt haqida 8 ta slayd"))
    assert not spawned                                   # no deck is built in the bot
    text, kb = sent[-1]
    urls = _web_apps(kb)
    assert urls and "topic=" in urls[0]
    assert "Sun'iy intellekt haqida 8 ta slayd" in unquote(urls[0])
    assert "Slaydni yaratish" in str(kb)


def test_new_button_opens_editor_for_a_new_deck(monkeypatch):
    sent, _ = _setup(monkeypatch)
    asyncio.run(tb._menu_action(9102, {"id": 9102}, "new"))
    urls = _web_apps(sent[-1][1])
    assert urls and urls[0].endswith("new=1")
    home = _web_apps(tb.kb_home())
    assert any(u.endswith("new=1") for u in home)


def test_greeting_is_not_a_topic(monkeypatch):
    sent, spawned = _setup(monkeypatch)
    calls = []

    async def fake_reply(cid, user, st, talk):
        calls.append(talk["intent"])

    monkeypatch.setattr(tb, "_smalltalk_reply", fake_reply)
    asyncio.run(tb._handle_text(9103, {"id": 9103}, "salom"))
    assert calls and not spawned




def test_topic_reply_text():
    # v108: the topic is named, the arrow points to the button BELOW the message
    from backend import telegram_bot as tb
    t = tb.lite_topic_text("Ai haqida")
    assert "Mavzu: <b>«Ai haqida»</b>" in t and t.rstrip().endswith("👇") and "👆" not in t
