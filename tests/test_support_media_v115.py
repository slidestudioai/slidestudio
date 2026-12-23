"""v115: a voice / photo / video sent to the bot keeps its Telegram file id, so the admin panel can play / show it."""
import base64

import pytest

from backend import support, admin_core
import backend.telegram_bot as tg


def test_bot_reads_the_file_id():
    assert tg._support_media({"voice": {"file_id": "AwACAgIAAxkBAAIB"}, "caption": "salom"}) == ("voice", "salom", "", "AwACAgIAAxkBAAIB")
    big = {"photo": [{"file_id": "small_file_id_1"}, {"file_id": "BIG_file_id_22"}]}
    assert tg._support_media(big)[3] == "BIG_file_id_22"


def test_mark_is_hidden_from_users_and_shown_to_admin():
    body = support.media_body("voice", "salom", "", "AwACAgIAAxkBAAIB")
    row = {"id": 1, "body": body, "from_admin": False, "source": "tg"}
    user = support._public(row)
    assert user["body"] == "🎤 Ovozli xabar\nsalom" and "media" not in user and "⟦" not in user["body"]
    adm = support._public(row, True)
    assert adm["body"] == "🎤 Ovozli xabar\nsalom" and adm["media"] == {"kind": "voice", "file_id": "AwACAgIAAxkBAAIB"}


def test_mark_survives_a_long_caption():
    body = support.media_body("photo", "x" * 5000, "", "AgACAgIAAxkBAAIB")
    assert support._clean(body).endswith("⟦tg:photo:AgACAgIAAxkBAAIB⟧")


def test_bad_file_id_is_not_stored():
    assert "⟦" not in support.media_body("voice", "", "", "bad id ⟧ x")


def test_admin_downloads_the_file(monkeypatch):
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123:abc")
    import httpx

    class R:
        def __init__(self, j=None, c=b"", st=200):
            self._j, self.content, self.status_code = j, c, st

        def json(self):
            return self._j

    class C:
        def __init__(self, *a, **k): pass
        def __enter__(self): return self
        def __exit__(self, *a): return False

        def get(self, url, params=None):
            if "getFile" in url:
                return R({"ok": True, "result": {"file_path": "voice/file_7.oga", "file_size": 4}})
            return R(c=b"OGGS")
    monkeypatch.setattr(httpx, "Client", C)
    r = admin_core.support_tg_file("AwACAgIAAxkBAAIB")
    assert r["mime"] == "audio/ogg" and base64.b64decode(r["data"]) == b"OGGS"
    with pytest.raises(admin_core.AdminError):
        admin_core.support_tg_file("../../etc")
