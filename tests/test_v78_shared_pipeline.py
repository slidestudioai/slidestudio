"""v78: mustaqil Telegram akkaunti, Dodo to'lovi (telegram_id), bot va sayt uchun UMUMIY dizayn + krossvord yadrosi."""
import asyncio
import io
import json
import os
import shutil
import subprocess

import pytest

import main
from backend import telegram_bot as tb
from backend.services import crossword as cw
from tests_helpers_webhook import SECRET, _now_iso, _post

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

CW_WORDS = [{"answer": "GERAKL", "clue": "Yarim xudo"}, {"answer": "ANUBIS", "clue": "Misr xudosi"},
            {"answer": "ZEUS", "clue": "Bosh xudo"}, {"answer": "ODIN", "clue": "Skandinav"},
            {"answer": "ATHENA", "clue": "Donolik"}, {"answer": "OSIRIS", "clue": "Narigi dunyo"},
            {"answer": "THOR", "clue": "Momaqaldiroq"}]
CW_UZ = [{"answer": "O'zbekiston", "clue": "1. Vatan"}, {"answer": "Toshkent", "clue": "Poytaxt"},
         {"answer": "Samarqand", "clue": "Qadimiy shahar"}, {"answer": "G'ijduvon", "clue": "Tuman"},
         {"answer": "Buxoro", "clue": "Shahar"}, {"answer": "Xiva", "clue": "Ichan qal'a"}]


# ------------------------------------------------------------------ 1) krossvord: sayt bilan 100% bir xil
def test_crossword_tokens_and_cleaning_like_site():
    assert cw.tokens("O'zbekiston") == ["O‘", "Z", "B", "E", "K", "I", "S", "T", "O", "N"]
    assert cw.tokens("g`ijduvon")[0] == "G‘"
    ws = cw.clean_words([{"answer": "Zevs", "clue": "3. Bosh xudo"}, "zevs", "A", {"word": "Afina"}])
    assert [w["answer"] for w in ws] == ["Zevs", "Afina"] and ws[0]["clue"] == "Bosh xudo"


def test_crossword_is_deterministic_and_numbered():
    a = cw.layout(CW_WORDS)
    b = cw.layout(list(reversed(CW_WORDS)))                       # tartib boshqacha — natija BIR XIL (saytdagi v73 qoidasi)
    assert a == b and not a["unplaced"] and len(a["words"]) == 7
    nums = [w["num"] for w in a["words"]]
    assert nums == sorted(nums) and nums[0] == 1
    starts = {(w["row"], w["col"]): w["num"] for w in a["words"]}
    for c in a["cells"]:
        assert c["n"] == starts.get((c["r"], c["c"]), 0)
    # har bir so'z kataklari to'rda to'g'ri harflar bilan turadi
    grid = {(c["r"], c["c"]): c["ch"] for c in a["cells"]}
    for w in a["words"]:
        t = cw.tokens(w["answer"])
        for k, ch in enumerate(t):
            pos = (w["row"], w["col"] + k) if w["dir"] == "across" else (w["row"] + k, w["col"])
            assert grid[pos] == ch


@pytest.mark.skipif(not shutil.which("node"), reason="node yo'q")
def test_crossword_matches_site_javascript_exactly(tmp_path):
    """js/56_crossword.js (tokens..layout) Node'da ishga tushiriladi va Python natijasi bilan solishtiriladi."""
    js = os.path.join(ROOT, "js", "56_crossword.js")
    lines = open(js, encoding="utf-8").read().split("\n")
    start = next(i for i, l in enumerate(lines) if "var MAX_WORDS" in l)
    end = next(i for i, l in enumerate(lines) if "3) ranglar" in l)
    script = tmp_path / "cw.js"
    script.write_text("const body = " + json.dumps("\n".join(lines[start:end])) + ";\n"
                      "const layout = new Function(body + '\\nreturn layout;')();\n"
                      "const cases = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));\n"
                      "console.log(JSON.stringify(cases.map(c => layout(c))));\n", encoding="utf-8")
    cases = [CW_WORDS, CW_UZ, ["КОСМОС", "ЗВЕЗДА", "ПЛАНЕТА", "ЛУНА", "СОЛНЦЕ", "МАРС", "КОМЕТА", "ОРБИТА"],
             ["PYTHON", "JAVA", "RUST", "KOTLIN", "SWIFT", "GO", "HASKELL", "SCALA", "ELIXIR", "PERL", "RUBY", "LUA"]]
    data = tmp_path / "cases.json"
    data.write_text(json.dumps(cases), encoding="utf-8")
    out = subprocess.run(["node", str(script), str(data)], capture_output=True, text=True, timeout=60, check=True)
    assert json.loads(out.stdout) == [cw.layout(c) for c in cases]


# ------------------------------------------------------------------ 2) dizayn: saytdagi mavzular, kontrast






# ------------------------------------------------------------------ 3) yangi maketlar + eksport








# ------------------------------------------------------------------ 4) akkaunt / UX
def test_no_google_gate_left_in_bot():
    src = open(os.path.join(ROOT, "backend", "telegram_bot.py"), encoding="utf-8").read()
    assert "_google_ok" not in src and "LINK_FIRST" not in src      # Google ulash MAJBURIY emas (ixtiyoriy tugma qoldi)


def test_provision_marks_telegram_account(sb):
    sb.tables.setdefault("user_usage", []).append({"user_id": "tg-uid-1", "email": "tg42@t.me", "free_credits": 200})
    tb._mark_tg_account_sync("tg-uid-1", 42)
    row = sb.tables["user_usage"][-1]
    assert row["telegram_id"] == 42 and row["auth_provider"] == "telegram"


def test_balance_screen_has_buy_for_telegram_account(monkeypatch):
    async def info(user):
        return {"free": 10, "paid": 0, "unlimited": False, "email": tb._tg_email(user["id"])}
    sent = []

    async def fake_send(cid, text, kb=None):
        sent.append((text, kb))
    monkeypatch.setattr(tb, "_balance_info", info)
    monkeypatch.setattr(tb, "_send", fake_send)
    asyncio.run(tb._show_balance(1, {"id": 1}))
    text, kb = sent[-1]
    assert "10" in text and "Google" not in text
    assert [b["callback_data"] for row in kb["inline_keyboard"] for b in row] == ["buy", "linkinfo", "home"]   # v113: «Orqaga»


def test_link_and_unlink_toggle_is_back_in_the_bot(monkeypatch):
    """Bitta tugma: ulanmagan — «🔗 Google ulash», ulangan — «🔓 Google'ni uzish» (avvalgi ishlagan tizim)."""
    sent = []

    async def fake_edit(cid, mid, text, kb=None):
        sent.append((text, kb))
    monkeypatch.setattr(tb, "_screen", fake_edit)

    async def info_no(user):
        return {"free": 1, "paid": 0, "linked": False, "email": "tg1@t.me"}

    async def info_yes(user):
        return {"free": 1, "paid": 0, "linked": True, "email": "ali@gmail.com"}
    monkeypatch.setattr(tb, "_edit", fake_edit)
    monkeypatch.setattr(tb, "_balance_info", info_no)
    asyncio.run(tb._show_settings(1, {"id": 1}))
    assert sent[-1][1]["inline_keyboard"][0][0]["callback_data"] == "linkinfo:set"
    monkeypatch.setattr(tb, "_balance_info", info_yes)
    asyncio.run(tb._show_settings(1, {"id": 1}))
    assert sent[-1][1]["inline_keyboard"][0][0]["callback_data"] == "unl" and "a***@gmail.com" in sent[-1][0]
    for name in ("_link_help", "_do_link", "_unlink_sync", "_link_apply"):
        assert hasattr(tb, name), name




# ------------------------------------------------------------------ 5) Dodo: telegram_id metadata va webhook
def test_checkout_metadata_has_telegram_id_and_no_internal_email(monkeypatch):
    seen = {}

    async def fake_req(method, path, api_key, base, body=None):
        seen["body"] = body
        return {"status": 200, "json": {"checkout_url": "https://pay.example/x", "session_id": "s1"}}
    monkeypatch.setenv("DODO_PAYMENTS_API_KEY", "k")
    monkeypatch.setenv("DODO_PRODUCT_ID", "p")
    monkeypatch.setattr(main, "_dodo_request", fake_req)
    res = asyncio.run(main._checkout_for_bot("uid-7", "tg7@t.me", "https://s.example", "pack", telegram_id=7))
    assert res["url"] == "https://pay.example/x"
    meta = seen["body"]["metadata"]
    assert meta["user_id"] == "uid-7" and meta["telegram_id"] == "7" and meta["source"] == "telegram"
    assert "customer" not in seen["body"]                          # Dodo to'lov oynasi emailni o'zi so'raydi
    asyncio.run(main._checkout_for_bot("uid-7", "real@mail.uz", "", "pack", telegram_id=7))
    assert seen["body"]["customer"]["email"] == "real@mail.uz"


@pytest.fixture()
def dodo(monkeypatch):
    monkeypatch.setenv("DODO_WEBHOOK_SECRET", SECRET)


def _tg_payment(client, payment_id, meta, email="buyer@mail.uz"):
    gross = main.topup_gross_cents(main.pack_pages())
    data = {"payload_type": "Payment", "payment_id": payment_id, "status": "succeeded", "total_amount": gross, "tax": 0,
            "currency": "USD", "metadata": meta, "customer": {"email": email, "customer_id": "cus_1"}}
    return _post(client, {"business_id": "bus_1", "type": "payment.succeeded", "timestamp": _now_iso(), "data": data})


def test_webhook_credits_telegram_account_by_telegram_id(sb, client, dodo):
    sb.tables.setdefault("user_usage", []).append({"user_id": "tg-acc-9", "email": "tg9@t.me", "telegram_id": 9,
                                                   "auth_provider": "telegram", "free_credits": 0, "paid_credits": 0,
                                                   "last_reset_time": _now_iso()})
    r = _tg_payment(client, "pay_tg_9", {"product": "pack", "telegram_id": "9"})
    assert r.status_code == 200 and r.json()["user_id"] == "tg-acc-9"
    row = sb.usage("tg-acc-9")
    assert row["paid_credits"] > 0
    assert row["contact_email"] == "buyer@mail.uz"                 # chek emaili keyingi to'lov uchun saqlandi
    assert row["email"] == "tg9@t.me"                              # login identifikatori o'zgarmaydi


def test_webhook_user_id_wins_over_telegram_id(sb, client, dodo):
    meta = dict(main.__dict__["_topup_quote"]("pack", main.pack_pages(), main.pack_pages()))
    signed = {"user_id": "tg-acc-10", "product": "pack", "package": meta["package"], "net_cents": str(meta["net_cents"]),
              "credits": str(meta["credits"]), "gross_cents": str(meta["gross_cents"]), "telegram_id": "999",
              "sig": main._topup_sig("tg-acc-10", meta["package"], meta["net_cents"], meta["credits"], meta["gross_cents"])}
    r = _tg_payment(client, "pay_tg_10", signed)
    assert r.status_code == 200 and r.json()["user_id"] == "tg-acc-10"
