"""v110: from the WEBSITE the export window's «✈️ Telegram'ga yuborish» sends the file to the account's Telegram chat
(a Google account linked to the bot, or a Telegram account). No Telegram -> 409 (the site offers «Telegramni ulash»)."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend import telegram_bot as tb

PPTX = b"PK\x03\x04" + b"x" * 100


def _client(monkeypatch, user, tid):
    sent = []

    async def fake_token_user(tok):
        return user if tok == "good" else None

    async def fake_doc(chat, name, fobj, mime, caption):
        sent.append((chat, name))
        return True

    async def fake_lang(tid):
        return "uz"

    monkeypatch.setattr(tb, "ENABLED", True)
    monkeypatch.setattr(tb, "_token_user", fake_token_user)
    monkeypatch.setattr(tb, "_tid_for_uid_sync", lambda uid, email: tid)
    monkeypatch.setattr(tb, "tg_send_document", fake_doc)
    monkeypatch.setattr(tb, "_saved_lang", fake_lang)
    tb._send_hits.clear()
    app = FastAPI(); app.include_router(tb.router)
    return TestClient(app), sent


def test_linked_google_account_gets_the_file_in_telegram(monkeypatch):
    c, sent = _client(monkeypatch, ("uid-1", "a@gmail.com"), 777)
    r = c.post("/api/telegram/send-file?name=Kosmos.pptx", content=PPTX, headers={"Authorization": "Bearer good"})
    assert r.status_code == 200 and sent == [(777, "Kosmos.pptx")]


def test_no_telegram_is_409_and_bad_token_401(monkeypatch):
    c, sent = _client(monkeypatch, ("uid-2", "b@gmail.com"), None)
    assert c.post("/api/telegram/send-file?name=a.pptx", content=PPTX, headers={"Authorization": "Bearer good"}).status_code == 409
    assert c.post("/api/telegram/send-file?name=a.pptx", content=PPTX, headers={"Authorization": "Bearer bad"}).status_code == 401
    assert not sent


def test_telegram_account_email_gives_its_chat(monkeypatch):
    assert tb._tid_for_uid_sync("u", "tg123456@t.me") == 123456
