"""v53 stabillik tuzatishlari testlari: rate limit IP, proksi navbati, Telegram ulash, WebSocket, Dodo webhook."""
import asyncio
import base64
import hashlib
import hmac
import json
import threading
import time
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from starlette.websockets import WebSocketDisconnect

import main
from backend import telegram_bot as tg

pytestmark = pytest.mark.timeout(60)


def _now_iso():
    return datetime.now(timezone.utc).isoformat()


def _usage_row(uid, email, paid=0, free=200):
    return {"user_id": uid, "email": email, "free_credits": free, "paid_credits": paid,
            "slide_credits": free + paid, "last_reset_time": _now_iso(), "blocked": False}


@pytest.fixture(autouse=True)
def _fresh_locks():
    main._user_locks.clear()
    yield
    main._user_locks.clear()


# ---------------------------------------------------------------------------------------------
# 1) Rate limit: soxta X-Forwarded-For bilan chetlab o'tib bo'lmaydi
# ---------------------------------------------------------------------------------------------
class _Req:
    def __init__(self, headers, host="10.0.0.1"):
        self.headers = {k.lower(): v for k, v in headers.items()}
        self.client = type("C", (), {"host": host})()


def test_client_ip_uses_proxy_added_value():
    assert main._client_ip(_Req({"X-Forwarded-For": "6.6.6.6, 9.9.9.9"})) == "9.9.9.9"
    assert main._client_ip(_Req({"X-Forwarded-For": "9.9.9.9"})) == "9.9.9.9"
    assert main._client_ip(_Req({})) == "10.0.0.1"


def test_cf_header_ignored_by_default(monkeypatch):
    r = _Req({"CF-Connecting-IP": "6.6.6.6", "X-Forwarded-For": "9.9.9.9"})
    assert main._client_ip(r) == "9.9.9.9"
    monkeypatch.setattr(main, "TRUST_CF_CONNECTING_IP", True)
    assert main._client_ip(r) == "6.6.6.6"


def test_fake_xff_does_not_bypass_rate_limit(sb, client):
    # Render: real IP (9.9.9.9) is appended by the proxy, the client controls only the left part
    codes = [client.get("/api/user/usage", headers={"X-Forwarded-For": f"1.2.3.{i}, 9.9.9.9"}).status_code
             for i in range(70)]
    assert codes.count(429) >= 10


# ---------------------------------------------------------------------------------------------
# 2) Proksi: parallel yuklashlar soni cheklangan
# ---------------------------------------------------------------------------------------------
def _slow_fetch(counter, delay=0.3):
    def fn(url):
        with counter["lock"]:
            counter["now"] += 1
            counter["max"] = max(counter["max"], counter["now"])
        time.sleep(delay)
        with counter["lock"]:
            counter["now"] -= 1
        return {"data": b"\x00\x00\x00\x18ftypmp42" + b"0" * 100, "content_type": "video/mp4"}
    return fn


async def _parallel_get(urls):
    transport = httpx.ASGITransport(app=main.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
        return await asyncio.gather(*[c.get(u, headers={"X-Forwarded-For": f"5.5.5.{i}"}) for i, u in enumerate(urls)])


def test_proxy_video_concurrency_limited(monkeypatch):
    counter = {"now": 0, "max": 0, "lock": threading.Lock()}
    monkeypatch.setattr(main, "_fetch_video_sync", _slow_fetch(counter))
    monkeypatch.setattr(main, "_PROXY_VID_SEM", asyncio.Semaphore(1))
    rs = asyncio.run(_parallel_get([f"/api/proxy-video?url=https://e.com/{i}.mp4" for i in range(3)]))
    assert [r.status_code for r in rs] == [200, 200, 200]
    assert counter["max"] == 1


def test_proxy_queue_timeout_returns_503(monkeypatch):
    counter = {"now": 0, "max": 0, "lock": threading.Lock()}
    monkeypatch.setattr(main, "_fetch_video_sync", _slow_fetch(counter, delay=1.0))
    monkeypatch.setattr(main, "_PROXY_VID_SEM", asyncio.Semaphore(1))
    monkeypatch.setattr(main, "PROXY_QUEUE_TIMEOUT", 0.2)
    rs = asyncio.run(_parallel_get([f"/api/proxy-video?url=https://e.com/{i}.mp4" for i in range(2)]))
    assert sorted(r.status_code for r in rs) == [200, 503]


def test_proxy_image_cache_hit_skips_queue(monkeypatch):
    url = "https://example.com/cached.png"
    main._cache_put(url, {"data": b"\x89PNG\r\n\x1a\n" + b"0" * 50, "content_type": "image/png"})
    sem = asyncio.Semaphore(1)
    monkeypatch.setattr(main, "_PROXY_IMG_SEM", sem)
    monkeypatch.setattr(main, "PROXY_QUEUE_TIMEOUT", 0.2)

    async def run():
        await sem.acquire()           # navbat to'liq band
        try:
            return await _parallel_get([f"/api/proxy-image?url={url}"])
        finally:
            sem.release()
    r = asyncio.run(run())[0]
    assert r.status_code == 200 and r.json()["data_url"].startswith("data:image/png;base64,")


# ---------------------------------------------------------------------------------------------
# 3) Telegram ulash: kod bir martalik, pullik varaqlar bir marta va atomik ko'chadi
# ---------------------------------------------------------------------------------------------
def _link_setup(sb, src_paid=400, dst_paid=100):
    sb.tables["user_usage"] = [_usage_row("tg-acc", "tg111@t.me", paid=src_paid),
                               _usage_row("site-u", "a@x.com", paid=dst_paid)]
    exp = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
    sb.tables["tg_link_codes"] = [{"code": "ABCD2345", "user_id": "site-u", "email": "a@x.com", "expires_at": exp}]


def test_link_code_is_single_use(sb):
    _link_setup(sb)
    r1 = tg._link_consume_sync({"id": 111}, "abcd2345")
    r2 = tg._link_consume_sync({"id": 111}, "abcd2345")
    assert r1.get("ok") and r1["user_id"] == "site-u"
    assert r2 == {"error": "bad_code"}


def test_link_code_expired(sb):
    _link_setup(sb)
    sb.tables["tg_link_codes"][0]["expires_at"] = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    assert tg._link_consume_sync({"id": 111}, "ABCD2345") == {"error": "bad_code"}


@pytest.mark.parametrize("use_rpc", [True, False])
def test_link_moves_paid_credits_once(sb, use_rpc):
    _link_setup(sb)
    if not use_rpc:
        sb.missing_rpc.add("transfer_paid_credits")      # eski baza: zaxira yo'l + lock

    async def run():
        return await asyncio.gather(tg._link_apply(111, "site-u", "a@x.com"),
                                    tg._link_apply(111, "site-u", "a@x.com"))
    r1, r2 = asyncio.run(run())
    assert r1["ok"] and r2["ok"]
    assert sb.usage("site-u")["paid_credits"] == 500     # 100 + 400, ikki marta EMAS
    assert sb.usage("tg-acc")["paid_credits"] == 0
    assert sorted([r1["moved_pages"], r2["moved_pages"]]) == [0, 20]
    assert [r["tg_id"] for r in sb.tables["tg_links"]] == [111]


def test_link_fallback_rolls_back_when_source_save_fails(sb, monkeypatch):
    _link_setup(sb)
    sb.missing_rpc.add("transfer_paid_credits")
    real_save = tg._deps["save_usage"]

    def save(uid, u, tokens=0):
        if uid == "tg-acc":
            return False                                # manba yozilmadi
        return real_save(uid, u, tokens)
    monkeypatch.setitem(tg._deps, "save_usage", save)
    res = asyncio.run(tg._link_apply(111, "site-u", "a@x.com"))
    assert res == {"error": "db"}                         # v111: no link while the pages are still on the bot account
    assert sb.usage("site-u")["paid_credits"] == 100      # qaytarildi — varaq ikki akkauntda qolmadi
    assert sb.usage("tg-acc")["paid_credits"] == 400
    assert not sb.tables.get("tg_links")


# ---------------------------------------------------------------------------------------------
# 5) WebSocket: bitta xato butun ulanishni yopmaydi
# ---------------------------------------------------------------------------------------------
def test_ws_bad_json_keeps_connection(sb, client):
    with client.websocket_connect("/ws/chat") as ws:
        ws.send_text("not json")
        assert ws.receive_json()["code"] == "bad_request"
        ws.send_text("[1, 2]")
        assert ws.receive_json()["code"] == "bad_request"
        ws.send_text(json.dumps({"prompt": "salom"}))
        assert ws.receive_json()["code"] == "auth_required"        # ulanish hali ishlayapti


def test_ws_internal_error_keeps_connection(sb, client, monkeypatch):
    monkeypatch.setenv("SLIDE_STUDIO_DEV_MODE", "1")
    monkeypatch.setenv("SLIDE_STUDIO_DEV_TOKEN", "devtok")
    real = main.get_or_create_user_usage
    calls = {"n": 0}

    def flaky(uid, email):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("boom")
        return real(uid, email)
    monkeypatch.setattr(main, "get_or_create_user_usage", flaky)
    with client.websocket_connect("/ws/chat") as ws:
        ws.send_text(json.dumps({"prompt": "salom", "token": "devtok"}))
        assert "Ichki xatolik" in ws.receive_json()["message"]
        ws.send_text(json.dumps({"prompt": "salom", "token": "devtok"}))
        assert "AI xizmati" in ws.receive_json()["message"]          # 2-xabar odatdagidek ishladi


def test_ws_closes_after_many_errors(sb, client, monkeypatch):
    monkeypatch.setenv("SLIDE_STUDIO_DEV_MODE", "1")
    monkeypatch.setenv("SLIDE_STUDIO_DEV_TOKEN", "devtok")
    monkeypatch.setattr(main, "get_or_create_user_usage", lambda *a: (_ for _ in ()).throw(RuntimeError("x")))
    with client.websocket_connect("/ws/chat") as ws:
        for _ in range(5):
            ws.send_text(json.dumps({"prompt": "salom", "token": "devtok"}))
            assert ws.receive_json()["type"] == "error"
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()


# ---------------------------------------------------------------------------------------------
# 7) Dodo Payments webhook (Standard Webhooks imzosi)
# ---------------------------------------------------------------------------------------------
SECRET = "whsec_" + base64.b64encode(b"test-dodo-secret-32-bytes-long!!").decode()


def _std_sign(raw, msg_id="msg_1", ts=None, secret=SECRET):
    ts = int(time.time()) if ts is None else ts
    key = base64.b64decode(secret[len("whsec_"):])
    sig = base64.b64encode(hmac.new(key, f"{msg_id}.{ts}.".encode() + raw, hashlib.sha256).digest()).decode()
    return {"webhook-id": msg_id, "webhook-timestamp": str(ts), "webhook-signature": f"v1,{sig}",
            "Content-Type": "application/json"}


def _signed_meta(user_id, package="pack", net_cents=None, credits=None):
    net_cents = main.pack_pages() if net_cents is None else net_cents
    credits = net_cents if credits is None else credits
    gross = main.topup_gross_cents(net_cents)
    return {"user_id": user_id, "product": "pack", "package": package, "net_cents": str(net_cents),
            "credits": str(credits), "gross_cents": str(gross),
            "sig": main._topup_sig(user_id, package, net_cents, credits, gross)}, gross


def _post(client, body, path="/webhooks", headers=None):
    raw = json.dumps(body).encode()
    return client.post(path, content=raw, headers=headers or _std_sign(raw))


def _paid(client, payment_id="pay_1", user_id="u1", email="a@x.com", meta=None, total=None, path="/webhooks", **extra):
    if meta is None:
        meta, gross = _signed_meta(user_id) if user_id else ({}, main.topup_gross_cents(main.pack_pages()))
    else:
        gross = total
    data = {"payload_type": "Payment", "payment_id": payment_id, "status": "succeeded",
            "total_amount": gross if total is None else total, "tax": 0, "currency": "USD",
            "metadata": meta, "customer": {"email": email, "customer_id": "cus_1"}, **extra}
    return _post(client, {"business_id": "bus_1", "type": "payment.succeeded", "timestamp": _now_iso(), "data": data}, path)


def _refund(client, payment_id="pay_1", refund_id="ref_1", amount=0, partial=False):
    data = {"payload_type": "Refund", "refund_id": refund_id, "payment_id": payment_id, "amount": amount,
            "currency": "USD", "is_partial": partial, "status": "succeeded"}
    return _post(client, {"business_id": "bus_1", "type": "refund.succeeded", "timestamp": _now_iso(), "data": data})


@pytest.fixture()
def dodo(monkeypatch):
    monkeypatch.setenv("DODO_WEBHOOK_SECRET", SECRET)


def test_webhook_purchase_and_duplicate(sb, client, dodo):
    assert _paid(client).status_code == 200
    assert _paid(client).json().get("duplicate") is True
    assert sb.usage("u1")["paid_credits"] == main.pack_pages() * main.UNIT


@pytest.mark.parametrize("path", ["/webhooks", "/webhoks", "/api/payment/dodo-webhook"])
def test_webhook_paths(sb, client, dodo, path):
    assert _paid(client, payment_id="pay_p" + path.replace("/", "_"), path=path).status_code == 200


def test_webhook_unknown_user_is_not_lost(sb, client, dodo):
    r = _paid(client, payment_id="pay_2002", user_id="", email="nobody@x.com")
    assert r.status_code == 500                                   # Dodo qayta yuboradi
    audit = sb.tables.get("admin_audit", [])
    assert audit and audit[0]["action"] == "payment_unmatched" and audit[0]["target"] == "pay_2002"


def test_webhook_unknown_user_found_on_retry(sb, client, dodo):
    assert _paid(client, payment_id="pay_3003", user_id="", email="late@x.com").status_code == 500
    sb.tables["user_usage"] = [_usage_row("late-u", "late@x.com")]
    assert _paid(client, payment_id="pay_3003", user_id="", email="late@x.com").status_code == 200
    assert sb.usage("late-u")["paid_credits"] == main.pack_pages() * main.UNIT


def test_webhook_missing_payment_id_rejected(sb, client, dodo):
    assert _paid(client, payment_id="").status_code == 400


def test_webhook_other_events_ignored(sb, client, dodo):
    r = _post(client, {"type": "payment.failed", "data": {"payment_id": "pay_x", "metadata": {"user_id": "u1"}}})
    assert r.status_code == 200 and r.json()["ignored"] == "payment.failed"
    assert sb.usage("u1") is None or sb.usage("u1")["paid_credits"] == 0


def test_webhook_partial_and_full_refund(sb, client, dodo):
    pages = main.pack_pages()
    _paid(client, payment_id="pay_4004")
    assert _refund(client, "pay_4004", "ref_a", amount=50, partial=True).status_code == 200
    taken = 50 * (1000 - main.DODO_FEE_PERMILLE) // 1000                # 50 sent -> 47 kredit
    assert sb.usage("u1")["paid_credits"] == (pages - taken) * main.UNIT
    assert _refund(client, "pay_4004", "ref_a", amount=50, partial=True).json().get("duplicate") is True
    assert _refund(client, "pay_4004", "ref_b", amount=pages, partial=False).status_code == 200
    assert sb.usage("u1")["paid_credits"] == 0
    assert _refund(client, "pay_4004", "ref_c", amount=pages).json().get("duplicate") is True


def test_refund_unknown_payment_ignored(sb, client, dodo):
    r = _refund(client, "pay_nope", "ref_x", amount=100)
    assert r.status_code == 200 and r.json()["ignored"] == "unknown_payment"


# ---------------------------------------------------------------------------------------------
# 8) Kredit to'ldirish: Dodo komissiyasi (5.5% + $0.40) mijozga qo'shiladi, kredit netto bo'yicha
# ---------------------------------------------------------------------------------------------
@pytest.mark.parametrize("net_cents,gross", [(100, 149), (500, 572), (1000, 1101), (2000, 2159), (750, 836)])
def test_topup_gross_formula(net_cents, gross):
    import math
    assert (main.DODO_FEE_PERMILLE, main.DODO_FEE_FIXED_CENTS) == (55, 40)
    assert main.topup_gross_cents(net_cents) == gross
    assert math.ceil((net_cents + 40) / 0.945) == gross                 # frontend formulasi bilan bir xil
    assert main.topup_net_from_gross_cents(gross) == net_cents          # teskari hisob nettoni beradi
    # Dodo komissiyasi (5.5% + 40c) ayrilgandan keyin bizga kamida netto tushadi
    assert gross - math.ceil(gross * 0.055) - 40 >= net_cents


def test_topup_quote_presets_and_custom():
    q, err = main._topup_quote_from_payload({"package": "popular"})
    assert not err and q["credits"] == 550 and q["net_cents"] == 500 and q["gross_cents"] == 572
    q, err = main._topup_quote_from_payload({"package": "custom", "net_amount": 7.5, "credits": 999999})
    assert not err and q["credits"] == 750 and q["gross_cents"] == 836  # mijoz yuborgan credits e'tiborsiz
    assert main._topup_quote_from_payload({"net_amount": 0.99})[1]
    assert main._topup_quote_from_payload({"net_amount": "abc"})[1]
    assert main._topup_quote_from_payload({"net_amount": "nan"})[1]
    assert main._topup_quote_from_payload({"package": "gold"})[1]


def test_webhook_preset_bonus_credits(sb, client, dodo):
    meta, gross = _signed_meta("u1", "business", 2000, 2600)
    assert _paid(client, payment_id="pay_6006", meta=meta, total=gross).status_code == 200
    assert sb.usage("u1")["paid_credits"] == 2600 * main.UNIT


def test_webhook_tampered_metadata_falls_back_to_amount(sb, client, dodo):
    meta, gross = _signed_meta("u1", "custom", 100, 100)
    meta["credits"] = "100000"                                          # soxtalashtirilgan
    assert _paid(client, payment_id="pay_7007", meta=meta, total=gross).status_code == 200
    assert sb.usage("u1")["paid_credits"] == 100 * main.UNIT              # 149 sent -> netto 100 kredit


@pytest.mark.parametrize("paid_cents,credits", [(149, 100), (572, 500), (2158, 1999)])
def test_webhook_underpaid_signed_order_uses_net(sb, client, dodo, paid_cents, credits):
    meta, gross = _signed_meta("u1", "business", 2000, 2600)            # $21.59 kutilgan
    assert _paid(client, payment_id=f"pay_8{paid_cents}", meta=meta, total=paid_cents).status_code == 200
    assert sb.usage("u1")["paid_credits"] == credits * main.UNIT         # bonus berilmaydi


def test_webhook_tax_is_not_credited(sb, client, dodo):
    meta, gross = _signed_meta("u1", "custom", 500, 500)
    assert _paid(client, payment_id="pay_tax", meta=meta, total=gross + 100, tax=100).status_code == 200
    assert sb.usage("u1")["paid_credits"] == 500 * main.UNIT


def test_webhook_rejects_bad_or_missing_signature(sb, client, dodo):
    body = json.dumps({"type": "payment.succeeded", "data": {"payment_id": "pay_9001", "total_amount": 5000,
                                                             "metadata": {"user_id": "u1"}}}).encode()
    wrong = "whsec_" + base64.b64encode(b"another-secret-another-secret-xx").decode()
    bad_headers = [
        {"Content-Type": "application/json"},
        {**_std_sign(body), "webhook-signature": "v1,AAAA"},
        _std_sign(body, secret=wrong),
        _std_sign(body, ts=int(time.time()) - 3600),                  # eskirgan (replay)
        {**_std_sign(body), "webhook-id": "msg_other"},               # imzolangan id boshqa
    ]
    for h in bad_headers:
        assert client.post("/webhooks", content=body, headers=h).status_code == 401
    assert sb.usage("u1") is None or sb.usage("u1")["paid_credits"] == 0


def test_webhook_multiple_signatures_header(sb, client, dodo):
    body = {"type": "payment.succeeded", "data": {"payment_id": "pay_ms", "status": "succeeded", "total_amount": 360,
                                                  "currency": "USD", "metadata": {"user_id": "u1"}}}
    raw = json.dumps(body).encode()
    h = _std_sign(raw)
    h["webhook-signature"] = "v1,AAAA " + h["webhook-signature"]
    assert client.post("/webhooks", content=raw, headers=h).status_code == 200
    assert sb.usage("u1")["paid_credits"] == main.topup_net_from_gross_cents(360) * main.UNIT


def test_webhook_without_secret_is_refused(sb, client, monkeypatch):
    monkeypatch.delenv("DODO_WEBHOOK_SECRET", raising=False)
    assert _paid(client).status_code == 503


def test_webhook_same_payment_twice_counts_once(sb, client, dodo):
    meta, gross = _signed_meta("u1", "popular", 500, 550)
    for _ in range(3):
        assert _paid(client, payment_id="pay_9100", meta=meta, total=gross).status_code == 200
    assert sb.usage("u1")["paid_credits"] == 550 * main.UNIT


def test_create_checkout_body(monkeypatch):
    captured = {}
    monkeypatch.setenv("DODO_PAYMENTS_API_KEY", "k")
    monkeypatch.setenv("DODO_PRODUCT_ID", "pdt_test")
    monkeypatch.setenv("DODO_WEBHOOK_SECRET", SECRET)

    async def fake(method, path, api_key, base, body=None):
        captured.update(method=method, path=path, key=api_key, base=base, body=body)
        return {"status": 200, "json": {"session_id": "cks_1", "checkout_url": "https://test.checkout.dodopayments.com/s/cks_1"}}

    monkeypatch.setattr(main, "_dodo_request", fake)
    code, data = asyncio.run(main._build_checkout("u1", "a@x.com", "https://app.test", "pack",
                                                  quote=main._topup_quote("popular", 500, 550)))
    assert code == 200 and data["checkout_url"].endswith("cks_1") and data["session_id"] == "cks_1"
    assert data["quote"] == {"package": "popular", "credits": 550, "net_usd": 5.0, "fee_usd": 0.72, "gross_usd": 5.72}
    assert captured["method"] == "POST" and captured["path"] == "/checkouts"
    assert captured["base"] == "https://test.dodopayments.com" and captured["key"] == "k"
    b = captured["body"]
    assert b["product_cart"] == [{"product_id": "pdt_test", "quantity": 1, "amount": 572}]   # komissiya bilan, sentda
    assert b["return_url"] == "https://app.test/?payment=success"
    assert b["customer"]["email"] == "a@x.com"
    md = b["metadata"]
    assert all(isinstance(v, str) for v in md.values())
    assert md["user_id"] == "u1" and md["credits"] == "550"
    assert main._topup_verified_credits(md, "u1", 572) == 550
    assert main._topup_verified_credits(md, "u1", 571) is None
    assert main._topup_verified_credits(md, "someone-else", 572) is None


def test_billing_plans_exposes_fee(client):
    d = client.get("/api/billing/plans").json()
    assert d["fee"] == {"percent": 5.5, "fixed_usd": 0.4, "permille": 55, "fixed_cents": 40}
    assert d["topup_packages"]["starter"]["gross_usd"] == 1.49


def test_live_mode_base_url(monkeypatch):
    monkeypatch.setenv("DODO_PAYMENTS_ENV", "live")
    assert main._dodo_env()["api_base"] == "https://live.dodopayments.com"
    monkeypatch.setenv("DODO_PAYMENTS_ENV", "LIVE ")
    assert main._dodo_env()["mode"] == "live"
    monkeypatch.setenv("DODO_PAYMENTS_ENV", "bogus")
    assert main._dodo_env()["api_base"] == "https://test.dodopayments.com"


def test_create_checkout_shows_dodo_reason(monkeypatch):
    monkeypatch.setenv("DODO_PAYMENTS_API_KEY", "k")
    monkeypatch.setenv("DODO_PRODUCT_ID", "pdt_x")

    async def fake(*a, **k):
        return {"status": 422, "error_body": json.dumps({"code": "INVALID_REQUEST", "message": "amount below minimum"})}

    monkeypatch.setattr(main, "_dodo_request", fake)
    code, data = asyncio.run(main._build_checkout("u1", "", "", "pack", quote=main._topup_quote("starter", 100, 100)))
    assert code == 502 and data["dodo_status"] == 422 and "amount below minimum" in data["error"]


def test_create_checkout_not_configured(monkeypatch):
    monkeypatch.delenv("DODO_PAYMENTS_API_KEY", raising=False)
    code, data = asyncio.run(main._build_checkout("u1", "", "", "pack"))
    assert code == 503


def test_create_checkout_endpoint_requires_login(sb, client):
    assert client.post("/api/create-checkout", json={"amount": 5}).status_code == 401


def test_start_link_sends_one_message(sb, monkeypatch):
    # v111: /start link_CODE -> only «✅ Ulandi!» (before: «Ulandi» + the welcome, like two /start)
    sent = []

    async def fake_send(cid, text, kb=None, **kw):
        sent.append(text)
        return {"message_id": 1}

    async def ok_link(cid, user, code):
        await fake_send(cid, "✅ Ulandi!")
        return True

    async def nop(*a, **k):
        return None

    monkeypatch.setattr(tg, "_send", fake_send)
    monkeypatch.setattr(tg, "_do_link", ok_link)
    monkeypatch.setattr(tg, "_use_lang", nop)
    monkeypatch.setattr(tg, "_activity", lambda u: None)

    async def saved(tid):
        return "uz"
    monkeypatch.setattr(tg, "_saved_lang", saved)
    upd = {"update_id": 5, "message": {"chat": {"id": 4242, "type": "private"}, "from": {"id": 4242, "first_name": "S"},
                                         "message_id": 9, "text": "/start link_ABCD2345"}}
    asyncio.run(tg.handle_update(upd))
    assert sent == ["✅ Ulandi!"]


def test_unlink_in_bot_brings_the_menu_back(sb, monkeypatch):
    # v111: «✅ Ha, uzish» -> the message comes with the main menu (before: a bare text, no buttons)
    sent = []

    async def fake_send(cid, text, kb=None, **kw):
        sent.append((text, kb))
        return {"message_id": 1}

    async def fake_tg(*a, **k):
        return {}

    monkeypatch.setattr(tg, "_send", fake_send)
    monkeypatch.setattr(tg, "tg", fake_tg)
    monkeypatch.setattr(tg, "_unlink_sync", lambda tid: True)
    cb = {"id": "1", "data": "unl_yes", "from": {"id": 4243, "first_name": "S"},
          "message": {"message_id": 3, "chat": {"id": 4243, "type": "private"}}}
    asyncio.run(tg._handle_callback(cb))
    text, kb = sent[-1]
    assert "uzildi" in text and "Google akkauntingizda qoladi" in text
    names = lambda k: [b['text'] for row in k['inline_keyboard'] for b in row]
    assert names(kb) == names(tg.kb_home())


# ---------------------------------------------------------------------------------------------
# v112: unlinking — the user chooses where the PAID pages stay (Google or Telegram)
# ---------------------------------------------------------------------------------------------
def _linked_pair(sb, monkeypatch):
    _link_setup(sb)
    assert asyncio.run(tg._link_apply(111, "site-u", "a@x.com"))["ok"]       # 100 + 400 -> site-u
    monkeypatch.setattr(tg, "_ensure_uid_sync", lambda u: ("tg-acc", "tg111@t.me"))


@pytest.mark.parametrize("use_rpc", [True, False])
def test_unlink_moves_paid_pages_to_telegram(sb, monkeypatch, use_rpc):
    _linked_pair(sb, monkeypatch)
    if not use_rpc:
        sb.missing_rpc.add("transfer_paid_credits")
    ok, moved = asyncio.run(tg._unlink_keep(111, {"id": 111}, True))
    assert ok and moved == 25                             # 500 units = 25 pages
    assert sb.usage("site-u")["paid_credits"] == 0 and sb.usage("tg-acc")["paid_credits"] == 500
    assert not sb.tables.get("tg_links")
    assert "25" in tg.unlinked_text(True, moved) and "o'tkazildi" in tg.unlinked_text(True, moved)


def test_unlink_keeps_paid_pages_on_google(sb, monkeypatch):
    _linked_pair(sb, monkeypatch)
    ok, moved = asyncio.run(tg._unlink_keep(111, {"id": 111}, False))
    assert ok and moved == 0
    assert sb.usage("site-u")["paid_credits"] == 500 and sb.usage("tg-acc")["paid_credits"] == 0


def test_unlink_move_failure_keeps_pages_on_google(sb, monkeypatch):
    _linked_pair(sb, monkeypatch)

    def boom(*a):
        raise RuntimeError("db down")
    monkeypatch.setattr(tg, "_move_paid_between_sync", boom)
    ok, moved = asyncio.run(tg._unlink_keep(111, {"id": 111}, True))
    assert ok and moved is None
    assert sb.usage("site-u")["paid_credits"] == 500
    assert "Google akkauntingizda qoldi" in tg.unlinked_text(True, None)


def test_bot_unlink_asks_where_pages_stay(sb, monkeypatch):
    sent = []

    async def fake_screen(cid, mid, text, kb=None):
        sent.append((text, kb))

    async def fake_tg(*a, **k):
        return {}
    monkeypatch.setattr(tg, "_screen", fake_screen)
    monkeypatch.setattr(tg, "tg", fake_tg)
    cb = {"id": "1", "data": "unl", "from": {"id": 4244, "first_name": "S"}, "message": {"message_id": 3, "chat": {"id": 4244, "type": "private"}}}
    asyncio.run(tg._handle_callback(cb))
    text, kb = sent[-1]
    datas = [b["callback_data"] for row in kb["inline_keyboard"] for b in row]
    assert datas == ["unl_yes", "unl_tg", "unl_no"] and "qayerda qolsin" in text


# ---------------------------------------------------------------------------------------------
# v113: bot menu sections change the SAME message and have «⬅️ Orqaga»; «Bot haqida» has a report button
# ---------------------------------------------------------------------------------------------
def _menu_rig(monkeypatch):
    calls = []
    tg._rl.clear()                                       # many taps in a row from chat 7 must not hit the rate limit

    async def fake_tg(method, **kw):
        calls.append((method, kw))
        return {"message_id": kw.get("message_id", 9)}

    async def info(user):
        return {"free": 3, "paid": 0, "unlimited": False, "linked": False, "email": "tg7@t.me"}
    monkeypatch.setattr(tg, "tg", fake_tg)
    monkeypatch.setattr(tg, "_balance_info", info)

    async def _noop(*a, **k):
        return None
    monkeypatch.setattr(tg, "_use_lang", _noop)
    monkeypatch.setattr(tg, "_activity", lambda *a, **k: None)
    return calls


def _tap(data, mid=55):
    return {"id": "1", "data": data, "from": {"id": 7, "first_name": "Ali"},
            "message": {"message_id": mid, "chat": {"id": 7, "type": "private"}}}


def _datas(kb):
    return [b.get("callback_data") for row in kb["inline_keyboard"] for b in row]


@pytest.mark.parametrize("data", ["bal", "set", "about", "linkinfo"])
def test_menu_section_edits_the_same_message_with_back(monkeypatch, data):
    calls = _menu_rig(monkeypatch)
    asyncio.run(tg._handle_callback(_tap(data)))
    edits = [kw for m, kw in calls if m == "editMessageText"]
    assert edits and edits[-1]["message_id"] == 55
    assert not [1 for m, _ in calls if m == "sendMessage"]            # no new message in the chat
    assert {"home", "bal"} & set(_datas(edits[-1]["reply_markup"]))  # «Google ulash» from «Balans» goes back there


def test_about_has_report_button_instead_of_new_slide(monkeypatch):
    calls = _menu_rig(monkeypatch)
    asyncio.run(tg._handle_callback(_tap("about")))
    kb = [kw for m, kw in calls if m == "editMessageText"][-1]["reply_markup"]
    assert _datas(kb) == ["sup:about", "home"]


def test_back_turns_the_message_into_the_main_menu(monkeypatch):
    calls = _menu_rig(monkeypatch)
    asyncio.run(tg._handle_callback(_tap("home")))
    kw = [kw for m, kw in calls if m == "editMessageText"][-1]
    assert kw["message_id"] == 55 and "Ali" in kw["text"]
    assert {"bal", "set", "inv", "about"} <= set(_datas(kw["reply_markup"]))


def test_failed_edit_falls_back_to_a_new_message(monkeypatch):
    calls = _menu_rig(monkeypatch)

    async def fake_tg(method, **kw):
        calls.append((method, kw))
        return None if method == "editMessageText" else {"message_id": 1}
    monkeypatch.setattr(tg, "tg", fake_tg)
    asyncio.run(tg._handle_callback(_tap("bal")))
    assert [m for m, _ in calls if m == "sendMessage"]


def test_after_linking_the_full_main_menu_comes():
    import inspect
    src = inspect.getsource(tg)
    assert "_linked_text(res), kb_linked()" not in src
    assert src.count("_linked_text(res), kb_home()") == 2


# ---------------------------------------------------------------------------------------------
# v114: sections inside «Sozlamalar» come back to the settings; support never leaves the user stuck
# ---------------------------------------------------------------------------------------------
def _last_edit(calls):
    return [kw for m, kw in calls if m == "editMessageText"][-1]


@pytest.mark.parametrize("data", ["linkinfo:set", "langpick:set", "sup:set"])
def test_settings_subsection_back_goes_to_settings(monkeypatch, data):
    calls = _menu_rig(monkeypatch)
    monkeypatch.setattr(tg, "_ensure_uid", lambda u: _aret(("u7", "tg7@t.me")))
    asyncio.run(tg._handle_callback(_tap(data)))
    kw = _last_edit(calls)
    assert kw["message_id"] == 55 and not [1 for m, _ in calls if m == "sendMessage"]
    back = _datas(kw["reply_markup"])[-1]
    assert back in ("set", "sup_x:set")


def test_support_back_returns_to_settings_and_clears_waiting(monkeypatch):
    calls = _menu_rig(monkeypatch)
    monkeypatch.setattr(tg, "_ensure_uid", lambda u: _aret(("u7", "tg7@t.me")))
    asyncio.run(tg._handle_callback(_tap("sup:set")))
    assert tg._state(7).get("sup_await")
    asyncio.run(tg._handle_callback(_tap("sup_x:set")))
    kw = _last_edit(calls)
    assert "Sozlamalar" in kw["text"] and "sup_await" not in tg._state(7)
    assert not [kw for m, kw in calls if m == "sendMessage" and "Bekor qilindi" in kw.get("text", "")]


def test_old_cancel_button_brings_the_main_menu(monkeypatch):
    calls = _menu_rig(monkeypatch)
    tg._state(7)["sup_await"] = True
    asyncio.run(tg._handle_callback(_tap("sup_x")))
    assert {"bal", "set"} <= set(_datas(_last_edit(calls)["reply_markup"]))


def test_settings_has_no_balance_button(monkeypatch):
    calls = _menu_rig(monkeypatch)
    asyncio.run(tg._handle_callback(_tap("set")))
    assert "bal" not in _datas(_last_edit(calls)["reply_markup"])


def test_language_chosen_in_settings_shows_settings_again(monkeypatch):
    calls = _menu_rig(monkeypatch)
    monkeypatch.setattr(tg, "_lang_save_sync", lambda *a: None)
    asyncio.run(tg._handle_callback(_tap("lang:ru:set")))
    kw = _last_edit(calls)
    assert kw["message_id"] == 55 and "langpick:set" in _datas(kw["reply_markup"])
