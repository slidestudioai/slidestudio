"""v83: the editor's last deck in the cloud — one per account, 3 days, newest wins."""
from datetime import datetime, timedelta, timezone

import pytest

from backend.services import drafts

DECK = {"v": 2, "title": "Kosmos", "activeIndex": 0, "slides": [{"json": "{\"objects\":[]}", "thumb": ""}]}


@pytest.fixture(autouse=True)
def _no_gap(monkeypatch):
    monkeypatch.setattr(drafts, "SAVE_GAP_SEC", 0.0)
    drafts._last_save.clear()


@pytest.fixture()
def user(sb):
    sb.add_user("t1", "u-1", "one@x.uz")
    sb.add_user("t2", "u-2", "two@x.uz")
    return sb


def _save(client, tok, deck=DECK, saved_at=1000):
    return client.post("/api/draft/save", json={"deck": deck, "saved_at": saved_at}, headers={"Authorization": "Bearer " + tok})


def test_save_and_load_on_another_device(user, client):
    r = _save(client, "t1")
    assert r.status_code == 200 and r.json()["ok"] is True
    got = client.post("/api/draft/load", json={}, headers={"Authorization": "Bearer t1"}).json()
    assert got["deck"]["title"] == "Kosmos" and got["saved_at"] == 1000 and got["ttl_days"] == 3
    # another account never sees it
    assert client.post("/api/draft/load", json={"token": "t2"}).json()["deck"] is None


def test_login_required(user, client):
    assert _save(client, "bad").status_code == 401
    assert client.post("/api/draft/save", json={"deck": DECK}).status_code == 401
    assert client.post("/api/draft/load", json={}).json() == {"deck": None}


def test_older_save_does_not_overwrite_a_newer_one(user, client):
    _save(client, "t1", dict(DECK, title="Yangi"), saved_at=5000)
    r = _save(client, "t1", dict(DECK, title="Eski"), saved_at=3000).json()          # an old tab / phone saves later
    assert r.get("kept_newer") is True
    assert client.post("/api/draft/load", json={"token": "t1"}).json()["deck"]["title"] == "Yangi"
    _save(client, "t1", dict(DECK, title="Eng yangi"), saved_at=9000)
    assert client.post("/api/draft/load", json={"token": "t1"}).json()["deck"]["title"] == "Eng yangi"


def test_future_clock_is_clamped(user, client):
    far = int((datetime.now(timezone.utc) + timedelta(days=30)).timestamp() * 1000)
    assert _save(client, "t1", saved_at=far).json()["saved_at"] <= int(datetime.now(timezone.utc).timestamp() * 1000)


def test_older_than_3_days_is_not_returned_and_is_deleted(user, client):
    _save(client, "t1")
    old = (datetime.now(timezone.utc) - timedelta(days=3, minutes=1)).isoformat()
    user.tables["cloud_drafts"][0]["updated_at"] = old
    got = client.post("/api/draft/load", json={"token": "t1"}).json()
    assert got["deck"] is None and got.get("expired") is True
    assert user.tables["cloud_drafts"] == []


def test_purge_removes_only_expired(user, client):
    _save(client, "t1")
    _save(client, "t2")
    user.tables["cloud_drafts"][0]["updated_at"] = (datetime.now(timezone.utc) - timedelta(days=4)).isoformat()
    assert drafts.purge_expired(force=True) == 1
    assert [r["user_id"] for r in user.tables["cloud_drafts"]] == ["u-2"]


def test_too_big_or_empty_deck(user, client, monkeypatch):
    monkeypatch.setattr(drafts, "MAX_DRAFT_BYTES", 100)
    assert _save(client, "t1", dict(DECK, title="x" * 500)).status_code == 413
    assert _save(client, "t1", {"slides": []}).status_code == 400


def test_delete(user, client):
    _save(client, "t1")
    assert client.post("/api/draft/delete", json={"token": "t1"}).status_code == 200
    assert client.post("/api/draft/load", json={"token": "t1"}).json()["deck"] is None


def test_missing_table_gives_clear_error(user, client):
    user.fail_tables.add("cloud_drafts")
    r = _save(client, "t1")
    assert r.status_code == 502


# ---------------------------------------------------------------- bot «📂 Slaydlarim» sees the editor deck
def test_bot_my_slides_shows_the_editor_deck_of_the_same_account(user, client, monkeypatch):
    import asyncio
    from backend import telegram_bot as tb
    _save(client, "t1", dict(DECK, title="Mini App taqdimoti"), saved_at=int(datetime.now(timezone.utc).timestamp() * 1000))
    sent = []

    async def fake_send(cid, text, kb=None):
        sent.append((text, kb))

    async def fake_uid(u):
        return ("u-1", "one@x.uz")                       # the bot account = the same account the Mini App used
    monkeypatch.setattr(tb, "_send", fake_send)
    monkeypatch.setattr(tb, "_ensure_uid", fake_uid)
    monkeypatch.setattr(tb, "SITE_URL", "https://slidestudio.example")
    asyncio.run(tb._show_my(5551, {"id": 5551}))
    text, kb = sent[-1]
    assert "Mini App taqdimoti" in text and "3" in text
    first = kb["inline_keyboard"][0][0]
    assert "Mini App taqdimoti" in first["text"] and "web_app" in first          # opens the Mini App with that deck
    # clearing in the bot clears the editor copy too (one deck for both)
    tb._chats.pop(5551, None)
    asyncio.run(tb._do_clear(5551, {"id": 5551}))
    assert client.post("/api/draft/load", json={"token": "t1"}).json()["deck"] is None



def test_save_flood_is_refused(user, client, monkeypatch):
    monkeypatch.setattr(drafts, "SAVE_GAP_SEC", 5.0)
    assert _save(client, "t1").status_code == 200
    assert _save(client, "t1", saved_at=2000).status_code == 429                 # too often
    assert _save(client, "t2").status_code == 200                                 # other accounts are not affected


def test_too_big_body_is_refused_before_reading(user, client, monkeypatch):
    monkeypatch.setattr(drafts, "MAX_DRAFT_BYTES", 1000)
    r = client.post("/api/draft/save", content=b"x" * 200000,
                    headers={"Authorization": "Bearer t1", "Content-Type": "application/json"})
    assert r.status_code == 413
