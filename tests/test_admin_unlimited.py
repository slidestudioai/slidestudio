"""v101: an admin is always unlimited (ADMIN_EMAILS / ADMIN_TG_IDS), even without the «unlimited» flag."""
from backend import monitoring as mon


def test_admin_email_is_unlimited(monkeypatch):
    monkeypatch.setenv("ADMIN_EMAILS", "Boss@Example.com, other@x.uz")
    assert mon.is_unlimited({"email": "boss@example.com", "unlimited": False}) is True
    assert mon.is_unlimited({"email": "user@example.com"}) is False
    assert mon.is_unlimited({}) is False


def test_admin_telegram_account_is_unlimited(monkeypatch):
    monkeypatch.delenv("ADMIN_EMAILS", raising=False)
    monkeypatch.setenv("ADMIN_TG_IDS", "12345")
    assert mon.is_unlimited({"email": "tg12345@t.me"}) is True
    assert mon.is_unlimited({"email": "tg99999@t.me"}) is False


def test_flag_still_works(monkeypatch):
    monkeypatch.delenv("ADMIN_EMAILS", raising=False)
    assert mon.is_unlimited({"email": "a@b.c", "unlimited": True}) is True
