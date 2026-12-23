"""v121: the 24-hour free pages renewal is written to the ledger once (the balance never goes up without a reason)."""
from datetime import datetime, timedelta, timezone

import main
from backend import telegram_bot as tb


def _ago(h):
    return (datetime.now(timezone.utc) - timedelta(hours=h)).isoformat()


def _resets(sb):
    return [r for r in sb.tables.get("usage_ledger", []) if r.get("kind") == "daily_reset"]


def test_renewal_is_logged_once(sb):
    daily = main.free_daily_units()
    sb.tables["user_usage"] = [{"user_id": "u9", "email": "a@x.com", "free_credits": 12, "paid_credits": 0,
                                "last_reset_time": _ago(25)}]
    u = main._get_or_create_user_usage_raw("u9", "a@x.com")
    assert u["free_credits"] == daily
    rows = _resets(sb)
    assert len(rows) == 1 and rows[0]["amount"] == daily - 12
    main._get_or_create_user_usage_raw("u9", "a@x.com")          # read again: nothing new
    assert len(_resets(sb)) == 1


def test_paid_used_up_free_comes_back_and_is_logged(sb):
    """The case from the user: paid pages ran out during a deck (a little debt), the free pages came back AT ONCE
    (v76 rule) — the balance went up 5.6 -> 9.8 with no ledger row. Now the row says it."""
    daily = main.free_daily_units()
    # paid ran out with a 4-unit debt; the charge moved the window back 24 h (free_suspended -> not suspended)
    sb.tables["user_usage"] = [{"user_id": "u7", "email": "a@x.com", "free_credits": 0, "paid_credits": -4,
                                "last_reset_time": _ago(24.01)}]
    u = main._get_or_create_user_usage_raw("u7", "a@x.com")
    assert u["free_credits"] == daily - 4 and u["paid_credits"] == 0      # the debt is paid from the free pages
    rows = _resets(sb)
    assert len(rows) == 1 and rows[0]["amount"] == daily and rows[0]["free_after"] == daily - 4


def test_no_row_inside_the_24_hours(sb):
    sb.tables["user_usage"] = [{"user_id": "u8", "email": "a@x.com", "free_credits": 12, "paid_credits": 0,
                                "last_reset_time": _ago(3)}]
    main._get_or_create_user_usage_raw("u8", "a@x.com")
    assert _resets(sb) == []


def test_bot_balance_shows_free_and_paid(monkeypatch):
    async def info(user):
        return {"free": 4.6, "paid": 5.2, "daily": 10, "wait": "3 soat 5 daqiqa", "unlimited": False}
    monkeypatch.setattr(tb, "_balance_info", info)
    import asyncio
    t = asyncio.run(tb._credits_text({"id": 1}))
    assert "Bepul" in t and "Pullik" in t and "har 24 soatda 10 tagacha" in t and "3 soat 5 daqiqa" in t


def test_bot_balance_with_paid_pages_says_free_waits(monkeypatch):
    async def info(user):
        return {"free": 0, "paid": 5.6, "daily": 10, "wait": "", "unlimited": False, "suspended": True}
    monkeypatch.setattr(tb, "_balance_info", info)
    import asyncio
    t = asyncio.run(tb._credits_text({"id": 1}))
    assert "pullik varaqlar tugashi bilan <b>10</b> ta ochiladi" in t and "5.6" in t


def test_sql_charge_renewal_is_logged_before_the_charge(sb):
    """v122: public.charge_units (copied in the fake) renews AND charges in one call — both rows are written."""
    daily = main.free_daily_units()
    sb.tables["user_usage"] = [{"user_id": "u6", "email": "a@x.com", "free_credits": 3, "paid_credits": 0,
                                "last_reset_time": _ago(30)}]
    r = sb._charge_units("u6", 40, "chat", daily, 0)
    led = sb.tables["usage_ledger"]
    assert [x["kind"] for x in led] == ["daily_reset", "chat"]
    assert led[0]["amount"] == daily - 3 and led[1]["amount"] == -40 and r["free_credits"] == daily - 40


def test_sql_migration_file_matches_the_schema():
    import os
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    schema = open(os.path.join(root, "SUPABASE_SCHEMA.sql")).read()
    mig = open(os.path.join(root, "supabase_migrations", "v122_charge_units_daily_reset.sql")).read()
    body = mig[mig.index("create or replace function public.charge_units("):]
    assert body in schema and "'daily_reset'" in body
