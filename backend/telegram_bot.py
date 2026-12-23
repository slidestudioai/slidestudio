"""
Slide Studio — Telegram bot (v45).  FastAPI ichida ishlaydi (aiogram shart emas: to'g'ridan-to'g'ri Bot API, kam RAM).

Oqim (v102 «bot lite»):
  1) Bot slaydni O'ZI yasamaydi. Yozilgan mavzu, «🆕 Yangi slayd» va yuborilgan fayllar Mini App (sayt muharriri) ga
     yo'naltiriladi — dizayn va AI ko'rib tanlagan rasmlar saytdagidek.
  2) Botda qoladi: salom/yordam, balans va to'lov, do'st taklif, sozlamalar (til, Google ulash), adminga yozish, admin panel,
     reklama, Mini App'dan faylni chatga yuborish.
  3) Bir baza: balans `user_usage` jadvalida — bot, Mini App va sayt bir xil raqamni ko'radi.

Ulanish usullari (TELEGRAM_MODE):  auto (standart) | webhook | polling
Kerakli env:  TELEGRAM_BOT_TOKEN (majburiy), PUBLIC_BASE_URL (https://...), TELEGRAM_WEBHOOK_SECRET (ixtiyoriy)
Jadvallar: SUPABASE_SCHEMA.sql
"""
from __future__ import annotations

from backend.services import smalltalk as _smalltalk   # v83: salom/rahmat/xayr — AI tokenisiz
import asyncio
import base64
import gc
import hashlib
import hmac
import html
import io
import json
import os
import re
import secrets
import threading
import time
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qsl, quote

import httpx
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from fastapi.responses import JSONResponse, Response

import contextvars

from backend import bot_i18n as i18n

def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


BOT_TOKEN = _env("TELEGRAM_BOT_TOKEN").strip("\"'")
ENABLED = bool(BOT_TOKEN) and ":" in BOT_TOKEN
SITE_URL = (_env("PUBLIC_BASE_URL") or _env("RENDER_EXTERNAL_URL") or "http://localhost:8080").rstrip("/")
WEBHOOK_PATH = "/telegram-webhook"
MODE = (_env("TELEGRAM_MODE", "auto") or "auto").lower()
# Telegram secret_token faqat [A-Za-z0-9_-] (1..256) ni qabul qiladi. Render "generateValue" esa + / = belgili qiymat beradi
# -> setWebhook rad etilib, bot JIM qolardi. Shuning uchun har qanday kirish HEX ga aylantiriladi.
SECRET = hashlib.sha256(("ss-tg-secret|" + (_env("TELEGRAM_WEBHOOK_SECRET") or BOT_TOKEN)).encode()).hexdigest()[:48]
API = f"https://api.telegram.org/bot{BOT_TOKEN}"
TG_EMAIL_DOMAIN = "t.me"
DEV_MODE = _env("SLIDE_STUDIO_DEV_MODE") == "1"

router = APIRouter()
_deps: Dict[str, Any] = {}


def configure(**kw: Any) -> None:
    """main.py dan bog'lanadi (supabase, kredit funksiyalari, AI sozlamalari)."""
    _deps.update(kw)


# ----------------------------------------------------------------------------------------------
# Yordamchilar: log (kam), HTTP klient, Telegram API
# ----------------------------------------------------------------------------------------------
_warned: "OrderedDict[str, float]" = OrderedDict()


def _warn(key: str, msg: str) -> None:
    now = time.time()
    if now - _warned.get(key, 0) < 60:
        return
    _warned[key] = now
    while len(_warned) > 100:
        _warned.popitem(last=False)
    print(f"[TG] {msg}"[:400])


_client: Optional[httpx.AsyncClient] = None


def _http() -> httpx.AsyncClient:
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(
            timeout=httpx.Timeout(15.0, connect=6.0),
            limits=httpx.Limits(max_connections=50, max_keepalive_connections=20, keepalive_expiry=30),   # v59: ko'p foydalanuvchi — har xabarga yangi TLS ulanish ochilmasin
        )
    return _client


# ----------------------------------------------------------------------------------------------
# v66: TIL (uz / ru / en). Tanlangan til Supabase'da (tg_prefs) saqlanadi. Joriy update'ning tili _ctx_lang da;
# tg() har bir xabar/tugmani yuborishdan oldin shu tilga o'giradi (backend/bot_i18n.py).
# ----------------------------------------------------------------------------------------------
_ctx_lang: "contextvars.ContextVar[Optional[str]]" = contextvars.ContextVar("tg_lang", default=None)
_lang_cache: "OrderedDict[int, str]" = OrderedDict()          # tg_id -> tanlangan til ("" = hali tanlanmagan)
_TR_METHODS = {"sendMessage", "editMessageText", "sendPhoto", "sendVideo", "editMessageCaption",
               "editMessageReplyMarkup", "answerCallbackQuery"}


def _lang_load_sync(tid: int) -> str:
    sb = (_deps.get("supabase_getter") or (lambda: None))()
    if not sb:
        return ""
    try:
        r = sb.table("tg_prefs").select("lang").eq("tg_id", int(tid)).limit(1).execute().data or []
        return (i18n.norm_lang(r[0].get("lang")) or "") if r else ""
    except Exception:
        return ""                                             # jadval yo'q (SUPABASE_SCHEMA.sql ishga tushmagan) — taxmin bilan ishlaymiz


def _lang_save_sync(tid: int, lang: str) -> None:
    sb = (_deps.get("supabase_getter") or (lambda: None))()
    if not sb:
        return
    try:
        sb.table("tg_prefs").upsert({"tg_id": int(tid), "lang": lang,
                                     "updated_at": datetime.now(timezone.utc).isoformat()}).execute()
    except Exception as e:
        print(f"[TG] tg_prefs saqlanmadi (SUPABASE_SCHEMA.sql 12-bo'lim ishga tushirilganmi?): {str(e)[:120]}")


def _lang_remember(tid: int, lang: str) -> None:
    _lang_cache[int(tid)] = lang
    _lang_cache.move_to_end(int(tid))
    while len(_lang_cache) > 50000:
        _lang_cache.popitem(last=False)


async def _saved_lang(tid: int) -> str:
    """Foydalanuvchi o'zi tanlagan til ("" — hali tanlamagan)."""
    tid = int(tid)
    if tid in _lang_cache:
        return _lang_cache[tid]
    v = await asyncio.to_thread(_lang_load_sync, tid)
    _lang_remember(tid, v)
    return v


async def _use_lang(user: dict) -> str:
    """Shu update uchun til: tanlangani, bo'lmasa Telegram tili bo'yicha taxmin."""
    lang = ""
    try:
        lang = await _saved_lang(int(user["id"]))
    except Exception:
        pass
    lang = lang or i18n.guess(user.get("language_code"))
    _ctx_lang.set(lang)
    return lang


def _cur_lang(chat_id: Any = None) -> str:
    return _ctx_lang.get() or (_lang_cache.get(chat_id) if isinstance(chat_id, int) else "") or "uz"


class _RateLimiter:
    """v80: Telegram Bot API umumiy limiti (~30 xabar/soniya butun bot uchun). Ko'p odam bir vaqtda kelganda so'rovlar
    tekis taqsimlanadi (avval hammasi birdan ketib, 429 olardi va tayyor fayl / karta yo'qolishi mumkin edi).
    Token-bucket: soniyasiga RATE ta, BURST ta zaxira. Muhim emas so'rovlar (sendChatAction) navbat bo'lsa tashlanadi."""
    def __init__(self, rate: float, burst: int):
        self.rate, self.burst = float(rate), float(burst)
        self.tokens, self.t = float(burst), time.monotonic()
        self.paused_until = 0.0
        self.lock = asyncio.Lock()

    def _refill(self) -> None:
        now = time.monotonic()
        self.tokens = min(self.burst, self.tokens + (now - self.t) * self.rate)
        self.t = now

    def try_take(self) -> bool:
        self._refill()
        if self.tokens >= 1 and time.monotonic() >= self.paused_until:
            self.tokens -= 1
            return True
        return False

    async def take(self) -> None:
        loop = asyncio.get_running_loop()
        if getattr(self, "_loop", None) is not loop:   # lock — shu event loop'niki (testlar / qayta ishga tushish)
            self._loop, self.lock = loop, asyncio.Lock()
        async with self.lock:                       # navbat adolatli (FIFO)
            while True:
                self._refill()
                wait = max(0.0, self.paused_until - time.monotonic())
                if wait <= 0 and self.tokens >= 1:
                    self.tokens -= 1
                    return
                await asyncio.sleep(max(wait, (1 - self.tokens) / self.rate))

    def pause(self, sec: float) -> None:            # Telegram 429 dedi — hamma so'rovlar shuncha kutadi
        self.paused_until = max(self.paused_until, time.monotonic() + float(sec))


_tg_rate = _RateLimiter(float(_env("TG_API_RPS", "25") or 25), int(_env("TG_API_BURST", "30") or 30))
_OPTIONAL_METHODS = {"sendChatAction"}            # tirbandlikda tashlab yuborilsa ham bo'ladi


async def tg(method: str, **payload: Any) -> Optional[Any]:
    """Telegram Bot API chaqiruvi. Xato bo'lsa None (exception ko'tarmaydi)."""
    if not ENABLED:
        return None
    if method in _OPTIONAL_METHODS:
        if not _tg_rate.try_take():
            return None
    else:
        await _tg_rate.take()
    if method in _TR_METHODS:
        lang = _cur_lang(payload.get("chat_id"))
        if lang != "uz":
            for k in ("text", "caption"):
                if isinstance(payload.get(k), str):
                    payload[k] = i18n.translate(payload[k], lang)
            if isinstance(payload.get("reply_markup"), dict):
                payload["reply_markup"] = i18n.translate_markup(payload["reply_markup"], lang)
    for attempt in range(3):
        try:
            r = await _http().post(f"{API}/{method}", json=payload)
            data = r.json()
            if data.get("ok"):
                return data.get("result", True)
            if r.status_code == 429 and attempt < 2 and method not in _OPTIONAL_METHODS:
                # v80: Telegram aytgan vaqtni TO'LIQ kutamiz (avval ko'pi bilan 5 s — keyin xabar yo'qolardi)
                wait = int((data.get("parameters") or {}).get("retry_after", 1))
                _tg_rate.pause(min(max(wait, 1), 60))
                await _tg_rate.take()
                continue
            desc = str(data.get("description", ""))
            if not any(x in desc.lower() for x in ("blocked", "chat not found", "deactivated", "message is not modified", "query is too old")):
                _warn(f"api:{method}", f"{method}: {desc}")
            return None
        except Exception as e:
            if attempt >= 1:                         # tarmoq xatosi — avvalgidek 2 urinish
                _warn(f"net:{method}", f"{method} tarmoq xatosi: {type(e).__name__}")
                return None
            await asyncio.sleep(0.6)
    return None


async def tg_send_document(chat_id: int, filename: str, data: Any, mime: str, caption: str = "") -> bool:
    """Faylni Telegram'ga yuboradi. `data` — bytes yoki io.BytesIO (RAM'da, diskka yozilmaydi). BytesIO oqim sifatida
    multipart ichiga uzatiladi (qo'shimcha nusxa olinmaydi); qayta urinishda boshiga qaytariladi."""
    if not ENABLED:
        return False
    stream = data if hasattr(data, "read") else io.BytesIO(data)
    for attempt in range(3):
        await _tg_rate.take()
        try:
            try:
                stream.seek(0)
            except Exception:
                pass
            r = await _http().post(
                f"{API}/sendDocument",
                data={"chat_id": str(chat_id), "caption": caption[:900], "parse_mode": "HTML"},
                files={"document": (filename, stream, mime.split(";")[0])},
                timeout=httpx.Timeout(90.0, connect=8.0),
            )
            j = r.json()
            if j.get("ok"):
                return True
            _warn("doc", f"sendDocument: {str(j.get('description'))[:150]}")
            if r.status_code != 429:
                return False
            _tg_rate.pause(min(max(int((j.get("parameters") or {}).get("retry_after", 2)), 1), 60))
        except Exception as e:
            _warn("doc-net", f"sendDocument tarmoq xatosi: {type(e).__name__}")
            await asyncio.sleep(1)
    return False


def esc(s: Any) -> str:
    return html.escape(str(s or ""), quote=False)


# ----------------------------------------------------------------------------------------------
# Matnlar
# ----------------------------------------------------------------------------------------------
BTN_NEW = "🎨 Yangi slayd yaratish"
BTN_MY = "📂 Mening slaydlarim"
BTN_BAL = "💳 Balans"
BTN_SITE = "🌐 Saytga o'tish"
BTN_SET = "⚙️ Sozlamalar"
BTN_INV = "🎁 Do'st taklif qilish"
BTN_ABOUT = "ℹ️ Yordam"
MENU = {BTN_NEW: "new", BTN_MY: "my", BTN_BAL: "bal", BTN_SITE: "site", BTN_SET: "set", BTN_ABOUT: "about", BTN_INV: "inv",
        # eski klaviaturalar foydalanuvchilarda turgan bo'lishi mumkin (Pro tugmasi endi balansga olib boradi):
        "👑 Pro": "bal", "🎨 Yangi slayd": "new", "📂 Slaydlarim": "my", "📂 Slaydlarim / Tozalash": "my", "💳 Balans / To'ldirish": "bal", "ℹ️ Bot haqida": "about"}
for _k, _v in list(MENU.items()):              # v66: ruscha / inglizcha menyu tugmalari ham taniladi
    for _t in i18n.button_aliases(_k):
        MENU.setdefault(_t, _v)

HELP = i18n.HELP_UZ          # v66: 3 tilda — backend/bot_i18n.py
GREETING_RE = re.compile(r"^(salom|assalomu\s*alaykum|assalom|hello|hi|hey|привет|здравствуй\w*|qalay|nima gap|start|boshla)[\s!.,?]*$", re.I)


def _app_url(topic: str = "", new: bool = False) -> str:
    lang = _ctx_lang.get()
    lq = f"&lang={lang}" if lang else ""                      # v66: Mini App bot tilida ochiladi
    if topic:
        return f"{SITE_URL}/?src=tg{lq}&topic={quote(topic[:500], safe='')}"
    if new:
        return f"{SITE_URL}/?src=tg{lq}&new=1"                 # v102: yangi taqdimot + AI oynasi ochiq
    return f"{SITE_URL}/?src=tg{lq}"


# v102 «bot lite»: slaydni bot O'ZI yasamaydi. Botda yasalgan fayl standart shablonda chiqardi, rasmlar esa serverdan
# (Render IP — 429 / bloklar) qidirilib mos kelmasdi. Endi mavzu, «Yangi slayd» va fayllar Mini App (sayt muharriri)
# ga yo'naltiriladi: dizayn va AI ko'rib tanlagan rasmlar saytdagidek. Botda qoladi: balans, to'lov, taklif,
# sozlamalar, admin, yordam.


def _wa(text: str, url: str) -> dict:
    """Mini App tugmasi (https bo'lmasa — oddiy havola: lokal sinov)."""
    return {"text": text, "web_app": {"url": url}} if _https() else {"text": text, "url": url}


LITE_NEW_TEXT = ("🆕 <b>Yangi slayd</b>\n"
                 "Muharrirni oching va mavzuni yozing — AI saytdagidek chiroyli dizayn va mos rasmlar bilan "
                 "taqdimot tayyorlaydi. Keyin qo'lda ham bemalol tahrirlaysiz.\n\n"
                 "<i>Yoki mavzuni shu yerga yozing, masalan: «Sun'iy intellekt, 8 ta slayd»</i>")


def kb_lite_new() -> dict:
    return {"inline_keyboard": [[_wa("🚀 Muharrirda yangi slayd", _app_url(new=True))]]}


def kb_lite_topic(topic: str) -> dict:
    return {"inline_keyboard": [[_wa("🚀 Slaydni yaratish", _app_url(topic))]]}


def lite_topic_text(topic: str) -> str:
    t = topic if len(topic) <= 120 else topic[:117] + "…"
    return (f"✨ Mavzu: <b>«{esc(t)}»</b>\n"
            "AI slaydlarni muharrirda yasaydi — tayyor dizayn va mavzuga mos rasmlar bilan.\n"
            "Boshlash uchun tugmani bosing 👇")


def _btn(text: str, data: str) -> dict:
    return {"text": text, "callback_data": data}


def _https() -> bool:
    return SITE_URL.startswith("https://") and "localhost" not in SITE_URL and "127.0.0.1" not in SITE_URL


MENU_BTN = "✨ Muharrir"                         # chapdagi doimiy tugma (setChatMenuButton)


def kb_reply() -> dict:
    """v75: katta pastki menyu (7 tugma) OLIB TASHLANDI — kirish nuqtasi bitta: chapdagi doimiy «✨ Muharrir» tugmasi
    va xabardagi «✨ Muharrirni ochish». Eski foydalanuvchilarda qolgan klaviatura shu bilan yopiladi."""
    return {"remove_keyboard": True}


BTN_HOME_SITE = "🌐 Saytda ochish (Google bilan)"


def kb_home() -> dict:
    """/start: 🆕 Yangi slayd (Mini App — Telegram bilan avtomatik kirish), 🌐 Saytda ochish (oddiy brauzer — Google bilan
    kirish shu yerda ishlaydi), balans, sozlamalar, taklif, yordam. v102: «🚀 Muharrir» olib tashlandi — u ham Mini App edi."""
    return {"inline_keyboard": [[_wa("🆕 Yangi slayd", _app_url(new=True))],
                                [{"text": BTN_HOME_SITE, "url": SITE_URL}],
                                [_btn("💳 Balans", "bal"), _btn("⚙️ Sozlamalar", "set")],
                                # v83: referal (do'st taklif qilish — har do'st uchun bonus varaq) va qo'llanma
                                [_btn("🎁 Do'st taklif qilish", "inv"), _btn("ℹ️ Bot haqida", "about")]]}


def _menu_button() -> dict:
    return {"type": "web_app", "text": i18n.translate(MENU_BTN, _ctx_lang.get() or "uz"), "web_app": {"url": _app_url()}}


def kb_main(topic: str = "") -> dict:
    rows = []
    if _https():
        rows.append([{"text": "🚀 Muharrirda ochish", "web_app": {"url": _app_url(topic)}}])
    rows.append([_btn("💳 Balans", "bal")])
    return {"inline_keyboard": rows}


def kb_linked() -> dict:
    """v76: Google ulangandan keyin — bitta bosishda yangi slayd boshlanadi."""
    rows = [[_btn("🆕 Yangi slayd", "new")]]
    if _https():
        rows.append([{"text": "🚀 Muharrirda ochish", "web_app": {"url": _app_url()}}])
    rows.append([_btn("💳 Balans", "bal")])
    return {"inline_keyboard": rows}


BACK_BTN = "⬅️ Orqaga"
REPORT_BTN = "🚨 Shikoyat / taklif"


def _back_row() -> list:
    """v113: every menu section has «⬅️ Orqaga» — it turns the SAME message back into the main menu (the chat is not
    filled with a new message for every tap)."""
    return [_btn(BACK_BTN, "home")]


def kb_balance(info: Optional[dict] = None) -> dict:
    info = info or {}
    rows = []
    if not info.get("unlimited"):
        rows.append([_btn("➕ Varaq sotib olish", "buy")])
    if not info.get("linked"):                       # ixtiyoriy: Google akkauntni ulash (balans va slaydlar bir xil)
        rows.append([_btn("🔗 Google ulash", "linkinfo")])
    rows.append(_back_row())
    return {"inline_keyboard": rows}


# ----------------------------------------------------------------------------------------------
# Himoya: dublikat update va spam (xotirasi chegaralangan)
# ----------------------------------------------------------------------------------------------
_seen: "OrderedDict[int, float]" = OrderedDict()
_rl: "OrderedDict[int, list]" = OrderedDict()
RL_MAX, RL_WINDOW = 8, 10.0
TAP_TOO_FAST = "⏳ Juda tez bosildi — 2–3 soniyadan keyin qayta bosing."


def _is_dup(update_id: Any) -> bool:
    if not isinstance(update_id, int):
        return False
    if update_id in _seen:
        return True
    _seen[update_id] = time.time()
    while len(_seen) > 1000:
        _seen.popitem(last=False)
    return False


def _limited(chat_id: int, mx: int = RL_MAX) -> bool:
    now = time.time()
    arr = [t for t in _rl.pop(chat_id, []) if now - t < RL_WINDOW]
    over = len(arr) >= mx
    if not over:
        arr.append(now)
    _rl[chat_id] = arr
    while len(_rl) > 5000:
        _rl.popitem(last=False)
    return over


# ----------------------------------------------------------------------------------------------
# Foydalanuvchi holati (RAM, chegaralangan, 3 soatdan keyin o'chadi)
# ----------------------------------------------------------------------------------------------
_chats: "OrderedDict[int, dict]" = OrderedDict()
# v69: 300 was too few for a big audience — with 1000+ people writing at once, a chat's state (the question the bot
# is waiting an answer for, the open deck) was pushed out while the user was still typing. A chat state is small
# (text only; images have their own RAM budget below), so 3000 chats are ~30–60 MB. Env: TG_MAX_CHATS.
try:
    MAX_CHATS = max(100, min(50000, int(os.environ.get("TG_MAX_CHATS", "3000") or 3000)))
except ValueError:
    MAX_CHATS = 3000
CHAT_TTL = 3 * 3600


IMG_TTL = 600
# Downloaded slide images (up to 8 x 6 MB per chat) stay in RAM for IMG_TTL so the next format is fast.
# With many active chats this alone could fill a 512 MB instance, so all chats share one byte budget:
# above it, the images of the least recently used idle chats are dropped (they are downloaded again if needed).
IMG_RAM_BUDGET = max(8, int(os.environ.get("TG_IMG_RAM_MB", "96") or 96)) * 1024 * 1024
_last_sweep = 0.0


def _imgs_bytes(v: dict) -> int:
    try:
        return sum(len(b) for b in (v.get("imgs") or {}).values() if b)
    except Exception:
        return 0


def _sweep_imgs(now: float, force: bool = False) -> None:
    """Fayl yuborilmay qolgan rasmlar 10 daqiqadan keyin RAM'dan tashlanadi (xotira o'smasin)."""
    global _last_sweep
    if not force and now - _last_sweep < 60:
        return
    _last_sweep = now
    total = 0
    for v in _chats.values():
        if v.get("imgs") and now - v.get("img_ts", 0) > IMG_TTL and not v.get("busy") and not v.get("sending"):
            v["imgs"] = {}
        total += _imgs_bytes(v)
    if total <= IMG_RAM_BUDGET:
        return
    for v in sorted(_chats.values(), key=lambda x: x.get("img_ts", 0)):      # oldest first
        if total <= IMG_RAM_BUDGET:
            break
        if v.get("imgs") and not v.get("busy") and not v.get("sending"):
            total -= _imgs_bytes(v)
            v["imgs"] = {}


def _state(chat_id: int) -> dict:
    now = time.time()
    _sweep_imgs(now)
    st = _chats.pop(chat_id, None)
    if st is None or now - st.get("ts", 0) > CHAT_TTL:
        keep = {}
        if st and st.get("adm") and now - st.get("ts", 0) < 6 * 3600:
            keep = {"adm": st["adm"]}          # v49.5: admin qoralamasi (reklama) uzoq o'ylansa ham yo'qolmasin
        st = {"mode": (st or {}).get("mode", "fast"), "busy": False, **keep}
    st["ts"] = now
    st["cid"] = chat_id
    _chats[chat_id] = st
    while len(_chats) > MAX_CHATS:
        k, v = next(iter(_chats.items()))
        if v.get("busy"):
            _chats.move_to_end(k)
            break
        _chats.popitem(last=False)
    return st


NEW_TTL = 30 * 60          # v76: «🆕 Yangi slayd» bosilgandan keyin shuncha vaqt mavzu yozilmasa — sessiya eskiradi
BUSY_STALE = 10 * 60       # v76: «busy» shundan uzoq tursa — qotib qolgan deb hisoblanadi (AI timeout'lari ~8 daqiqa)


def _set_busy(st: dict) -> None:
    st["busy"] = True
    st["busy_ts"] = time.time()


def _is_busy(st: dict) -> bool:
    """Ish bajarilyaptimi? Qotib qolgan (BUSY_STALE dan eski) holat o'zi tozalanadi — bot abadiy «kuting» demaydi."""
    if not st.get("busy"):
        return False
    if time.time() - float(st.get("busy_ts") or 0) > BUSY_STALE:
        st["busy"] = False
        return False
    return True


def _funnel(event: str) -> None:
    """v83: one step of the bot funnel (admin panel → «Bot voronkasi»). Never slows the bot down."""
    try:
        from backend.services import funnel as _fn
        _fn.bump(event)
    except Exception:
        pass


def _new_expired(st: dict) -> bool:
    return st.get("ui") == "new" and time.time() - float(st.get("ui_ts") or 0) > NEW_TTL


# ----------------------------------------------------------------------------------------------
# Akkaunt va kreditlar (Telegram ID -> Supabase akkaunt tg<ID>@t.me; Mini App bilan BIR XIL)
# ----------------------------------------------------------------------------------------------
def _tg_email(tg_id: int) -> str:
    return f"tg{int(tg_id)}@{TG_EMAIL_DOMAIN}"


def _sb():
    return (_deps.get("supabase_getter") or (lambda: None))()


def _provision_sync(user: dict) -> dict:
    """Supabase akkauntini yaratadi/topadi va kredit qatorini ta'minlaydi. {'uid','email','name','hashed'} yoki {'error'}."""
    sb = _sb()
    tid = int(user["id"])
    email = _tg_email(tid)
    name = " ".join(x for x in (user.get("first_name"), user.get("last_name")) if x)[:80]
    if not sb:
        if DEV_MODE:
            return {"uid": f"dev-tg{tid}", "email": email, "name": name, "hashed": None}
        return {"error": "auth_unavailable"}
    admin = sb.auth.admin
    try:
        admin.create_user({
            "email": email,
            "email_confirm": True,
            "app_metadata": {"provider": "telegram", "telegram_id": tid},
            "user_metadata": {"full_name": name, "telegram_username": user.get("username") or ""},
        })
    except Exception as e:
        m = str(e).lower()
        if not any(x in m for x in ("already", "registered", "exists", "duplicate")):
            _warn("create_user", f"create_user: {str(e)[:150]}")
    link = admin.generate_link({"type": "magiclink", "email": email})
    props = getattr(link, "properties", None)
    hashed = getattr(props, "hashed_token", None)
    u = getattr(link, "user", None)
    if not hashed or not u:
        return {"error": "link_failed"}
    meta = getattr(u, "app_metadata", None) or {}
    if str(meta.get("telegram_id")) != str(tid):   # begona (oldindan ro'yxatdan o'tkazilgan) akkauntdan himoya
        return {"error": "account_conflict"}
    get_usage = _deps.get("get_usage")
    if get_usage:
        try:
            get_usage(str(u.id), email)          # kredit qatori (boshlang'ich bepul balans bilan) darhol yaratiladi
        except Exception as e:
            _warn("usage_row", f"usage yaratilmadi: {str(e)[:120]}")
    _mark_tg_account_sync(str(u.id), tid)
    return {"uid": str(u.id), "email": email, "name": name, "hashed": hashed}


def _mark_tg_account_sync(uid: str, tid: int) -> None:
    """v78: mustaqil Telegram akkaunti — user_usage.telegram_id (asosiy identifikator) va auth_provider='telegram'.
    Ichki tg<ID>@t.me manzili faqat Supabase Auth uchun texnik login; foydalanuvchiga ko'rsatilmaydi, unga xat ketmaydi.
    Ustun yo'q bo'lsa (SUPABASE_SCHEMA.sql v78 hali ishga tushirilmagan) — jim o'tadi, bot baribir ishlaydi."""
    sb = _sb()
    if not sb:
        return
    try:
        sb.table("user_usage").update({"telegram_id": int(tid), "auth_provider": "telegram"}).eq("user_id", str(uid)).execute()
    except Exception as e:
        _warn("tg_id_col", f"user_usage.telegram_id yozilmadi (SUPABASE_SCHEMA.sql v78): {str(e)[:100]}")


_uids: "OrderedDict[int, Tuple[str, str]]" = OrderedDict()      # tg_id -> (uid, email)
_uid_ts: Dict[int, float] = {}                                  # tg_id -> oxirgi tekshirilgan vaqt
UID_TTL = 45.0                                                  # v51: akkaunt har 45 s da qayta tekshiriladi (Google o'chirilsa bot ham to'xtaydi)


def _linked_ex(tid: int) -> Tuple[Optional[Tuple[str, str]], bool]:
    """((uid, email) | None, baza_javob_berdi)."""
    sb = _sb()
    if not sb:
        return None, False
    try:
        res = sb.table("tg_links").select("user_id,email").eq("tg_id", int(tid)).limit(1).execute()
        if res.data:
            return (str(res.data[0]["user_id"]), str(res.data[0]["email"])), True
        return None, True
    except Exception as e:
        _warn("links", f"tg_links o'qilmadi (SUPABASE_SCHEMA.sql ishga tushirilganmi?): {str(e)[:100]}")
        return None, False


def _linked_sync(tid: int) -> Optional[Tuple[str, str]]:
    """Telegram ID sayt (Google) akkauntiga ulangan bo'lsa (uid, email), aks holda None."""
    return _linked_ex(tid)[0]


def _auth_user_exists(uid: str) -> bool:
    """Supabase Auth'da foydalanuvchi bormi. Tarmoq/baza xatosida True (begunoh odamni bloklamaymiz)."""
    sb = _sb()
    if not sb:
        return True
    try:
        r = sb.auth.admin.get_user_by_id(str(uid))
        u = getattr(r, "user", None) if not isinstance(r, dict) else r.get("user")
        return bool(u)
    except Exception as e:
        m = str(e).lower()
        if any(x in m for x in ("not found", "user_not_found", "404", "does not exist", "no user")):
            return False
        return True


def _ensure_uid_sync(user: dict) -> Tuple[str, str]:
    """(uid, email). Avval ulangan sayt akkaunti, bo'lmasa tg<ID>@t.me akkaunti (Mini App bilan bir xil)."""
    tid = int(user["id"])
    hit = _uids.get(tid)
    if hit and tid not in _uid_ts:
        _uid_ts[tid] = time.time()          # kesh to'g'ridan-to'g'ri yozilgan (test / eski kod) — hozirdan hisoblanadi
    if hit and time.time() - _uid_ts.get(tid, 0.0) < UID_TTL:
        return hit
    res, db_ok = _linked_ex(tid)
    if hit and not res and not db_ok:
        _uid_ts[tid] = time.time()          # baza vaqtincha javob bermadi — oldingi holatda qoladi
        return hit
    if res and not _auth_user_exists(res[0]):
        # Google akkaunt Supabase'dan o'chirilgan -> ulanish ham o'chadi, bot yana «Google ulang» deydi
        try:
            _sb().table("tg_links").delete().eq("tg_id", tid).execute()
        except Exception as e:
            _db_warn(e)
        _uids.pop(tid, None)
        res = None
    if not res:
        email = _tg_email(tid)
        sb = _sb()
        uid = ""
        if sb:
            q = sb.table("user_usage").select("user_id").eq("email", email).limit(1).execute()
            if q.data:
                uid = str(q.data[0]["user_id"])
        if not uid:
            r = _provision_sync(user)
            if r.get("error"):
                raise RuntimeError(r["error"])
            uid = r["uid"]
        res = (uid, email)
    _uids[tid] = res
    _uid_ts[tid] = time.time()
    while len(_uids) > 5000:
        _k, _ = _uids.popitem(last=False)
        _uid_ts.pop(_k, None)
    return res


UID_STALE_MAX = 900.0          # v52: shu muddat ichida eskirgan kesh DARHOL ishlatiladi, yangilash fonda bajariladi
_uid_refreshing: set = set()


async def _refresh_uid_bg(user: dict) -> None:
    tid = int(user["id"])
    try:
        await asyncio.to_thread(_ensure_uid_sync, user)
    except Exception as e:
        _warn("uid-refresh", f"akkaunt yangilanmadi: {str(e)[:100]}")
    finally:
        _uid_refreshing.discard(tid)


_touch_at: Dict[int, float] = {}
_touch_tasks: set = set()


def _profile_extra(user: dict) -> dict:
    """Admin panel uchun: Telegram ismi va @username (faqat bor bo'lsa)."""
    name = " ".join(x for x in ((user or {}).get("first_name"), (user or {}).get("last_name")) if x).strip()[:80]
    out = {}
    if name:
        out["display_name"] = name
    if (user or {}).get("username"):
        out["tg_username"] = str(user["username"])[:64]
    return out


def _touch_soon(user: dict, uid: str) -> None:
    """v79: botdagi HAR QANDAY harakat «oxirgi faollik» bo'lib yoziladi (5 daqiqada bir marta, fonda; javobni kutmaydi)."""
    fn = _deps.get("touch")
    try:
        tid = int(user["id"])
    except Exception:
        return
    now = time.time()
    if not fn or now - _touch_at.get(tid, 0.0) < 300:
        return
    _touch_at[tid] = now
    if len(_touch_at) > 20000:
        _touch_at.clear()
    try:
        t = asyncio.get_running_loop().create_task(asyncio.to_thread(fn, uid, _profile_extra(user)))
        _touch_tasks.add(t)
        t.add_done_callback(_touch_tasks.discard)
    except Exception:
        pass


def _activity(user: dict) -> None:
    """v79: har bir xabar / tugma bosish — admin panelda «oxirgi faollik» (5 daqiqada bir marta yoziladi)."""
    if not _deps.get("touch"):
        return
    try:
        tid = int(user["id"])
    except Exception:
        return
    if time.time() - _touch_at.get(tid, 0.0) < 300:
        return
    hit = _uids.get(tid)
    if hit:
        _touch_soon(user, hit[0])
    else:
        try:
            t = asyncio.get_running_loop().create_task(_warm_account(user))      # akkaunt ochiladi -> _touch_soon
            _touch_tasks.add(t)
            t.add_done_callback(_touch_tasks.discard)
        except Exception:
            pass


async def _ensure_uid(user: dict) -> Tuple[str, str]:
    res = await _ensure_uid_inner(user)
    _touch_soon(user, res[0])
    return res


async def _ensure_uid_inner(user: dict) -> Tuple[str, str]:
    """v52: stale-while-revalidate. Har 45 soniyada har bir xabar 2-3 ta Supabase so'rovini (tg_links, auth, user_usage)
    kutib qolardi. Endi kesh eskirgan bo'lsa ham javob darhol beriladi, tekshiruv fonda — Google uzilsa keyingi xabardan ishlaydi."""
    tid = int(user["id"])
    hit = _uids.get(tid)
    if hit:
        ts = _uid_ts.get(tid)
        if ts is None:
            _uid_ts[tid] = time.time()          # to'g'ridan-to'g'ri yozilgan kesh (link) — yangi deb hisoblanadi
            return hit
        age = time.time() - ts
        if age < UID_TTL:
            return hit
        if age < UID_STALE_MAX:
            if tid not in _uid_refreshing:
                _uid_refreshing.add(tid)
                _spawn(_refresh_uid_bg(user))
            return hit
    return await asyncio.to_thread(_ensure_uid_sync, user)


_ulocks: Dict[str, asyncio.Lock] = {}


def _ulock(uid: str) -> asyncio.Lock:
    """v52: sayt (WebSocket), to'lov webhook va bot BIR XIL lock'dan foydalanadi — aks holda to'lov krediti bot yozuvi bilan
    ustma-ust yozilib ketardi (read-modify-write poygasi)."""
    shared = _deps.get("user_lock")
    if shared:
        return shared(str(uid))
    lk = _ulocks.get(uid)
    if lk is None:
        if len(_ulocks) > 3000:                   # v69: only FREE locks are dropped (before: .clear() also dropped held ones)
            for k in [k for k, v in list(_ulocks.items()) if not v.locked()][:1500]:
                _ulocks.pop(k, None)
        lk = _ulocks[uid] = asyncio.Lock()
    return lk


def _usage_now_sync(uid: str, email: str) -> dict:
    return _deps["apply_reset"](_deps["get_usage"](uid, email))


def _page_units(mode: str, usage: Optional[dict] = None) -> int:
    """1 varaq narxi (birlik). usage berilsa — v76: bepul rejimdagi Chuqur narxi kunlik Chuqur limitga moslanadi."""
    if usage is not None:
        try:
            from backend import monitoring as _mon
            return int(_mon.page_units(mode, usage))
        except Exception:
            pass
    return int(_deps["MODES"][mode if mode in _deps["MODES"] else "fast"]["page"])


def _pages_left(usage: dict, mode: str) -> float:
    return _deps["total_credits"](usage) / _page_units(mode, usage)


def _fmt_pages(x: float) -> str:
    if float(x) >= 999999:
        return "∞"
    x = round(float(x), 2)
    return str(int(x)) if x == int(x) else f"{x:.2f}".rstrip("0").rstrip(".")


def _fmt_wait(sec: Any) -> str:
    try:
        sec = int(sec)
    except Exception:
        return ""
    if sec <= 0:
        return ""
    h, m = sec // 3600, (sec % 3600) // 60
    return f"{h} soat {m} daqiqa" if h else f"{m} daqiqa"


async def _balance_info(user: dict) -> Optional[dict]:
    """Bazadan HAR SAFAR yangi o'qiladi (keshlanmaydi) — sayt va bot bir xil raqamni ko'radi."""
    try:
        uid, email = await _ensure_uid(user)
        u = await asyncio.to_thread(_usage_now_sync, uid, email)
        p = _deps["usage_payload"](u)
    except Exception as e:
        _warn("credits", f"kredit o'qish xatosi: {str(e)[:120]}")
        return None
    m = p.get("modes") or {}
    fast, deep = m.get("fast") or {}, m.get("deep") or {}
    until = ""
    return {
        "free": fast.get("free_pages", 0), "paid": fast.get("paid_pages", 0),
        "fast": fast.get("pages_exact", 0), "deep": deep.get("pages_exact", 0),
        "daily": fast.get("free_daily_pages", 0),
        "wait": _fmt_wait(p.get("next_reset_in_seconds")) if p.get("window_started") else "",
        "linked": email != _tg_email(int(user["id"])), "email": email,
        "suspended": bool(p.get("free_suspended")), "plan": p.get("plan", "free"), "until": until, "unlimited": bool(p.get("unlimited")), "ad_free": bool(p.get("ad_free")),
        "deep_ok": bool(p.get("deep_allowed")),
    }


def _mask_email(e: str) -> str:
    a, _, d = (e or "").partition("@")
    return (a[:1] + "***@" + d) if d else "***"


def _balance_block(i: dict) -> str:
    if i.get("unlimited"):
        return "♾ Varaqlar: <b>cheksiz</b>"
    # v66: faqat HOZIRGI balans — kunlik limit alohida ko'rsatilmaydi va alohida hisoblanmaydi
    return f"💎 Varaqlar: <b>{_fmt_pages(float(i['free']) + float(i['paid']))}</b>"


def _welcome_text(name: str, info: Optional[dict] = None) -> str:
    """v78: 2–3 qator — salom, akkaunt tayyor (balans bilan), nima qilish kerak. Hech qanday «ulang» ogohlantirishi yo'q."""
    hello = f"👋 <b>Salom, {esc(name)}!</b>" if name else "👋 <b>Salom!</b>"
    bal = f"\n✅ Akkauntingiz tayyor · {_balance_block(info)}" if info else ""
    return f"{hello}{bal}\nMavzuni yozing — AI taqdimot tayyorlaydi 👇"


async def _credits_text(user: dict) -> str:
    i = await _balance_info(user)
    if not i:
        return "⚠️ Hozir balansni o'qib bo'lmadi. Birozdan keyin qayta urinib ko'ring."
    # v121: the balance screen shows WHERE the pages come from: the free pages renew every 24 h (the balance can go up
    # by itself — before nothing said so), the paid ones stay until used
    parts = ""
    if not i.get("unlimited"):
        daily = float(i.get("daily") or 0)
        if i.get("suspended"):           # v76: while paid pages are left the free ones wait; they open when paid run out
            free = f"\n🎁 Bepul: pullik varaqlar tugashi bilan <b>{_fmt_pages(daily)}</b> ta ochiladi" if daily else ""
        else:
            free = (f"\n🎁 Bepul: <b>{_fmt_pages(float(i['free']))}</b>"
                    + (f" (har 24 soatda {_fmt_pages(daily)} tagacha yangilanadi" + (f", keyingisi {i['wait']} dan keyin" if i.get("wait") else "") + ")" if daily else ""))
        parts = free + f"\n💳 Pullik: <b>{_fmt_pages(float(i['paid']))}</b> (tugamaguncha turadi)"
    return f"💳 <b>Balans</b>\n{_balance_block(i)}{parts}\n\n<i>1 slayd = 1 varaq</i>"


# ----------------------------------------------------------------------------------------------
# Supabase: faqat MA'LUMOT (qisqa slayd JSON, ulanish). Fayllar (PPTX/PDF/HTML) HECH QACHON saqlanmaydi.
# Jadvallar: SUPABASE_SCHEMA.sql. Jadval yo'q bo'lsa bot baribir ishlaydi (faqat RAM, restartda tarix yo'qoladi).
# ----------------------------------------------------------------------------------------------
LINK_TTL = 1800          # 30 min: a new user may need to create a Google account, a sleeping server needs time to wake


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _sign(p: str) -> str:
    return hmac.new(SECRET.encode(), p.encode(), hashlib.sha256).hexdigest()[:20]


def _make_token(kind: str, a: int, b: int, ttl: int) -> str:
    p = f"{kind}.{int(a)}.{int(b)}.{int(time.time()) + int(ttl)}"
    return f"{p}.{_sign(p)}"


def _check_token(kind: str, tok: str) -> Optional[Tuple[int, int]]:
    try:
        k, a, b, exp, sig = str(tok or "").split(".")
        if k != kind or not hmac.compare_digest(sig, _sign(f"{k}.{a}.{b}.{exp}")) or int(exp) < time.time():
            return None
        return int(a), int(b)
    except Exception:
        return None


def _db_warn(e: Exception) -> None:
    _warn("db", f"Supabase jadval xatosi (SUPABASE_SCHEMA.sql ishga tushirilganmi?): {str(e)[:120]}")


# ----------------------------------------------------------------------------------------------
# Sayt akkaunti (Google) <-> Telegram ulash (bir martalik kod orqali). Bir xil balans uchun.
# ----------------------------------------------------------------------------------------------
_BOT_USER = ""


async def _bot_username() -> str:
    global _BOT_USER
    if not _BOT_USER:
        me = await tg("getMe")
        if isinstance(me, dict):
            _BOT_USER = str(me.get("username") or "")
    return _BOT_USER


def _link_code_sync(user_id: str, email: str) -> str:
    sb = _sb()
    alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
    code = "".join(secrets.choice(alphabet) for _ in range(8))
    sb.table("tg_link_codes").delete().eq("user_id", user_id).execute()
    sb.table("tg_link_codes").insert({
        "code": code, "user_id": user_id, "email": email,
        "expires_at": (datetime.now(timezone.utc) + timedelta(seconds=LINK_TTL)).isoformat(),
    }).execute()
    return code


def _link_consume_sync(user: dict, code: str) -> dict:
    """Kodni ATOMIK ishlatadi: DELETE ... RETURNING — bir kodni faqat bitta so'rov oladi (ikki marta ishlatib bo'lmaydi).
    Natija: {"ok": True, "tid", "user_id", "email"} yoki {"error": ...}. Ulashning o'zi — async _link_apply()."""
    sb = _sb()
    if not sb:
        return {"error": "db"}
    tid = int(user["id"])
    code = re.sub(r"[^A-Za-z0-9]", "", code or "").upper()[:16]
    if not code:
        return {"error": "bad_code"}
    try:
        res = sb.table("tg_link_codes").delete().eq("code", code).execute()     # bir martalik
    except Exception as e:
        _db_warn(e)
        return {"error": "db"}
    if not res.data:
        return {"error": "bad_code"}
    row = res.data[0]
    try:
        exp = datetime.fromisoformat(str(row["expires_at"]).replace("Z", "+00:00"))
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        expired = exp < datetime.now(timezone.utc)
    except Exception:
        expired = True
    if expired:
        return {"error": "bad_code"}
    return {"ok": True, "tid": tid, "user_id": str(row["user_id"]), "email": str(row["email"]),
            "code": code, "expires_at": str(row["expires_at"])}


def _link_code_restore_sync(res: dict) -> None:
    """v69: the code was used but linking failed (DB hiccup) — put it back so the SAME button works again."""
    try:
        _sb().table("tg_link_codes").insert({"code": res["code"], "user_id": res["user_id"], "email": res["email"],
                                              "expires_at": res["expires_at"]}).execute()
    except Exception as e:
        _db_warn(e)


def _tg_src_uid_sync(tid: int, uid: str) -> Optional[str]:
    """Botda yaratilgan tg<ID>@t.me akkaunti (sayt akkauntidan boshqa bo'lsa) — pullik varaqlar shu yerdan ko'chadi."""
    sb = _sb()
    if not sb:
        return None
    q = sb.table("user_usage").select("user_id").eq("email", _tg_email(tid)).limit(1).execute()
    if q.data and str(q.data[0]["user_id"]) != uid:
        return str(q.data[0]["user_id"])
    return None


def _move_paid_sync(src_uid: str, uid: str, email: str, tid: int) -> int:
    """Pullik varaqlarni (BIRLIK) src -> dst ko'chiradi. Avval SQL funksiyasi (bitta tranzaksiya, atomik);
    funksiya bazada yo'q bo'lsa — zaxira yo'l (chaqiruvchi ikkala foydalanuvchi lock'ini ushlab turadi)."""
    sb = _sb()
    _deps["get_usage"](uid, email)                     # qabul qiluvchi qatori bazada bo'lsin
    try:
        r = sb.rpc("transfer_paid_credits", {"p_from": src_uid, "p_to": uid}).execute()
        d = r.data[0] if isinstance(r.data, list) and r.data else r.data
        moved = int((d or {}).get("moved") or 0) if isinstance(d, dict) else int(d or 0)
        if moved > 0:
            src = _deps["apply_reset"](_deps["get_usage"](src_uid, _tg_email(tid)))
            dst = _deps["apply_reset"](_deps["get_usage"](uid, email))
            try:
                _deps["ledger_log"](uid, "tg_link_in", moved, dst, 0, {"from": src_uid})
                _deps["ledger_log"](src_uid, "tg_link_out", -moved, src, 0, {"to": uid})
            except Exception:
                pass
        return moved
    except Exception as e:
        msg = str(e).lower()
        if "transfer_paid_credits" not in msg and "pgrst202" not in msg and "could not find" not in msg:
            raise
    # Zaxira: SQL funksiyasi yo'q (SUPABASE_SCHEMA.sql yangilanmagan)
    src = _deps["apply_reset"](_deps["get_usage"](src_uid, _tg_email(tid)))
    paid = int(src.get("paid_credits") or 0)
    if paid <= 0:
        return 0
    dst = _deps["apply_reset"](_deps["get_usage"](uid, email))
    dst["paid_credits"] = int(dst.get("paid_credits") or 0) + paid
    if _deps["save_usage"](uid, dst, 0) is False:
        raise RuntimeError("dst_save_failed")
    src["paid_credits"] = 0
    if _deps["save_usage"](src_uid, src, 0) is False:
        dst["paid_credits"] = int(dst["paid_credits"]) - paid           # qaytarish: varaq ikki akkauntda qolmasin
        _deps["save_usage"](uid, dst, 0)
        raise RuntimeError("src_save_failed")
    try:
        _deps["ledger_log"](uid, "tg_link_in", paid, dst, 0, {"from": src_uid})
        _deps["ledger_log"](src_uid, "tg_link_out", -paid, src, 0, {"to": uid})
    except Exception:
        pass
    return paid


def _link_rows_sync(tid: int, uid: str, email: str) -> bool:
    sb = _sb()
    try:
        sb.table("tg_links").delete().eq("tg_id", tid).execute()
        sb.table("tg_links").delete().eq("user_id", uid).execute()
        sb.table("tg_links").insert({"tg_id": tid, "user_id": uid, "email": email}).execute()
    except Exception as e:
        _db_warn(e)
        return False
    _uids[tid] = (uid, email)
    return True


async def _link_apply(tid: int, uid: str, email: str) -> dict:
    """Telegram ID ni sayt akkauntiga bog'laydi (kod orqali ham, havola orqali ham shu yerga keladi).
    Oldin botda sotib olingan PULLIK varaqlar tg<ID>@t.me akkauntidan sayt akkauntiga ko'chiriladi.
    (Bepul kunlik varaqlar ko'chirilmaydi — ikki akkaunt orqali ko'paytirib bo'lmasin.)
    Ikkala akkauntning lock'i (sayt/bot/webhook bilan umumiy) ushlanadi — to'lov yoki slayd yechish bilan poyga bo'lmaydi."""
    if not _sb():
        return {"error": "db"}
    moved = 0
    try:
        src_uid = await asyncio.to_thread(_tg_src_uid_sync, tid, uid)
        if src_uid:
            a, b = sorted([src_uid, uid])
            async with _ulock(a):
                async with _ulock(b):
                    moved = await asyncio.to_thread(_move_paid_sync, src_uid, uid, email, tid)
    except Exception as e:
        # v111: the pages could not be moved -> NO link. Before, the link was made anyway: the bot then used the site
        # account and the pages bought in the bot stayed on the Telegram account, unseen («pulim yo'qoldi»).
        # The user presses the same button again (the code is given back by _do_link).
        _warn("link-move", f"pullik varaqlarni ko'chirib bo'lmadi: {str(e)[:120]}")
        return {"error": "db"}
    if not await asyncio.to_thread(_link_rows_sync, tid, uid, email):
        return {"error": "db"}
    pages = 0.0
    try:
        pages = moved / _page_units("fast")
    except Exception:
        pass
    return {"ok": True, "email": email, "moved_pages": pages}


def _unlink_sync(tid: int) -> bool:
    sb = _sb()
    if not sb:
        return False
    try:
        sb.table("tg_links").delete().eq("tg_id", int(tid)).execute()
        _uids.pop(int(tid), None)
        _uid_ts.pop(int(tid), None)
        return True
    except Exception as e:
        _db_warn(e)
        return False


def _move_paid_between_sync(src_uid: str, src_email: str, dst_uid: str, dst_email: str) -> int:
    """v112: all PAID pages src -> dst (unlink with «varaqlar Telegram'ga o'tsin»). The SQL function first (one
    transaction); without it the same safe two-step way as _move_paid_sync (the caller holds both locks)."""
    sb = _sb()
    _deps["get_usage"](dst_uid, dst_email)
    try:
        r = sb.rpc("transfer_paid_credits", {"p_from": src_uid, "p_to": dst_uid}).execute()
        d = r.data[0] if isinstance(r.data, list) and r.data else r.data
        moved = int((d or {}).get("moved") or 0) if isinstance(d, dict) else int(d or 0)
        if moved > 0:
            try:
                _deps["ledger_log"](dst_uid, "tg_unlink_in", moved, _deps["get_usage"](dst_uid, dst_email), 0, {"from": src_uid})
                _deps["ledger_log"](src_uid, "tg_unlink_out", -moved, _deps["get_usage"](src_uid, src_email), 0, {"to": dst_uid})
            except Exception:
                pass
        return moved
    except Exception as e:
        msg = str(e).lower()
        if "transfer_paid_credits" not in msg and "pgrst202" not in msg and "could not find" not in msg:
            raise
    src = _deps["apply_reset"](_deps["get_usage"](src_uid, src_email))
    paid = int(src.get("paid_credits") or 0)
    if paid <= 0:
        return 0
    dst = _deps["apply_reset"](_deps["get_usage"](dst_uid, dst_email))
    dst["paid_credits"] = int(dst.get("paid_credits") or 0) + paid
    if _deps["save_usage"](dst_uid, dst, 0) is False:
        raise RuntimeError("dst_save_failed")
    src["paid_credits"] = 0
    if _deps["save_usage"](src_uid, src, 0) is False:
        dst["paid_credits"] = int(dst["paid_credits"]) - paid
        _deps["save_usage"](dst_uid, dst, 0)
        raise RuntimeError("src_save_failed")
    try:
        _deps["ledger_log"](dst_uid, "tg_unlink_in", paid, dst, 0, {"from": src_uid})
        _deps["ledger_log"](src_uid, "tg_unlink_out", -paid, src, 0, {"to": dst_uid})
    except Exception:
        pass
    return paid


async def _unlink_keep(tid: int, user: dict, to_tg: bool) -> Tuple[bool, Optional[float]]:
    """v112: unlink; the user chooses where the PAID pages stay: the Google account (default) or the bot's own
    Telegram account. -> (unlinked, pages moved to Telegram | None when the move failed — they stay on Google)."""
    linked = await asyncio.to_thread(_linked_sync, tid)
    if not await asyncio.to_thread(_unlink_sync, tid):
        return False, 0.0
    if not to_tg or not linked:
        return True, 0.0
    g_uid, g_email = linked
    try:
        t_uid, t_email = await asyncio.to_thread(_ensure_uid_sync, {"id": int(tid), "first_name": user.get("first_name") or ""})
        if not t_uid or t_uid == g_uid:
            return True, None
        a, b = sorted([g_uid, t_uid])
        async with _ulock(a):
            async with _ulock(b):
                moved = await asyncio.to_thread(_move_paid_between_sync, g_uid, g_email, t_uid, t_email)
        return True, moved / _page_units("fast")
    except Exception as e:
        _warn("unlink-move", f"varaqlarni Telegram'ga o'tkazib bo'lmadi: {str(e)[:120]}")
        return True, None


def unlinked_text(to_tg: bool, moved: Optional[float]) -> str:
    if not to_tg:
        return UNLINKED_TEXT
    if moved is None:
        return ("🔌 Sayt akkauntingiz (Google) bu Telegram'dan <b>uzildi</b>.\n"
                "⚠️ Varaqlarni Telegram'ga o'tkazib bo'lmadi — ular Google akkauntingizda qoldi (yo'qolmadi).\n"
                "Qayta ulash: «⚙️ Sozlamalar» → «Google akkauntni ulash».")
    got = f"💎 {_fmt_pages(moved)} pullik varaq Telegram akkauntingizga o'tkazildi.\n" if moved else "Google akkauntda pullik varaq yo'q edi.\n"
    return ("🔌 Sayt akkauntingiz (Google) bu Telegram'dan <b>uzildi</b>.\n" + got +
            "Bot endi alohida Telegram akkauntida ishlaydi.\nQayta ulash: «⚙️ Sozlamalar» → «Google akkauntni ulash».")


UNLINK_ASK = ("🔓 <b>Google akkaunt uzilsinmi?</b>\n"
              "Pullik varaqlaringiz qayerda qolsin?\n"
              "• <b>Google'da</b> — saytda Google bilan kirib ishlatasiz.\n"
              "• <b>Telegram'da</b> — botda ishlatasiz.\n"
              "<i>Kunlik bepul varaqlar ikkalasida ham alohida beriladi.</i>")


def kb_unlink_ask() -> dict:
    return {"inline_keyboard": [[_btn("💎 Google'da qolsin", "unl_yes")], [_btn("💎 Telegram'ga o'tsin", "unl_tg")],
                                [_btn("↩️ Yo'q, uzmayman", "unl_no")]]}


def _tg_for_uid_sync(user_id: str) -> Optional[Tuple[int, str]]:
    sb = _sb()
    if not sb:
        return None
    email = ""
    r = sb.table("user_usage").select("email").eq("user_id", user_id).limit(1).execute()
    if r.data:
        email = str(r.data[0].get("email") or "")
    l = sb.table("tg_links").select("tg_id").eq("user_id", user_id).limit(1).execute()
    if l.data:
        return int(l.data[0]["tg_id"]), email
    m = re.match(r"^tg(\d+)@t\.me$", email)
    return (int(m.group(1)), email) if m else None


async def notify_purchase(user_id: str, pages: int, refund: bool = False, kind: str = "pack") -> None:
    """main.py to'lov webhook'idan: balans/reja bazada yangilangan — foydalanuvchiga darhol xabar."""
    if not ENABLED:
        return
    try:
        hit = await asyncio.to_thread(_tg_for_uid_sync, user_id)
        if not hit:
            return
        tid, email = hit
        usage = await asyncio.to_thread(_usage_now_sync, user_id, email)
        left = _pages_left(usage, "fast")
        head = f"↩️ To'lov qaytarildi: <b>−{pages}</b> varaq." if refund else f"✅ To'lov qabul qilindi: <b>+{pages}</b> varaq!"
        await _send(tid, f"{head}\n💳 Balansingiz: <b>{_fmt_pages(left)}</b> varaq", kb_main())
    except Exception as e:
        _warn("notify", f"to'lov xabari yuborilmadi: {str(e)[:100]}")


async def notify_user(user_id: str, text: str) -> None:
    """Admin amali (Pro berildi, varaq qo'shildi...) haqida foydalanuvchiga xabar (HTML)."""
    if not ENABLED:
        return
    try:
        hit = await asyncio.to_thread(_tg_for_uid_sync, str(user_id))
        if hit:
            await _send(hit[0], text, kb_main())
    except Exception as e:
        _warn("notify-user", f"xabar yuborilmadi: {str(e)[:100]}")


async def admin_send(tid: int, text: str) -> bool:
    """Ommaviy xabar (admin paneldan): oddiy matn (HTML belgilar escape qilinadi)."""
    if not ENABLED:
        return False
    r = await tg("sendMessage", chat_id=int(tid), text=esc(text)[:4000], disable_web_page_preview=True)
    return bool(r)


# ----------------------------------------------------------------------------------------------
# v70: Yordam (Support) — foydalanuvchi botdan ham adminga yozadi; admin botda ko'radi va javob beradi
# (backend/support.py; sayt: ⚙️ Sozlamalar → 💬 Yordam, sayt admin paneli: 💬 Yordam)
# ----------------------------------------------------------------------------------------------
SUP_BTN = "💬 Adminga yozish (Support)"


def _support():
    from backend import support
    return support


def _sup_when(v: Any) -> str:
    v = str(v or "")
    return v[5:16].replace("T", " ") if len(v) >= 16 else v


def _sup_cb(prefix: str, uid: str) -> Optional[str]:
    d = f"{prefix}{uid}"
    return d if len(d.encode()) <= 64 else None          # Telegram callback_data chegarasi


def _sup_author(user: dict) -> str:
    name = " ".join(x for x in (user.get("first_name"), user.get("last_name")) if x).strip()
    if not name and user.get("username"):
        name = "@" + str(user["username"])
    return name[:60] or f"tg{user.get('id')}"


async def _sup_who(uid: str, email: str = "", fallback: str = "") -> str:
    """v83: «Ali Valiyev · @ali · TG 12345 · ali@gmail.com» — the admin sees WHO wrote (before: only an id / tg…@t.me)."""
    adm = _deps.get("admin")
    line = ""
    try:
        if adm and hasattr(adm, "user_profiles"):
            p = (await asyncio.to_thread(adm.user_profiles, [str(uid)])).get(str(uid))
            line = adm.profile_line(p, "")
    except Exception as e:
        _warn("support-who", str(e)[:100])
    if not line:
        tech = bool(re.match(r"(?i)^tg\d+@t\.me$", email or ""))
        line = " · ".join(x for x in (fallback, "" if tech else email) if x) or email or uid
    return line


async def support_notify_admins(uid: str, email: str, body: str, source: str = "site", msg_no: Any = None,
                                copy_from: Optional[Tuple[int, int]] = None, author: str = "") -> None:
    """Yangi xabar haqida har bir Telegram adminga: kim yozgani, murojaat raqami, matn + «Javob yozish» tugmasi.
    copy_from=(chat_id, message_id): the user's photo / video / voice is copied under the text."""
    adm = _deps.get("admin")
    if not ENABLED or not adm:
        return
    src = "Telegram bot" if source == "tg" else "sayt"
    who = await _sup_who(uid, email, author)
    no = f" №{msg_no}" if msg_no is not None else ""
    text = (f"💬 <b>Yangi yordam xabari{no}</b> ({src})\n👤 {esc(who)}\n\n{esc(str(body)[:1500])}")
    row = [b for b in (_sup_cb("a:spr:", uid), _sup_cb("a:spt:", uid)) if b]
    kb = {"inline_keyboard": [[_btn("✍️ Javob yozish", row[0]), _btn("📂 Yozishma", row[1])]]} if len(row) == 2 else None
    for tid in adm.admin_tg_ids():
        try:
            await _send(int(tid), text, kb)
            if copy_from:
                await tg("copyMessage", chat_id=int(tid), from_chat_id=int(copy_from[0]), message_id=int(copy_from[1]))
        except Exception as e:
            _warn("support-admin", f"adminga yuborilmadi: {str(e)[:100]}")


async def support_notify_reply(uid: str, body: str) -> None:
    """Admin javobi foydalanuvchining Telegramiga (bot yoki ulangan akkaunt bo'lsa)."""
    if not ENABLED:
        return
    try:
        hit = await asyncio.to_thread(_tg_for_uid_sync, str(uid))
        if hit:
            await _send(hit[0], f"💬 <b>Admin javobi:</b>\n\n{esc(str(body)[:3500])}",
                        {"inline_keyboard": [[_btn("✍️ Javob yozish", "sup")]]})
    except Exception as e:
        _warn("support-reply", f"javob yuborilmadi: {str(e)[:100]}")


def _sup_thread_text(msgs: list, me: str = "👤 Siz", limit: int = 3300) -> str:
    out: List[str] = []
    for m in reversed(msgs or []):
        who = "🛡 Admin" if m.get("from_admin") else me
        line = f"<b>{who}</b> · <i>{esc(_sup_when(m.get('created_at')))}</i>\n{esc(m.get('body') or '')}"
        if sum(len(x) for x in out) + len(line) > limit:
            break
        out.append(line)
    return "\n\n".join(reversed(out))


async def _support_open(cid: int, user: dict, mid: Optional[int] = None, back: str = "") -> None:
    """v114: opened from «Sozlamalar» / «Bot haqida» (back = set | about) — the same message changes and
    «⬅️ Orqaga» returns there (before: a new message, then «Bekor qilindi.» and the user was stuck without a menu)."""
    st = _state(cid)
    try:
        uid, _email = await _ensure_uid(user)
        th = await asyncio.to_thread(_support().user_thread, uid, True, 6)
        hist = _sup_thread_text(th.get("messages") or [], limit=2200)
    except Exception as e:
        _warn("support-open", str(e)[:120])
        hist = ""
    st["sup_await"] = True
    text = ("💬 <b>Adminga yozish</b>\nSavol, taklif yoki muammoni bitta xabarda yozib yuboring — admin javob beradi. "
            "Matn, rasm (skrinshot), video, ovozli xabar yoki fayl yuborishingiz mumkin. Javob shu yerga keladi.")
    if hist:
        text += "\n\n<b>Oxirgi xabarlar:</b>\n\n" + hist
    if back:
        await _screen(cid, mid, text, {"inline_keyboard": [[_btn(BACK_BTN, "sup_x:" + back)]]})
    else:
        await _send(cid, text, {"inline_keyboard": [[_btn("✖️ Bekor qilish", "sup_x")]]})


_SUP_MEDIA_KEYS = ("photo", "video", "voice", "audio", "video_note", "animation", "sticker", "document")


def _support_media(msg: dict) -> Optional[Tuple[str, str, str, str]]:
    """v83: (kind, caption, file_name, file_id) of a photo / video / voice / file / sticker message, or None.
    v115: + the Telegram file id, so the admin panel can show / play the file."""
    for k in _SUP_MEDIA_KEYS:                      # «animation» before «document» (a GIF has both keys)
        v = msg.get(k)
        if v:
            name = str(v.get("file_name") or "") if isinstance(v, dict) else ""
            last = v[-1] if isinstance(v, list) and v else v          # photo: sizes, the biggest is last
            fid = str(last.get("file_id") or "") if isinstance(last, dict) else ""
            return k, str(msg.get("caption") or ""), name, fid
    return None


async def _support_take(cid: int, user: dict, text: str, media: Optional[Tuple[str, str, str]] = None,
                        msg_id: Optional[int] = None) -> None:
    st = _state(cid)
    sp = _support()
    try:
        uid, email = await _ensure_uid(user)
        if media:
            text = sp.media_body(*media)
        saved = await asyncio.to_thread(sp.user_send, uid, email, _sup_author(user), text, "tg", False)
        no = saved.get("id") if isinstance(saved, dict) else None
        _spawn(support_notify_admins(uid, email, text, "tg", no,
                                     (cid, msg_id) if media and msg_id else None, _sup_author(user)))
    except sp.SupportError as e:
        if e.code != 400:
            st.pop("sup_await", None)
        await _send(cid, f"⚠️ {esc(e.msg)}", {"inline_keyboard": [[_btn("✖️ Bekor qilish", "sup_x")]]} if e.code == 400 else None)
        return
    except Exception as e:
        st.pop("sup_await", None)
        _warn("support-send", str(e)[:120])
        await _send(cid, "⚙️ Hozir yuborib bo'lmadi. Keyinroq urinib ko'ring.")
        return
    st.pop("sup_await", None)
    no_txt = f" <b>№{no}</b>" if no is not None else ""
    await _send(cid, f"✅ Murojaatingiz{no_txt} adminga yuborildi. Javob shu yerga keladi.",
                {"inline_keyboard": [[_btn("✍️ Yana yozish", "sup")], [_btn("🏠 Bosh menyu", "home")]]})


def _sup_admin_api(name: str):
    """v83: admin_core.support_*_full (with the writer's profile); plain support.admin_* if it is missing."""
    adm = _deps.get("admin")
    fn = getattr(adm, name + "_full", None) if adm else None
    return fn or getattr(_support(), {"support_list": "admin_list", "support_thread": "admin_thread"}[name])


async def _admin_support(cid: int, mid: Optional[int]) -> None:
    sp = _support()
    try:
        r = await asyncio.to_thread(_sup_admin_api("support_list"), 12)
    except sp.SupportError as e:
        await _show(cid, mid, f"⚠️ {esc(e.msg)}", _akb([_HOME]))
        return
    th = r.get("threads") or []
    if not th:
        await _show(cid, mid, "💬 <b>Yordam</b>\n\nHali xabar yo'q.", _akb([_HOME]))
        return
    lines, rows = [], []
    for t in th:
        who = t.get("who") or t.get("email") or t.get("author") or t.get("user_id")
        mark = f"🔴 {t['unread']} · " if t.get("unread") else ""
        pre = "↩️ " if t.get("last_from_admin") else ""
        lines.append(f"{mark}<b>{esc(who)}</b> · <i>{esc(_sup_when(t.get('last_at')))}</i>\n{pre}{esc(str(t.get('last_body') or '')[:90])}")
        cbd = _sup_cb("a:spt:", str(t.get("user_id")))
        if cbd:
            rows.append([_btn((f"🔴{t['unread']} " if t.get("unread") else "") + str(who)[:40], cbd)])
    text = f"💬 <b>Yordam</b> · o'qilmagan: <b>{int(r.get('unread_total') or 0)}</b>\n\n" + "\n\n".join(lines)
    await _show(cid, mid, text[:3900], _akb(rows + [[_btn("🔄 Yangilash", "a:sup")], _HOME]))


async def _admin_support_thread(cid: int, mid: Optional[int], uid: str, note: str = "") -> None:
    sp = _support()
    try:
        r = await asyncio.to_thread(_sup_admin_api("support_thread"), uid)
    except sp.SupportError as e:
        await _show(cid, mid, f"⚠️ {esc(e.msg)}", _akb([[_btn("⬅️ Ro'yxat", "a:sup")], _HOME]))
        return
    body = _sup_thread_text(r.get("messages") or [], me="👤 Foydalanuvchi") or "Bo'sh"
    text = (note + "\n\n" if note else "") + f"💬 <b>{esc(r.get('who') or r.get('email') or uid)}</b>\n\n{body}"
    rows = []
    cbd = _sup_cb("a:spr:", uid)
    if cbd:
        rows.append([_btn("✍️ Javob yozish", cbd)])
    dbd = _sup_cb("a:spd:", uid)
    if dbd:
        rows.append([_btn("🗑 Yozishmani o'chirish", dbd)])
    rows += [[_btn("⬅️ Ro'yxat", "a:sup")], _HOME]
    await _show(cid, mid, text[:3990], _akb(rows))


# ----------------------------------------------------------------------------------------------
# Admin: «admin» deb yozilsa — FAQAT tasdiqlangan admin (Telegram ID + ulangan Google email) ga panel ochiladi
# ----------------------------------------------------------------------------------------------
def _is_admin(user: dict) -> bool:
    adm = _deps.get("admin")
    return bool(adm and adm.is_tg_admin((user or {}).get("id")))


# ----------------------------------------------------------------------------------------------
# Admin: «admin» yoki /admin — FAQAT ADMIN_TG_IDS dagi Telegram ID ga ochiladi. Boshqalarga: «Bunday buyruq mavjud emas».
# Foydalanuvchi ID / email / UUID bo'yicha topiladi. Hammasi bazada (Supabase) saqlanadi va jurnalga yoziladi.
# ----------------------------------------------------------------------------------------------
ADMIN_CMDS = {"/give", "/take", "/unlimited", "/reset", "/block", "/unblock", "/user", "/merge"}
ADMIN_HELP = (
    "🛡 <b>Admin</b>\n"
    "<code>/give ID 50</code> — varaq qo'shish\n"
    "<code>/take ID 20</code> — varaq ayirish (balansning o'zidan)\n"
    "<code>/merge email</code> — o'chirilgan eski akkaunt qoldiqlarini tozalash (<code>/merge all</code> — hammasi)\n"
    "<code>/unlimited ID</code> — cheksiz qilish (<code>/unlimited ID off</code> — olib tashlash)\n"
    "<code>/reset ID</code> — varaqlarni 0 qilish, cheksizni olib tashlash\n"
    "<code>/block ID</code> · <code>/unblock ID</code>\n"
    "<code>/user ID</code> — foydalanuvchi holati\n\n"
    "<i>ID — Telegram ID, email yoki UUID. Telegram ID ni foydalanuvchi /id orqali biladi.</i>"
)


def _dupes_warning(row: dict) -> str:
    """Bir email bilan bir nechta akkaunt bo'lsa — qaysi biri tanlanganini va boshqalarini ko'rsatadi."""
    d = row.get("_dupes") or []
    if not d:
        return ""
    lines = [f"\n\n⚠️ Bu email bilan <b>{len(d) + 1}</b> ta akkaunt bor. Tanlandi: <code>{esc(str(row.get('user_id')))}</code> "
             "(Telegram'ga ulangan / oxirgi faol)."]
    for b in d[:4]:
        bal = "♾" if b.get("unlimited") else _fmt_pages(float(b.get("free_pages") or 0) + float(b.get("paid_pages") or 0))
        lines.append(f"• <code>{esc(str(b.get('user_id')))}</code> — {bal} varaq")
    lines.append(f"Tozalash: <code>/merge {esc(str(row.get('email') or ''))}</code>")
    return "\n".join(lines)


def _user_line(b: dict) -> str:
    who = b.get("label") or b.get("email") or ""          # v79: Telegram akkauntida — ism / @username
    if b.get("tg_id"):
        who += f" · TG {b['tg_id']}"
    bal = "♾ cheksiz" if b.get("unlimited") else f"{_fmt_pages(float(b.get('free_pages') or 0) + float(b.get('paid_pages') or 0))} varaq"
    return f"👤 {esc(who)}\n💎 {bal}" + (" · ⛔ bloklangan" if b.get("blocked") else "")


async def _admin_command(cid: int, user: dict, cmd: str, arg: str) -> None:
    adm = _deps.get("admin")
    if not adm or not adm.is_tg_admin(user.get("id")):
        await _send(cid, "Bunday buyruq mavjud emas.")            # oddiy foydalanuvchiga hech narsa oshkor bo'lmaydi
        return
    if cmd == "/admin":
        await _admin_home(cid)
        return
    parts = arg.split()
    if not parts:
        await _admin_home(cid)
        return
    actor = f"tg:{int(user['id'])}"
    target = parts[0]
    if cmd == "/merge":
        try:
            if target.lower() == "all":
                r = await asyncio.to_thread(adm.merge_all_duplicates, actor)
                txt = f"✅ Tozalandi: <b>{r['emails']}</b> email, <b>{r['merged']}</b> ta o'chirilgan akkaunt qoldig'i."
                if r["errors"]:
                    txt += "\n⚠️ " + "\n⚠️ ".join(esc(x) for x in r["errors"][:10])
                await _send(cid, txt)
                return
            r = await asyncio.to_thread(adm.merge_email_accounts, actor, target)
            if not r.get("merged"):
                await _send(cid, "ℹ️ Birlashtiradigan eski akkaunt yo'q." + (
                    f"\n⚠️ Auth'da faol boshqa akkauntlar: {', '.join(r['alive_others'])}" if r.get("alive_others") else ""))
                return
            b = await asyncio.to_thread(adm.user_brief, r["target"])
            await _send(cid, f"✅ {r['merged']} ta o'chirilgan akkaunt qoldig'i tozalandi\n{_user_line(b)}")
        except adm.AdminError as e:
            await _send(cid, f"⚠️ {esc(e.msg)}")
        return
    try:
        row = await asyncio.to_thread(adm.resolve_target, target)
        uid = str(row["user_id"])
        body: Dict[str, Any] = {"user_id": uid}
        if cmd in ("/give", "/take"):
            if len(parts) < 2:
                await _send(cid, f"Misol: <code>{cmd} {esc(target)} 50</code>")
                return
            n = abs(float(parts[1].replace(",", ".")))
            body.update(action="add_credits", pages=n if cmd == "/give" else -n)
        elif cmd == "/unlimited":
            body.update(action="unlimited", value=not (len(parts) > 1 and parts[1].lower() in ("off", "0", "yoq", "yo'q", "no")))
        elif cmd in ("/block", "/unblock"):
            body.update(action="block", value=cmd == "/block")
        elif cmd == "/reset":
            await asyncio.to_thread(adm.user_action, actor, {"user_id": uid, "action": "set_credits", "free_pages": 0, "paid_pages": 0})
            body.update(action="unlimited", value=False)
        elif cmd == "/user":
            b = (await asyncio.to_thread(adm.user_brief, uid))
            await _send(cid, _user_line(b) + _dupes_warning(row))
            return
        res = await asyncio.to_thread(adm.user_action, actor, body)
        await _send(cid, f"✅ {esc(res.get('note') or 'Bajarildi')}\n{_user_line(res['user'])}" + _dupes_warning(row))
    except adm.AdminError as e:
        await _send(cid, f"⚠️ {esc(e.msg)}")
    except ValueError:
        await _send(cid, "⚠️ Son noto'g'ri. Misol: <code>/give 123456789 50</code>")
    except Exception as e:
        _warn("admin", f"admin amali xatosi: {type(e).__name__}: {str(e)[:120]}")
        await _send(cid, "⚠️ Bajarib bo'lmadi. Keyinroq urinib ko'ring.")


# ----------------------------------------------------------------------------------------------
# ADMIN PANEL — to'liq TUGMALAR bilan, botning ichida (havola kerak emas).
# «admin» yoki /admin yozing: Statistika · Foydalanuvchi · Reklamalar · Xabar yuborish · Reklama sozlamalari.
# Faqat ADMIN_TG_IDS dagi Telegram ID ishlaydi; boshqalarga hech narsa ko'rinmaydi.
# ----------------------------------------------------------------------------------------------
AD_BTN_TEXTS = ["Batafsil", "Ochish", "Ko'rish", "Sotib olish", "Yozilish"]
AD_HOURS = [1, 3, 6, 12, 24, 48, 72, 168]


def _akb(rows: list) -> dict:
    return {"inline_keyboard": rows}


_HOME = [_btn("🏠 Admin menyu", "a:home")]


async def _show(cid: int, mid: Optional[int], text: str, kb: Optional[dict] = None) -> None:
    """Xabarni tahrirlaydi (iloji bo'lsa), bo'lmasa yangisini yuboradi."""
    if mid:
        r = await tg("editMessageText", chat_id=cid, message_id=mid, text=text[:4000], parse_mode="HTML",
                     disable_web_page_preview=True, reply_markup=kb or {"inline_keyboard": []})
        if r:
            return
    await _send(cid, text, kb)


def _adm(user: dict):
    a = _deps.get("admin")
    return a if (a and a.is_tg_admin((user or {}).get("id"))) else None


def _hours_text(h: float) -> str:
    h = float(h)
    if h < 24:
        return f"{int(h) if h == int(h) else h} soat"
    d = h / 24.0
    return f"{int(d) if d == int(d) else round(d, 1)} kun"


def _left_text(ends_at: Any) -> str:
    try:
        d = datetime.fromisoformat(str(ends_at).replace("Z", "+00:00"))
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        sec = (d - datetime.now(timezone.utc)).total_seconds()
    except Exception:
        return "muddatsiz"
    if sec <= 0:
        return "⌛ tugagan"
    h = sec / 3600
    return f"{int(h)} soat qoldi" if h >= 1 else f"{max(1, int(sec // 60))} daqiqa qoldi"


async def _admin_home(cid: int, mid: Optional[int] = None) -> None:
    try:
        n = await asyncio.to_thread(_support().admin_unread_count)
    except Exception:
        n = 0
    _state(cid).pop("adm", None)
    _adm_disk_clear(cid)
    _ad_sweeper_start()
    await _show(cid, mid, "🛡 <b>Admin panel</b>\nKerakli bo'limni tanlang 👇\n\n" + ADMIN_HELP.split("\n", 1)[1], _akb([
        [_btn("📊 Statistika", "a:stats"), _btn("👥 Foydalanuvchi", "a:u")],
        [_btn("📢 Reklamalar", "a:ads"), _btn("📣 Xabar yuborish", "a:bc")],
        [_btn("⚙️ Reklama sozlamalari", "a:set")],
        [_btn("💬 Yordam" + (f" (🔴 {n})" if n else ""), "a:sup")],
    ]))


async def _admin_stats(cid: int, mid: Optional[int], adm) -> None:
    try:
        s = await asyncio.to_thread(adm.stats)
    except Exception:
        await _show(cid, mid, "⚠️ Statistika olinmadi.", _akb([_HOME]))
        return

    def n(k):
        v = s.get(k)
        return "—" if v is None else f"{int(v):,}".replace(",", " ")
    text = ("📊 <b>Statistika</b>\n\n"
            f"👥 Hamma foydalanuvchi: <b>{n('users_total')}</b>\n"
            f"🟢 24 soatda faol: <b>{n('users_24h')}</b>  ·  7 kunda: <b>{n('users_7d')}</b>\n"
            f"🆕 Yangi (7 kun): <b>{n('new_7d')}</b>\n"
            f"✈️ Telegram orqali: <b>{n('tg_users')}</b>  ·  Google ulangan: <b>{n('linked')}</b>\n"
            f"♾ Cheksiz: <b>{n('unlimited')}</b>  ·  ⛔ Bloklangan: <b>{n('blocked')}</b>\n"
            f"💳 To'lovlar (30 kun): <b>{n('purchases_30d')}</b>\n\n"
            f"📢 Faol reklama: <b>{n('ads_active')}</b>\n"
            f"👁 Ko'rsatilgan: <b>{n('ad_impressions')}</b>  ·  🖱 Bosilgan: <b>{n('ad_clicks')}</b>  ·  CTR: <b>{s.get('ad_ctr', 0)}%</b>")
    await _show(cid, mid, text, _akb([[_btn("🔄 Yangilash", "a:stats")], _HOME]))


# ---------- foydalanuvchi ----------
def _user_card_kb(b: dict) -> dict:
    return _akb([
        [_btn("➕ 10", "a:ua:g10"), _btn("➕ 50", "a:ua:g50"), _btn("➕ 100", "a:ua:g100")],
        [_btn("➖ 10", "a:ua:t10"), _btn("➖ 50", "a:ua:t50"), _btn("✍️ Boshqa son", "a:ua:num")],
        [_btn("♾ Cheksizni o'chirish" if b.get("unlimited") else "♾ Cheksiz qilish", "a:ua:unl")],
        [_btn("🧹 Varaqni 0 qilish", "a:ua:rst"), _btn("✅ Blokdan chiqarish" if b.get("blocked") else "⛔ Bloklash", "a:ua:blk")],
        [_btn("👤 Boshqa foydalanuvchi", "a:u"), _btn("🏠 Menyu", "a:home")],
    ])


async def _admin_user_card(cid: int, mid: Optional[int], adm, uid: str, note: str = "") -> None:
    try:
        b = await asyncio.to_thread(adm.user_brief, uid)
    except Exception:
        await _show(cid, mid, "⚠️ Foydalanuvchi topilmadi.", _akb([[_btn("👤 Qayta qidirish", "a:u")], _HOME]))
        return
    st = _state(cid)
    st["adm"] = {"uid": uid}
    head = (f"✅ {esc(note)}\n\n" if note else "") + "👤 <b>Foydalanuvchi</b>\n" + _user_line(b)
    await _show(cid, mid, head, _user_card_kb(b))


async def _admin_user_action(cid: int, mid: Optional[int], user: dict, adm, code: str) -> None:
    st = _state(cid)
    uid = (st.get("adm") or {}).get("uid")
    if not uid:
        await _show(cid, mid, "Avval foydalanuvchini tanlang.", _akb([[_btn("👤 Foydalanuvchi", "a:u")], _HOME]))
        return
    actor = f"tg:{int(user['id'])}"
    body: Dict[str, Any] = {"user_id": uid}
    if code == "num":
        st["adm"] = {"uid": uid, "await": "num"}
        await _show(cid, mid, "✍️ Sonni yozing:\n<code>+25</code> — qo'shish\n<code>-10</code> — ayirish\n<code>25</code> — qo'shish",
                    _akb([[_btn("↩️ Orqaga", "a:ua:back")]]))
        return
    if code == "back":
        await _admin_user_card(cid, mid, adm, uid)
        return
    try:
        if code[0] in "gt" and code[1:].isdigit():
            n = int(code[1:])
            body.update(action="add_credits", pages=n if code[0] == "g" else -n)
        elif code == "unl":
            cur = await asyncio.to_thread(adm.user_brief, uid)
            body.update(action="unlimited", value=not cur.get("unlimited"))
        elif code == "blk":
            cur = await asyncio.to_thread(adm.user_brief, uid)
            body.update(action="block", value=not cur.get("blocked"))
        elif code == "rst":
            await asyncio.to_thread(adm.user_action, actor, {"user_id": uid, "action": "set_credits", "free_pages": 0, "paid_pages": 0})
            body.update(action="unlimited", value=False)
        else:
            return
        res = await asyncio.to_thread(adm.user_action, actor, body)
        await _admin_user_card(cid, mid, adm, uid, res.get("note") or "Bajarildi")
    except adm.AdminError as e:
        await _show(cid, mid, f"⚠️ {esc(e.msg)}", _akb([[_btn("↩️ Orqaga", "a:ua:back")]]))
    except Exception as e:
        _warn("admin", f"admin tugma xatosi: {type(e).__name__}: {str(e)[:100]}")
        await _show(cid, mid, "⚠️ Bajarib bo'lmadi.", _akb([[_btn("↩️ Orqaga", "a:ua:back")]]))


# ---------- reklamalar ----------
async def _admin_ads(cid: int, mid: Optional[int], adm, user: dict) -> None:
    try:
        rows = (await asyncio.to_thread(adm._dispatch, "ads", {}, f"tg:{int(user['id'])}")).get("ads", [])
    except Exception as e:
        msg = getattr(e, "msg", "") or "Reklama jadvali ulanmagan (SUPABASE_SCHEMA.sql ni ishga tushiring)."
        await _show(cid, mid, f"⚠️ {esc(msg)}", _akb([[_btn("➕ Yangi reklama", "a:ad:new")], _HOME]))
        return
    lines = ["📢 <b>Reklamalar</b>"]
    kb: list = []
    if not rows:
        lines.append("\nHali reklama yo'q. «Yangi reklama» ni bosing.")
    for _i, r in enumerate(rows[:8], 1):
        left = _left_text(r.get("ends_at")) if r.get("ends_at") else "muddatsiz"
        on = bool(r.get("active")) and left != "⌛ tugagan"
        where = {"bot": "🤖 bot", "site": "🌐 sayt"}.get(r.get("placement"), "🤖+🌐")
        title = (r.get("title") or r.get("body") or ("🖼 media" if r.get("media_type") != "none" else "—")).strip().replace("\n", " ")[:28]
        kind_tag = "📣 e'lon" if str(r.get("kind") or "ad") == "notice" else "📢 reklama"
        lines.append(f"\n{'🟢' if on else '⚪️'} <b>{_i}.</b> {esc(title)}\n   {kind_tag} · {where} · {left} · 👁 {r.get('impressions') or 0} · 🖱 {r.get('clicks') or 0}")
        if str(r.get("kind") or "ad") == "notice":
            # v56: e'lon — bitta tugma bilan bekor qilinadi: saytdagi popup yopiladi va botdagi xabarlar chatlardan o'chadi
            kb.append([_btn(f"👁 {_i}", f"a:ad:v:{r['id']}"),
                       (_btn(f"❌ Bekor qilish {_i}", f"a:ad:c:{r['id']}") if on else _btn(f"▶️ Qayta yoqish {_i}", f"a:ad:t:{r['id']}")),
                       _btn(f"🗑 O'chirish {_i}", f"a:ad:d:{r['id']}")])
        else:
            kb.append([_btn(f"👁 {_i}", f"a:ad:v:{r['id']}"),
                       _btn((f"⏹ To'xtatish {_i}" if on else f"▶️ Yoqish {_i}"), f"a:ad:t:{r['id']}"),
                       _btn(f"🗑 Botdan ham o'chirish {_i}", f"a:ad:d:{r['id']}")])
        kb.append([_btn(f"📤 Hozir hammaga {_i}", f"a:ad:p:{r['id']}"), _btn(f"🔁 Joyi {_i}", f"a:ad:pl:{r['id']}")])
    kb.append([_btn("➕ Yangi reklama", "a:ad:new"), _btn("📣 Yangi e'lon (reklamasiz)", "a:ad:newn")])
    kb.append(_HOME)
    await _show(cid, mid, "\n".join(lines), _akb(kb))


_AD_SENT: Dict[int, list] = {}          # reklama_id -> [(chat_id, message_id, vaqt)] — reklama tugasa/o'chsa chatdan ham o'chiriladi
_AD_SENT_FILE = os.path.join(os.environ.get("TMPDIR", "/tmp"), "ss_ad_sent.json")
_ad_sweeper_task: Optional["asyncio.Task"] = None


_AD_LOCK = threading.Lock()
_AD_PENDING: list = []          # bazaga hali yozilmagan [ad_id, chat_id, msg_id, vaqt]
_AD_DIRTY = False
_AD_DB_OFF = False              # ad_sent jadvali yo'q bo'lsa — faqat fayl (SUPABASE_SCHEMA.sql)
_AD_PHOTO_ID: Dict[int, str] = {}   # reklama_id -> Telegram file_id (rasm bir marta yuklanadi, qolganlarga file_id bilan)


def _ad_sent_save() -> None:
    try:
        with _AD_LOCK:
            snap = {str(k): [list(x) for x in v] for k, v in _AD_SENT.items()}
        with open(_AD_SENT_FILE, "w", encoding="utf-8") as f:
            json.dump(snap, f)
    except Exception:
        pass


def _ad_db_off(e: Exception) -> None:
    global _AD_DB_OFF
    m = str(e)
    if any(x in m for x in ("does not exist", "PGRST205", "PGRST204", "relation", "schema cache")):
        _AD_DB_OFF = True
    _warn("adsent", f"ad_sent jadvali (SUPABASE_SCHEMA.sql ishga tushirilganmi?): {m[:110]}")


def _ad_db_flush_sync() -> None:
    if _AD_DB_OFF:
        return
    with _AD_LOCK:
        batch = list(_AD_PENDING)
        del _AD_PENDING[:]
    sb = _sb() if batch else None
    if not sb:
        return
    for i in range(0, len(batch), 200):
        rows = [{"ad_id": int(a), "chat_id": int(c), "msg_id": int(m), "sent_at": datetime.fromtimestamp(float(t), timezone.utc).isoformat()}
                for a, c, m, t in batch[i:i + 200]]
        try:
            sb.table("ad_sent").insert(rows).execute()
        except Exception as e:
            _ad_db_off(e)
            return


def _ad_sent_persist() -> None:
    global _AD_DIRTY
    _AD_DIRTY = False
    _ad_sent_save()
    _ad_db_flush_sync()


def _ad_sent_load() -> None:
    try:
        with open(_AD_SENT_FILE, "r", encoding="utf-8") as f:
            for k, v in (json.load(f) or {}).items():
                _AD_SENT.setdefault(int(k), [list(x) for x in v])
    except Exception:
        pass


def _ad_sent_load_db() -> None:
    """Bot qayta ishga tushganda: oxirgi 47 soatda yuborilgan reklama xabarlari bazadan tiklanadi."""
    sb = _sb()
    if not sb or _AD_DB_OFF:
        return
    since = (datetime.now(timezone.utc) - timedelta(hours=47)).isoformat()
    seen = {(int(a), int(c), int(m)) for a, lst in _AD_SENT.items() for c, m, _t in lst}
    off = 0
    try:
        while off < 60000:
            rows = sb.table("ad_sent").select("ad_id,chat_id,msg_id,sent_at").gte("sent_at", since).order("id").range(off, off + 999).execute().data or []
            for r in rows:
                key = (int(r["ad_id"]), int(r["chat_id"]), int(r["msg_id"]))
                if key in seen:
                    continue
                seen.add(key)
                try:
                    ts = datetime.fromisoformat(str(r["sent_at"]).replace("Z", "+00:00")).timestamp()
                except Exception:
                    ts = time.time()
                _AD_SENT.setdefault(key[0], []).append([key[1], key[2], ts])
            if len(rows) < 1000:
                break
            off += 1000
        sb.table("ad_sent").delete().lt("sent_at", since).execute()          # 47 soatdan eskisi endi o'chirilmaydi — bazani tozalaymiz
    except Exception as e:
        _ad_db_off(e)


def _ad_sent_db_items(ad_id: int) -> list:
    sb = _sb()
    if not sb or _AD_DB_OFF:
        return []
    out: list = []
    off = 0
    try:
        while off < 60000:
            rows = sb.table("ad_sent").select("chat_id,msg_id,sent_at").eq("ad_id", int(ad_id)).order("id").range(off, off + 999).execute().data or []
            for r in rows:
                try:
                    ts = datetime.fromisoformat(str(r["sent_at"]).replace("Z", "+00:00")).timestamp()
                except Exception:
                    ts = time.time()
                out.append([int(r["chat_id"]), int(r["msg_id"]), ts])
            if len(rows) < 1000:
                break
            off += 1000
    except Exception as e:
        _ad_db_off(e)
    return out


def _ad_sent_db_delete(ad_id: int) -> None:
    sb = _sb()
    if not sb or _AD_DB_OFF:
        return
    try:
        sb.table("ad_sent").delete().eq("ad_id", int(ad_id)).execute()
    except Exception as e:
        _ad_db_off(e)


def _ad_exists(ad_id: int) -> Optional[bool]:
    """True/False — reklama bazada bormi; None — baza javob bermadi (bunda hech narsa o'chirilmaydi)."""
    sb = _sb()
    if not sb:
        return None
    try:
        return bool(sb.table("ads").select("id").eq("id", int(ad_id)).limit(1).execute().data)
    except Exception:
        return None


def _ad_sent_add(ad_id: int, chat_id: int, msg_id: int) -> None:
    """RAM'ga yozadi; faylga/bazaga sweeper har 15 s da BIR MARTA (ming kishiga yuborilganda ham bot qotmaydi)."""
    global _AD_DIRTY
    now = time.time()
    with _AD_LOCK:
        lst = _AD_SENT.setdefault(int(ad_id), [])
        lst.append([int(chat_id), int(msg_id), now])
        if len(lst) > 20000:
            del lst[:2000]
        _AD_PENDING.append([int(ad_id), int(chat_id), int(msg_id), now])
        if len(_AD_PENDING) > 30000:
            del _AD_PENDING[:5000]
    _AD_DIRTY = True


async def _ad_purge(ad_id: int) -> int:
    """Reklamaning hamma yuborilgan xabarlarini chatlardan o'chiradi (RAM + fayl + baza)."""
    with _AD_LOCK:
        items = _AD_SENT.pop(int(ad_id), [])
        _AD_PENDING[:] = [x for x in _AD_PENDING if int(x[0]) != int(ad_id)]
    try:
        extra = await asyncio.to_thread(_ad_sent_db_items, int(ad_id))
    except Exception:
        extra = []
    have = {(int(c), int(m)) for c, m, _t in items}
    items = list(items) + [x for x in extra if (x[0], x[1]) not in have]
    _AD_PHOTO_ID.pop(int(ad_id), None)
    _AD_REPORTS.pop(int(ad_id), None)
    n = 0
    for chat_id, msg_id, ts in items:
        if time.time() - ts > 47 * 3600:
            continue                     # Telegram 48 soatdan eskisini o'chirtirmaydi
        try:
            if await tg("deleteMessage", chat_id=chat_id, message_id=msg_id):
                n += 1
        except Exception:
            pass
        await asyncio.sleep(0.04)
    await asyncio.to_thread(_ad_sent_db_delete, int(ad_id))
    await asyncio.to_thread(_ad_sent_save)
    return n


_PREVIEWS: list = []                    # [[chat_id, message_id, o'chish_vaqti]] — ko'rib chiqish xabarlari (restartdan keyin ham o'chadi)
_PREVIEWS_FILE = os.path.join(os.environ.get("TMPDIR", "/tmp"), "ss_ad_previews.json")
_ad_tasks: set = set()


def _keep_task(t: "asyncio.Task") -> "asyncio.Task":
    """Task'ga kuchli havola: aks holda Python uni o'rtada o'chirib yuborishi mumkin."""
    _ad_tasks.add(t)
    t.add_done_callback(_ad_tasks.discard)
    return t


def _previews_save() -> None:
    try:
        with open(_PREVIEWS_FILE, "w", encoding="utf-8") as f:
            json.dump(_PREVIEWS, f)
    except Exception:
        pass


def _previews_load() -> None:
    try:
        with open(_PREVIEWS_FILE, "r", encoding="utf-8") as f:
            for x in (json.load(f) or []):
                if x not in _PREVIEWS:
                    _PREVIEWS.append(list(x))
    except Exception:
        pass


def _preview_add(chat_id: int, msg_id: int, ttl: int) -> None:
    _PREVIEWS.append([int(chat_id), int(msg_id), time.time() + max(5, int(ttl))])
    _previews_save()


async def _previews_sweep() -> None:
    now = time.time()
    due = [x for x in _PREVIEWS if x[2] <= now]
    if not due:
        return
    for x in due:
        try:
            _PREVIEWS.remove(x)
        except ValueError:
            pass
    _previews_save()
    for chat_id, msg_id, _t in due:
        try:
            await tg("deleteMessage", chat_id=chat_id, message_id=msg_id)
        except Exception:
            pass
        await asyncio.sleep(0.04)


def _ad_set_ends(adm, aid: int, when: datetime) -> None:
    sb = adm._sb()
    if sb:
        sb.table("ads").update({"ends_at": when.isoformat(), "updated_at": datetime.now(timezone.utc).isoformat()}).eq("id", int(aid)).execute()
    ads = _deps.get("ads")
    if ads:
        ads.invalidate()


def _ad_expire_rows() -> list:
    """Muddati o'tgan faol reklamalarni «tugadi» (active=false) qiladi. Yozuv O'CHMAYDI — statistika qoladi."""
    adm, ads = _deps.get("admin"), _deps.get("ads")
    sb = adm._sb() if adm else None
    if not sb:
        return []
    now = datetime.now(timezone.utc)
    done = []
    rows = sb.table("ads").select("id,ends_at").eq("active", True).execute().data or []
    for r in rows:
        try:
            e = datetime.fromisoformat(str(r.get("ends_at")).replace("Z", "+00:00")) if r.get("ends_at") else None
        except Exception:
            e = None
        if e is not None and e.tzinfo is None:
            e = e.replace(tzinfo=timezone.utc)
        if e is not None and e <= now:
            sb.table("ads").update({"active": False, "updated_at": now.isoformat()}).eq("id", int(r["id"])).execute()
            done.append(int(r["id"]))
    if done and ads:
        ads.invalidate()
    return done


async def _ad_sweeper() -> None:
    """Har 15 soniyada: ko'rib chiqish xabarlari o'chadi. Har daqiqada: muddati tugagan reklama «tugadi» bo'ladi
    (saytdan ham, yangi yuborishdan ham chiqadi, yozuv saqlanadi); butunlay o'chirilgan reklamaning xabarlari chatdan olinadi."""
    tick = 0
    try:
        await asyncio.to_thread(_ad_sent_load_db)          # restartdan keyin ham reklama xabarlari yo'qolmaydi
    except Exception:
        pass
    while True:
        try:
            await asyncio.sleep(15)
            await _previews_sweep()
            if _AD_DIRTY or _AD_PENDING:
                await asyncio.to_thread(_ad_sent_persist)
            tick += 1
            if tick % 4:
                continue
            ended = await asyncio.to_thread(_ad_expire_rows)
            ads = _deps.get("ads")
            purge_on_end = bool((_deps.get("settings").get("ad_purge_on_expire", False)) if _deps.get("settings") else False)
            for aid in list(_AD_SENT.keys()):
                exists = await asyncio.to_thread(_ad_exists, aid)      # None = baza javob bermadi -> hech narsa o'chirilmaydi
                if exists is False:                           # reklama butunlay o'chirilgan
                    await _ad_purge(aid)
                elif exists and purge_on_end and aid in ended:    # ixtiyoriy: tugaganda chatdan ham olish (standart: yo'q)
                    await _ad_purge(aid)
        except asyncio.CancelledError:
            return
        except Exception as e:
            _warn("adsweep", f"{type(e).__name__}: {str(e)[:80]}")


def _ad_sweeper_start() -> None:
    global _ad_sweeper_task
    if _ad_sweeper_task is None or _ad_sweeper_task.done():
        if not _AD_SENT:
            _ad_sent_load()
        if not _PREVIEWS:
            _previews_load()
        try:
            _ad_sweeper_task = asyncio.get_running_loop().create_task(_ad_sweeper())
        except Exception:
            pass


async def _deliver_ad(chat_id: int, title: str, body: str, mtype: str, media: str, link: str = "", btn_text: str = "Batafsil",
                      label: bool = True, ad_id: int = 0, ttl: int = 0) -> bool:
    text = ""
    if title:
        text += f"<b>{esc(title)}</b>\n"
    if body:
        text += f"{esc(body)}\n"
    if label:
        text += "\n<i>📢 Reklama</i>"
    kb = _akb([[{"text": f"🔗 {btn_text}", "url": link}]]) if link else None
    blob: Optional[bytes] = None
    if media.startswith("tg:"):
        media = media[3:]
    elif media.startswith("data:"):
        cached_fid = _AD_PHOTO_ID.get(int(ad_id)) if ad_id else None
        if cached_fid and mtype == "image":
            media, blob = cached_fid, None            # shu reklamaning rasmi Telegram'da bor — qayta yuklanmaydi
        else:
            try:
                blob = base64.b64decode(media.split(",", 1)[1])
            except Exception:
                blob = None
            media = ""
    elif media.startswith("/"):
        media = SITE_URL + media
    sent = None
    if blob and mtype == "image":
        try:        # baytlarni o'zimiz yuklaymiz (Telegram bizning serverga kirib o'tirmaydi — ishonchliroq)
            r = await _http().post(f"{API}/sendPhoto", data={"chat_id": str(chat_id), "caption": text[:1000], "parse_mode": "HTML",
                                                            **({"reply_markup": json.dumps(kb)} if kb else {})},
                                   files={"photo": ("ad.jpg", blob, "image/jpeg")}, timeout=httpx.Timeout(40.0, connect=8.0))
            j = r.json()
            sent = j.get("result") if j.get("ok") else None
            if ad_id and isinstance(sent, dict) and sent.get("photo"):
                if len(_AD_PHOTO_ID) > 50:
                    _AD_PHOTO_ID.clear()
                _AD_PHOTO_ID[int(ad_id)] = str(sent["photo"][-1].get("file_id") or "")
        except Exception as e:
            _warn("adup", f"reklama rasmi yuborilmadi: {type(e).__name__}")
    elif media and mtype == "image":
        sent = await tg("sendPhoto", chat_id=chat_id, photo=media, caption=text[:1000], parse_mode="HTML", reply_markup=kb)
    elif media and mtype == "video":
        sent = await tg("sendVideo", chat_id=chat_id, video=media, caption=text[:1000], parse_mode="HTML", reply_markup=kb, supports_streaming=True)
    if not sent:
        sent = await _send(chat_id, text or "📢", kb)
    if sent and ad_id and isinstance(sent, dict) and sent.get("message_id"):
        _ad_sent_add(ad_id, chat_id, sent["message_id"])
        _ad_sweeper_start()
    if sent and ttl and isinstance(sent, dict) and sent.get("message_id"):
        _preview_add(chat_id, sent["message_id"], ttl)          # ko'rib chiqish xabari ttl soniyadan keyin o'chadi
        _ad_sweeper_start()
    return bool(sent)


async def _push_ad_all(cid: int, aid: int, silent_if_none: bool = False) -> int:
    """Reklamani botdagi (VIP/admin bo'lmagan) hamma foydalanuvchiga yuboradi. Fon rejimida; tugagach adminga hisobot."""
    adm = _deps.get("admin")
    from backend import ads as _ads
    try:
        row = await asyncio.to_thread(_ads.get_row, aid)
        is_notice = _ads.kind_of(row) == "notice"
        tids = await asyncio.to_thread(adm._audience, "all" if is_notice else "free")      # e'lon — hammaga (VIP ham)
    except Exception:
        row, tids, is_notice = None, [], False
    if not row or not tids:
        if not silent_if_none:
            await _send(cid, "⚠️ Reklama yoki qabul qiluvchi topilmadi.", _akb([[_btn("📢 Reklamalar", "a:ads")]]))
        return 0
    pub = _ads.public(row, "bot")
    link = (SITE_URL + pub["click_url"]) if pub["has_link"] else ""

    async def _push():
        ok = bad = 0
        good_ids: list = []
        bad_ids: list = []
        for tid in tids:
            try:
                if await _deliver_ad(int(tid), pub["title"], pub["body"], pub["media_type"], pub["media_url"], link, pub["button_text"],
                                     label=not is_notice, ad_id=int(aid)):
                    ok += 1; good_ids.append(int(tid))
                else:
                    bad += 1; bad_ids.append(int(tid))
            except Exception:
                bad += 1; bad_ids.append(int(tid))
            await asyncio.sleep(0.06)
        _AD_REPORTS[int(aid)] = {"ok": good_ids, "bad": bad_ids, "t": time.time()}
        while len(_AD_REPORTS) > 20:
            _AD_REPORTS.pop(next(iter(_AD_REPORTS)), None)
        await asyncio.to_thread(_ad_sent_persist)
        try:
            await asyncio.to_thread(_ads.bump, int(row["id"]), "impression")
        except Exception:
            pass
        await _send(cid, f"✅ Reklama botga yuborildi:\n✔️ yetdi: <b>{ok}</b>\n✖️ yetmadi: <b>{bad}</b> (botni to'xtatgan/bloklaganlar)",
                    _akb([[_btn("📋 Kimlarga yetdi / yetmadi", f"a:ad:r:{aid}")], [_btn("📢 Reklamalar", "a:ads")]]))
    _keep_task(asyncio.get_running_loop().create_task(_push()))
    return len(tids)


def _wiz_nav(extra: Optional[list] = None) -> dict:
    rows = list(extra or [])
    rows.append([_btn("❌ Bekor qilish", "a:w:x")])
    return _akb(rows)


def _adm_disk_path(cid: int) -> str:
    return os.path.join(os.environ.get("TMPDIR", "/tmp"), f"ss_adm_{int(cid)}.json")


def _adm_disk_save(cid: int, a: dict) -> None:
    try:
        with open(_adm_disk_path(cid), "w", encoding="utf-8") as f:
            json.dump({"t": time.time(), "adm": a}, f)
    except Exception:
        pass


def _adm_disk_clear(cid: int) -> None:
    try:
        os.remove(_adm_disk_path(cid))
    except Exception:
        pass


def _adm_disk_load(cid: int) -> Optional[dict]:
    try:
        with open(_adm_disk_path(cid), "r", encoding="utf-8") as f:
            d = json.load(f)
        if time.time() - float(d.get("t", 0)) < 6 * 3600 and isinstance(d.get("adm"), dict):
            return d["adm"]
    except Exception:
        pass
    return None


async def _wiz_step(cid: int, mid: Optional[int], step: str) -> None:
    st = _state(cid)
    a = st.setdefault("adm", {})
    a["await"] = None
    ad = a.setdefault("ad", {"media_type": "none", "media_url": "", "title": "", "body": "", "link_url": "", "button_text": "Batafsil", "placement": "both", "hours": 24})
    _adm_disk_save(cid, a)
    if step == "media":
        a["await"] = "ad_media"
        head = ("📣 <b>Yangi e'lon</b> (reklamasiz) · 1/5\n<i>«Reklama» yozuvi bo'lmaydi; saytda popup bo'lib chiqadi, botda hammaga (VIP ham) boradi.</i>"
                if ad.get("kind") == "notice" else "➕ <b>Yangi reklama</b> · 1/5")
        await _show(cid, mid, head + "\n\n📸 <b>Rasm</b> yoki 🎬 <b>video</b> yuboring.\n<i>Faqat matnli bo'lsa — «Mediasiz» ni bosing.</i>",
                    _wiz_nav([[_btn("⏭ Mediasiz", "a:w:nomedia")]]))
    elif step == "text":
        a["await"] = "ad_text"
        extra = [[_btn("⏭ Matnsiz (faqat media)", "a:w:notext")]] if ad["media_type"] != "none" else []
        await _show(cid, mid, "✍️ 2/5 · <b>Reklama matnini yozing.</b>\n<i>Birinchi qator — sarlavha, qolgani — matn.</i>\n\nMasalan:\n<code>Yangi kurs!\n30% chegirma faqat shu hafta.</code>", _wiz_nav(extra))
    elif step == "link":
        a["await"] = "ad_link"
        await _show(cid, mid, "🔗 3/5 · <b>Havolani yuboring</b> (<code>https://...</code>).\n<i>Reklama ostida tugma bo'lib chiqadi.</i>", _wiz_nav([[_btn("⏭ Havolasiz", "a:w:nolink")]]))
    elif step == "btn":
        rows = [[_btn(t, f"a:w:b:{i}") for i, t in enumerate(AD_BTN_TEXTS[:3])], [_btn(t, f"a:w:b:{i + 3}") for i, t in enumerate(AD_BTN_TEXTS[3:])]]
        await _show(cid, mid, "🔘 Tugma yozuvini tanlang (yoki o'zingiz yozing, 24 belgigacha):", _wiz_nav(rows))
        a["await"] = "ad_btn"
    elif step == "where":
        if ad.get("kind") != "notice" and (ad["media_type"] == "video" or str(ad["media_url"]).startswith("tg:")):
            ad["placement"] = "bot"
            await _wiz_step(cid, mid, "hours")
            return
        await _show(cid, mid, "📍 4/5 · <b>Qayerda ko'rsatilsin?</b>", _wiz_nav([[_btn("🤖 Botda", "a:w:p:bot"), _btn("🌐 Saytda", "a:w:p:site")], [_btn("🤖 + 🌐 Ikkalasida", "a:w:p:both")]]))
    elif step == "hours":
        a["await"] = "ad_hours"
        note = "\n<i>Video faqat botda ko'rsatiladi.</i>" if ad["placement"] == "bot" and ad["media_type"] == "video" else ""
        rows = [[_btn(_hours_text(h), f"a:w:h:{h}") for h in AD_HOURS[:4]], [_btn(_hours_text(h), f"a:w:h:{h}") for h in AD_HOURS[4:]]]
        await _show(cid, mid, f"⏰ 5/5 · <b>Necha soat tursin?</b>{note}\nTugmani bosing yoki soat sonini yozing (masalan <code>36</code>).", _wiz_nav(rows))
    elif step == "confirm":
        a["await"] = None
        where = {"bot": "🤖 botda", "site": "🌐 saytda"}.get(ad["placement"], "🤖 + 🌐 ikkalasida")
        await _show(cid, mid, f"👆 <b>Shunday ko'rinadi.</b>\n\n📍 {where}\n⏰ {_hours_text(ad['hours'])} turadi\n🔗 {esc(ad['link_url']) if ad['link_url'] else 'havolasiz'}\n\nJoylaymizmi?",
                    _akb([[_btn("✅ Joylash", "a:w:save")], [_btn("✏️ Qaytadan", "a:ad:new"), _btn("❌ Bekor", "a:w:x")]]))


async def _wiz_preview(cid: int) -> None:
    ad = (_state(cid).get("adm") or {}).get("ad") or {}
    await _deliver_ad(cid, ad.get("title", ""), ad.get("body", ""), ad.get("media_type", "none"), ad.get("media_url", ""),
                      ad.get("link_url", ""), ad.get("button_text", "Batafsil"), label=ad.get("kind") != "notice", ttl=90)


async def _wiz_save(cid: int, mid: Optional[int], user: dict, adm) -> None:
    _a = _state(cid).get("adm") or {}
    ad = dict(_a.get("ad") or {})
    if not ad:
        await _admin_home(cid, mid)
        return
    if _a.get("saving"):
        return                                 # ikki marta bosilsa — ikkita reklama bo'lib ketmasin
    _a["saving"] = True
    ends = datetime.now(timezone.utc) + timedelta(hours=float(ad.get("hours") or 24))
    raw = {k: ad.get(k) for k in ("title", "body", "media_type", "media_url", "link_url", "button_text", "placement", "kind")}
    raw.update(active=True, weight=1, ends_at=ends.isoformat())
    try:
        res = await asyncio.to_thread(adm._dispatch, "ad_save", {"ad": raw}, f"tg:{int(user['id'])}")
    except Exception as e:
        msg = getattr(e, "msg", "") or "Saqlanmadi"
        _a["saving"] = False
        await _show(cid, mid, f"⚠️ {esc(msg)}", _akb([[_btn("🔁 Qayta urinish", "a:w:save")], _HOME]))
        return
    _state(cid).pop("adm", None)
    _adm_disk_clear(cid)
    new_id = int(res.get("id") or 0)
    to_bot = ad.get("placement") in ("bot", "both") and new_id
    n_sent = 0
    if to_bot:
        n_sent = await _push_ad_all(cid, new_id, silent_if_none=True)
    where = "🌐 saytda" if ad.get("placement") == "site" else ("🤖 botda" if ad.get("placement") == "bot" else "🤖 botda va 🌐 saytda")
    sent_line = (f"\n📤 Botga <b>{n_sent}</b> ta foydalanuvchiga yuborilmoqda…" if n_sent else ("\n⚠️ Botda qabul qiluvchi topilmadi." if to_bot else ""))
    await _show(cid, mid, f"✅ <b>{'E' + chr(39) + 'lon' if ad.get('kind') == 'notice' else 'Reklama'} joylandi</b> ({where})\n⏰ {_hours_text(ad.get('hours') or 24)} davomida ko'rsatiladi, keyin o'zi tugaydi.{sent_line}",
                _akb([[_btn("📢 Reklamalar", "a:ads")], _HOME]))


async def _photo_to_data_url(file_id: str) -> Optional[str]:
    data = await _download_tg_file(file_id, 12 * 1024 * 1024)
    if not data:
        return None
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(data))
        im = im.convert("RGB") if im.mode not in ("RGB",) else im
        side = 1280
        for q in (82, 72, 62, 50):
            c = im.copy()
            c.thumbnail((side, side))
            buf = io.BytesIO()
            c.save(buf, "JPEG", quality=q, optimize=True)
            url = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
            if len(url) < 1_400_000:
                return url
            side = int(side * 0.8)
    except Exception as e:
        _warn("adphoto", f"{type(e).__name__}: {str(e)[:80]}")
    return None


async def _admin_input(cid: int, user: dict, msg: dict, st: dict) -> bool:
    """Admin kutilgan javob (matn / rasm / video) yuborganda. True — xabar shu yerda ishlatildi."""
    adm = _adm(user)
    a = st.get("adm") or {}
    aw = a.get("await")
    if not adm or not aw:
        return False
    text = (msg.get("text") or "").strip()
    if text.startswith("/"):
        st.pop("adm", None)
        _adm_disk_clear(cid)
        return False
    ad = a.get("ad") or {}
    if aw == "sup_reply":
        if text in MENU:                                    # menyu tugmasi bosildi — javob emas, bekor qilinadi
            st.pop("adm", None)
            return False
        if not text:
            await _send(cid, "Javobni <b>matn</b> ko'rinishida yozing.")
            return True
        uid = str(a.get("uid") or "")
        sp = _support()
        try:
            await asyncio.to_thread(sp.admin_reply, uid, text)
        except sp.SupportError as e:
            await _send(cid, f"⚠️ {esc(e.msg)}", _akb([[_btn("⬅️ Ro'yxat", "a:sup")], _HOME]))
            return True
        st.pop("adm", None)
        try:
            adm.audit(f"tg{int(user['id'])}", "support.reply", uid)
        except Exception:
            pass
        await _admin_support_thread(cid, None, uid, "✅ Javob yuborildi.")
        return True
    if aw == "user":
        if not text:
            return True
        try:
            row = await asyncio.to_thread(adm.resolve_target, text)
        except adm.AdminError as e:
            await _send(cid, f"⚠️ {esc(e.msg)}\nQayta yuboring yoki:", _akb([_HOME]))
            return True
        except Exception:
            await _send(cid, "⚠️ Topib bo'lmadi.", _akb([_HOME]))
            return True
        warn = _dupes_warning(row)
        if warn:
            await _send(cid, warn.strip())
        await _admin_user_card(cid, None, adm, str(row["user_id"]))
        return True
    if aw == "num":
        try:
            raw = text.replace(",", ".").replace(" ", "")
            v = float(raw)
            uid = a.get("uid")
            res = await asyncio.to_thread(adm.user_action, f"tg:{int(user['id'])}", {"user_id": uid, "action": "add_credits", "pages": v})
            await _admin_user_card(cid, None, adm, uid, res.get("note") or "Bajarildi")
        except ValueError:
            await _send(cid, "⚠️ Son yozing: <code>+25</code> yoki <code>-10</code>")
        except adm.AdminError as e:
            await _send(cid, f"⚠️ {esc(e.msg)}")
        return True
    if aw == "ad_media":
        ph = msg.get("photo")
        vid = msg.get("video") or msg.get("animation")
        doc = msg.get("document") or {}
        if isinstance(ph, list) and ph:
            best = max((p for p in ph if isinstance(p, dict) and p.get("file_id")), key=lambda p: int(p.get("file_size") or 0), default=None)
            url = await _photo_to_data_url(best["file_id"]) if best else None
            if not url:
                await _send(cid, "⚠️ Rasmni o'qib bo'lmadi. Boshqa rasm yuboring.")
                return True
            ad.update(media_type="image", media_url=url)
        elif isinstance(doc, dict) and str(doc.get("mime_type", "")).startswith("image/") and doc.get("file_id"):
            url = await _photo_to_data_url(doc["file_id"])
            if not url:
                await _send(cid, "⚠️ Rasmni o'qib bo'lmadi. Boshqa rasm yuboring.")
                return True
            ad.update(media_type="image", media_url=url)
        elif isinstance(vid, dict) and vid.get("file_id"):
            if int(vid.get("file_size") or 0) > 20 * 1024 * 1024:
                await _send(cid, "⚠️ Video 20 MB dan katta. Qisqaroq (20 MB gacha) video yuboring.")
                return True
            ad.update(media_type="video", media_url="tg:" + str(vid["file_id"]))
        else:
            await _send(cid, "📸 Rasm yoki 🎬 video yuboring (matn emas).", _wiz_nav([[_btn("⏭ Mediasiz", "a:w:nomedia")]]))
            return True
        a["ad"] = ad
        await _wiz_step(cid, None, "text")
        return True
    if aw == "ad_text":
        if not text:
            return True
        lines = text.split("\n", 1)
        ad["title"] = lines[0].strip()[:80]
        ad["body"] = (lines[1].strip() if len(lines) > 1 else "")[:400]
        a["ad"] = ad
        await _wiz_step(cid, None, "link")
        return True
    if aw == "ad_link":
        if not re.match(r"^https?://\S{3,}$", text):
            await _send(cid, "⚠️ Havola <code>https://</code> bilan boshlansin. Qayta yuboring yoki «Havolasiz» ni bosing.", _wiz_nav([[_btn("⏭ Havolasiz", "a:w:nolink")]]))
            return True
        ad["link_url"] = text
        a["ad"] = ad
        await _wiz_step(cid, None, "btn")
        return True
    if aw == "ad_btn":
        if text:
            ad["button_text"] = text[:24]
            a["ad"] = ad
            await _wiz_step(cid, None, "where")
        return True
    if aw == "ad_hours":
        try:
            h = float(text.replace(",", "."))
            if not (0.1 <= h <= 24 * 90):
                raise ValueError
        except ValueError:
            await _send(cid, "⚠️ Soat sonini yozing (masalan <code>36</code>) yoki tugmani bosing.")
            return True
        ad["hours"] = h
        a["ad"] = ad
        await _wiz_step(cid, None, "confirm")
        await _wiz_preview(cid)
        return True
    if aw == "bc_text":
        if len(text) < 2:
            return True
        a["bc_text"] = text[:3500]
        a["await"] = None
        try:
            cnt = (await asyncio.to_thread(adm._dispatch, "broadcast_preview", {"audience": a.get("aud", "all")}, f"tg:{int(user['id'])}")).get("count")
        except Exception:
            cnt = "?"
        await _send(cid, f"📣 <b>Xabar:</b>\n\n{esc(a['bc_text'])}\n\n👥 Qabul qiluvchilar: <b>{cnt}</b>\nYuboraymi?",
                    _akb([[_btn("✅ Yuborish", "a:bc:go")], [_btn("❌ Bekor", "a:home")]]))
        return True
    return False


async def _admin_cb(cid: int, mid: Optional[int], user: dict, data: str) -> None:
    adm = _adm(user)
    if not adm:
        return                                                    # admin bo'lmasa — hech narsa (hech qanday ma'lumot ochilmaydi)
    st = _state(cid)
    parts = data.split(":")
    cmd = parts[1] if len(parts) > 1 else "home"
    actor = f"tg:{int(user['id'])}"
    if cmd == "home":
        await _admin_home(cid, mid)
    elif cmd == "sup":
        await _admin_support(cid, mid)
    elif cmd == "spt" and len(parts) > 2:
        await _admin_support_thread(cid, mid, ":".join(parts[2:]))
    elif cmd == "spd" and len(parts) > 2:              # v83: clear one support conversation (asks first)
        uid = ":".join(parts[2:])
        yes = _sup_cb("a:spD:", uid)
        await _show(cid, mid, "🗑 <b>Shu foydalanuvchi bilan butun yozishma o'chirilsinmi?</b>\nBuni qaytarib bo'lmaydi.",
                    _akb(([[_btn("✅ Ha, o'chirish", yes)]] if yes else []) + [[_btn("↩️ Yo'q", "a:spt:" + uid)]]))
    elif cmd == "spD" and len(parts) > 2:
        uid = ":".join(parts[2:])
        try:
            r = await asyncio.to_thread(_support().admin_delete, uid)
            if adm:
                await asyncio.to_thread(adm.audit, actor, "support.delete", uid, {"deleted": r.get("deleted")})
            await _show(cid, mid, f"🗑 Yozishma o'chirildi ({int(r.get('deleted') or 0)} ta xabar).",
                        _akb([[_btn("⬅️ Ro'yxat", "a:sup")], _HOME]))
        except Exception as e:
            await _show(cid, mid, f"⚠️ {esc(getattr(e, 'msg', str(e))[:200])}", _akb([[_btn("⬅️ Ro'yxat", "a:sup")], _HOME]))
    elif cmd == "spr" and len(parts) > 2:
        uid = ":".join(parts[2:])
        st["adm"] = {"await": "sup_reply", "uid": uid}
        await _send(cid, "✍️ <b>Javobingizni yozing</b>\nFoydalanuvchi uni saytda (⚙️ Sozlamalar → 💬 Yordam) va Telegram ulangan bo'lsa botda ko'radi.",
                    _akb([[_btn("✖️ Bekor qilish", "a:spt:" + uid)]]))
    elif cmd == "stats":
        await _admin_stats(cid, mid, adm)
    elif cmd == "u":
        st["adm"] = {"await": "user"}
        await _show(cid, mid, "👤 <b>Foydalanuvchini toping</b>\n\nTelegram ID, email yoki UUID yuboring.\n<i>Telegram ID ni foydalanuvchi botga <code>/id</code> yozib bilib oladi.</i>", _akb([_HOME]))
    elif cmd == "ua":
        await _admin_user_action(cid, mid, user, adm, parts[2] if len(parts) > 2 else "")
    elif cmd == "ads":
        await _admin_ads(cid, mid, adm, user)
    elif cmd == "ad":
        sub = parts[2] if len(parts) > 2 else ""
        aid = int(parts[3]) if len(parts) > 3 and parts[3].isdigit() else 0
        if sub in ("new", "newn"):
            st["adm"] = {"ad": {"media_type": "none", "media_url": "", "title": "", "body": "", "link_url": "", "button_text": "Batafsil",
                                "placement": "both", "hours": 24, "kind": "notice" if sub == "newn" else "ad"}}
            await _wiz_step(cid, mid, "media")
        elif sub == "t" and aid:
            rows = (await asyncio.to_thread(adm._dispatch, "ads", {}, actor)).get("ads", [])
            cur = next((r for r in rows if int(r["id"]) == aid), None)
            if cur:
                expired = bool(cur.get("ends_at")) and _left_text(cur.get("ends_at")) == "⌛ tugagan"
                running = bool(cur.get("active")) and not expired
                if running:
                    # 1-tugma: reklama saytdan ham, botdan ham to'xtaydi (chatdagi xabarlar o'chmaydi)
                    await asyncio.to_thread(adm._dispatch, "ad_toggle", {"id": aid, "active": False}, actor)
                else:
                    if expired:           # muddati tugagan reklamani qayta yoqsa — yana 24 soat
                        await asyncio.to_thread(_ad_set_ends, adm, aid, datetime.now(timezone.utc) + timedelta(hours=24))
                    await asyncio.to_thread(adm._dispatch, "ad_toggle", {"id": aid, "active": True}, actor)
            await _admin_ads(cid, mid, adm, user)
        elif sub == "d" and aid:
            await _show(cid, mid, "🗑 <b>Reklama butunlay o'chirilsinmi?</b>\n\nSaytdan ham, foydalanuvchilarning botdagi chatlaridan ham o'chadi. Bu qaytarilmaydi.\n<i>Faqat to'xtatmoqchi bo'lsangiz — «⏹ To'xtatish» ni bosing.</i>", _akb([[_btn("✅ Ha, hammasini o'chirish", f"a:ad:dd:{aid}"), _btn("↩️ Yo'q", "a:ads")]]))
        elif sub == "pl" and aid:
            try:
                from backend import ads as _ads
                row = await asyncio.to_thread(_ads.get_row, aid)
                order = ["both", "bot", "site"]
                cur_pl = str((row or {}).get("placement") or "both")
                new_pl = order[(order.index(cur_pl) + 1) % 3] if cur_pl in order else "both"
                raw = dict(row)
                raw["placement"] = new_pl
                await asyncio.to_thread(adm._dispatch, "ad_save", {"ad": raw}, actor)
            except Exception as e:
                _warn("ad", f"joy o'zgarmadi: {type(e).__name__}")
            await _admin_ads(cid, mid, adm, user)
        elif sub == "p" and aid:
            from backend import ads as _ads
            _notice = _ads.kind_of(await asyncio.to_thread(_ads.get_row, aid, False)) == "notice"
            n_all = len(await asyncio.to_thread(adm._audience, "all"))
            n = n_all if _notice else len(await asyncio.to_thread(adm._audience, "free"))
            note = "\n\n⚠️ Botda hozircha boshqa foydalanuvchi yo'q ko'rinadi — reklama faqat sizga boradi." if n_all <= 1 else ""
            await _show(cid, mid, f"📤 Reklama hozir <b>{n}</b> ta foydalanuvchiga yuboriladi (botda jami {n_all} ta{"" if _notice else "; VIP/adminlar kirmaydi"}).{note}\nDavom etamizmi?",
                        _akb([[_btn("✅ Yuborish", f"a:ad:pp:{aid}"), _btn("↩️ Yo'q", "a:ads")]]))
        elif sub == "r" and aid:
            rep = _AD_REPORTS.get(aid)
            page = int(parts[4]) if len(parts) > 4 and parts[4].isdigit() else 0
            if not rep:
                await _show(cid, mid, "Bu reklama uchun hisobot yo'q (yuborilmagan yoki bot qayta ishga tushgan).", _akb([[_btn("↩️ Reklamalar", "a:ads")]]))
            else:
                PG = 30
                def _fmt(ids):
                    part = ids[page * PG:(page + 1) * PG]
                    return ", ".join(f'<a href="tg://user?id={i}">{i}</a>' for i in part) if part else "—"
                total = max(len(rep["ok"]), len(rep["bad"]))
                nav = []
                if page > 0:
                    nav.append(_btn("‹ Oldingi", f"a:ad:r:{aid}:{page - 1}"))
                if (page + 1) * PG < total:
                    nav.append(_btn("Keyingi ›", f"a:ad:r:{aid}:{page + 1}"))
                await _show(cid, mid, f"📋 <b>Reklama hisoboti</b> ({page + 1}/{max(1, -(-total // PG))})\n\n✔️ <b>Yetdi ({len(rep['ok'])}):</b>\n{_fmt(rep['ok'])}\n\n✖️ <b>Yetmadi ({len(rep['bad'])}):</b>\n{_fmt(rep['bad'])}",
                            _akb(([nav] if nav else []) + [[_btn("↩️ Reklamalar", "a:ads")]]))
        elif sub == "pp" and aid:
            n = await _push_ad_all(cid, aid)
            if n:
                await _show(cid, mid, f"📤 Yuborish boshlandi ({n} ta). Tugagach xabar keladi.", _akb([[_btn("↩️ Reklamalar", "a:ads")], _HOME]))
        elif sub == "c" and aid:
            await _show(cid, mid, "❌ <b>E'lon bekor qilinsinmi?</b>\n\nSaytda darhol yopiladi (sahifani yangilash shart emas) va botdagi "
                                  "yuborilgan xabarlar chatlardan o'chiriladi. Keyin «▶️ Qayta yoqish» mumkin.",
                        _akb([[_btn("✅ Ha, bekor qilish", f"a:ad:cc:{aid}"), _btn("↩️ Yo'q", "a:ads")]]))
        elif sub == "cc" and aid:
            await asyncio.to_thread(adm._dispatch, "ad_toggle", {"id": aid, "active": False}, actor)
            _keep_task(asyncio.get_running_loop().create_task(_ad_purge(aid)))
            await _admin_ads(cid, mid, adm, user)
        elif sub == "dd" and aid:
            await asyncio.to_thread(adm._dispatch, "ad_delete", {"id": aid}, actor)
            _AD_REPORTS.pop(aid, None)
            _keep_task(asyncio.get_running_loop().create_task(_ad_purge(aid)))
            await _admin_ads(cid, mid, adm, user)
        elif sub == "v" and aid:
            try:
                from backend import ads as _ads
                row = await asyncio.to_thread(_ads.get_row, aid)
            except Exception:
                row = None
            if row:
                m = str(row.get("media_url") or "")
                media = (_ads.media_path(row) if row.get("media_type") != "none" else "")
                await _deliver_ad(cid, row.get("title", ""), row.get("body", ""), row.get("media_type", "none"), media,
                                  row.get("link_url", ""), row.get("button_text", "Batafsil"), label=_ads.kind_of(row) != "notice",
                                  ad_id=int(aid), ttl=90)   # ad_id: reklama o'chirilsa, ko'rib chiqish nusxasi ham chatdan olinadi
    elif cmd == "w":
        a = st.get("adm") or {}
        if not a.get("ad"):
            d = _adm_disk_load(cid)
            if d and d.get("ad"):
                st["adm"] = a = d
        ad = a.get("ad")
        sub = parts[2] if len(parts) > 2 else ""
        if sub == "x":
            await _admin_home(cid, mid)
        elif not ad:
            await _show(cid, mid, "⚠️ Reklama qoralamasi topilmadi (bot qayta ishga tushgan bo'lishi mumkin).\nQaytadan boshlang — bu juda tez.",
                        _akb([[_btn("➕ Yangi reklama", "a:ad:new")], _HOME]))
        elif sub == "nomedia":
            ad.update(media_type="none", media_url="")
            await _wiz_step(cid, mid, "text")
        elif sub == "notext":
            ad.update(title="", body="")
            await _wiz_step(cid, mid, "link")
        elif sub == "nolink":
            ad.update(link_url="")
            await _wiz_step(cid, mid, "where")
        elif sub == "b" and len(parts) > 3 and parts[3].isdigit() and int(parts[3]) < len(AD_BTN_TEXTS):
            ad["button_text"] = AD_BTN_TEXTS[int(parts[3])]
            await _wiz_step(cid, mid, "where")
        elif sub == "p" and len(parts) > 3 and parts[3] in ("bot", "site", "both"):
            ad["placement"] = parts[3]
            await _wiz_step(cid, mid, "hours")
        elif sub == "h" and len(parts) > 3:
            try:
                ad["hours"] = float(parts[3])
            except ValueError:
                return
            await _wiz_step(cid, mid, "confirm")
            await _wiz_preview(cid)
        elif sub == "save":
            await _wiz_save(cid, mid, user, adm)
    elif cmd == "bc":
        sub = parts[2] if len(parts) > 2 else ""
        if not sub:
            await _show(cid, mid, "📣 <b>Xabar yuborish</b>\nKimga yuboramiz?", _akb([
                [_btn("👥 Hammaga", "a:bc:aud:all"), _btn("🔗 Google ulaganlarga", "a:bc:aud:linked")],
                [_btn("🆓 Bepul foydalanuvchilarga", "a:bc:aud:free")], _HOME]))
        elif sub == "aud" and len(parts) > 3 and parts[3] in ("all", "linked", "free", "pro"):
            st["adm"] = {"await": "bc_text", "aud": parts[3]}
            await _show(cid, mid, "✍️ Xabar matnini yozing (HTML kerak emas, oddiy matn):", _akb([_HOME]))
        elif sub == "go":
            a = st.get("adm") or {}
            if not a.get("bc_text"):
                await _admin_home(cid, mid)
                return
            try:
                r = await asyncio.to_thread(adm._dispatch, "broadcast", {"text": a["bc_text"], "audience": a.get("aud", "all")}, actor)
                st.pop("adm", None)
                await _show(cid, mid, f"✅ Yuborish boshlandi (job <code>{esc(r.get('job') or r.get('id') or '')}</code>). Bir necha daqiqa ketadi.", _akb([_HOME]))
            except adm.AdminError as e:
                await _show(cid, mid, f"⚠️ {esc(e.msg)}", _akb([_HOME]))
            except Exception:
                await _show(cid, mid, "⚠️ Yuborib bo'lmadi.", _akb([_HOME]))
    elif cmd == "set":
        sub = parts[2] if len(parts) > 2 else ""
        ap = _deps.get("appsettings") or __import__("backend.appsettings", fromlist=["x"])
        if sub in ("ads_enabled", "ads_bot", "ads_site"):
            cur = bool(ap.get(sub, True))
            await asyncio.to_thread(ap.set_many, {sub: not cur})
        elif sub == "iv" and len(parts) > 3 and parts[3].isdigit():
            await asyncio.to_thread(ap.set_many, {"ad_bot_interval_min": int(parts[3])})
        def onoff(k):
            return "🟢 yoqilgan" if ap.get(k, True) else "🔴 o'chiq"
        await _show(cid, mid, "⚙️ <b>Reklama sozlamalari</b>\n\n"
                    f"Umumiy: {onoff('ads_enabled')}\nBotda: {onoff('ads_bot')}\nSaytda: {onoff('ads_site')}\n"
                    f"Botda oraliq: <b>{ap.get('ad_bot_interval_min', 15)} daqiqa</b> (bir foydalanuvchiga)",
                    _akb([[_btn("Umumiy: yoqish/o'chirish", "a:set:ads_enabled")],
                          [_btn("Botda", "a:set:ads_bot"), _btn("Saytda", "a:set:ads_site")],
                          [_btn(f"{m} daq", f"a:set:iv:{m}") for m in (5, 15, 30, 60)], _HOME]))


# ----------------------------------------------------------------------------------------------
# Reklama (VIP / admin ko'rmaydi)
# ----------------------------------------------------------------------------------------------


# ----------------------------------------------------------------------------------------------
# AI
# ----------------------------------------------------------------------------------------------


# ----------------------------------------------------------------------------------------------
# Generatsiya / tahrirlash vazifalari (alohida task'larda — webhook darhol 200 qaytaradi)
# ----------------------------------------------------------------------------------------------
_bg: set = set()


def _task_done(t: "asyncio.Task") -> None:
    """v82.9: an error inside a background job is logged at once (before: only «Task exception was never retrieved»,
    late and without Sentry), so a user who got no answer can be traced in the logs."""
    _bg.discard(t)
    if t.cancelled():
        return
    e = t.exception()
    if e is None:
        return
    name = getattr(t.get_coro(), "__qualname__", "task")
    _warn(f"task:{name}:{type(e).__name__}", f"fon vazifasi xatosi ({name}): {type(e).__name__}: {str(e)[:200]}")
    try:
        from backend.services import obs as _obs
        _obs.capture(e)
    except Exception:
        pass


def _spawn(coro) -> None:
    t = asyncio.create_task(coro)
    _bg.add(t)
    t.add_done_callback(_task_done)


async def _send(chat_id: int, text: str, kb: Optional[dict] = None) -> Optional[dict]:
    payload: Dict[str, Any] = {"chat_id": chat_id, "text": text[:4000], "parse_mode": "HTML", "disable_web_page_preview": True}
    if kb:
        payload["reply_markup"] = kb
    return await tg("sendMessage", **payload)


async def _edit(chat_id: int, msg_id: Optional[int], text: str, kb: Optional[dict] = None) -> None:
    if not msg_id:
        await _send(chat_id, text, kb)
        return
    payload: Dict[str, Any] = {"chat_id": chat_id, "message_id": msg_id, "text": text[:4000], "parse_mode": "HTML", "disable_web_page_preview": True}
    if kb:
        payload["reply_markup"] = kb
    await tg("editMessageText", **payload)


async def _screen(chat_id: int, msg_id: Optional[int], text: str, kb: Optional[dict] = None) -> None:
    """v113: a menu section: the tapped message itself changes (edit). Without a message (a command such as /balans)
    or when Telegram refuses the edit (too old a message) a new message is sent."""
    if msg_id:
        payload: Dict[str, Any] = {"chat_id": chat_id, "message_id": msg_id, "text": text[:4000], "parse_mode": "HTML",
                                   "disable_web_page_preview": True, "reply_markup": kb or {"inline_keyboard": []}}
        if await tg("editMessageText", **payload) is not None:
            return
    await _send(chat_id, text, kb)


# ----------------------------------------------------------------------------------------------
# Update ishlovi
# ----------------------------------------------------------------------------------------------
PPTX_MAX = 12 * 1024 * 1024


async def _download_tg_file(file_id: str, limit: int = PPTX_MAX) -> Optional[bytes]:
    info = await tg("getFile", file_id=file_id)
    path = (info or {}).get("file_path") if isinstance(info, dict) else None
    if not path or int((info or {}).get("file_size") or 0) > limit:
        return None
    try:
        r = await _http().get(f"https://api.telegram.org/file/bot{BOT_TOKEN}/{path}", timeout=httpx.Timeout(60.0, connect=8.0))
        if r.status_code == 200 and len(r.content) <= limit:
            return r.content
    except Exception as e:
        _warn("dl", f"fayl yuklab olinmadi: {type(e).__name__}")
    return None


_AD_REPORTS: dict = {}
_AD_FILE_CACHE: "OrderedDict[str, Tuple[bytes, str]]" = OrderedDict()
_AD_FILE_CACHE_MAX = 60 * 1024 * 1024


async def fetch_ad_file(file_id: str) -> Optional[Tuple[bytes, str]]:
    """Telegram'dagi video/rasmni (file_id) o'qib beradi — saytdagi reklama uchun. 20 MB gacha, keshlanadi."""
    hit = _AD_FILE_CACHE.get(file_id)
    if hit:
        _AD_FILE_CACHE.move_to_end(file_id)
        return hit
    info = await tg("getFile", file_id=file_id)
    path = (info or {}).get("file_path") if isinstance(info, dict) else None
    data = await _download_tg_file(file_id, 20 * 1024 * 1024)
    if not data:
        return None
    ext = (path or "").rsplit(".", 1)[-1].lower()
    mime = {"mp4": "video/mp4", "webm": "video/webm", "mov": "video/quicktime", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp"}.get(ext, "video/mp4")
    _AD_FILE_CACHE[file_id] = (data, mime)
    while sum(len(v[0]) for v in _AD_FILE_CACHE.values()) > _AD_FILE_CACHE_MAX and len(_AD_FILE_CACHE) > 1:
        _AD_FILE_CACHE.popitem(last=False)
    return data, mime


# ----------------------------------------------------------------------------------------------
# «✏️ Redaktorda ochish»: botga yuborilgan fayl VAQTINCHA (15 daqiqa) faqat RAM'da turadi, Mini App/brauzer uni
# imzolangan havola bilan oladi. Diskka yozilmaydi, bazaga tushmaydi.
# ----------------------------------------------------------------------------------------------
FILE_MAX = 15 * 1024 * 1024
FILE_TTL = 900
FILES_KEEP, FILES_BYTES = 40, 160 * 1024 * 1024
EDITABLE_RE = re.compile(r"\.(png|jpe?g|webp|gif|bmp|avif|mp4|webm|mov|m4v|ogv|ogg|pptx|pdf|html?)$", re.I)
_files: "OrderedDict[int, dict]" = OrderedDict()


def _files_sweep() -> None:
    now = time.time()
    for k in [k for k, v in _files.items() if v["exp"] < now]:
        _files.pop(k, None)
    while _files and (len(_files) > FILES_KEEP or sum(len(v["data"]) for v in _files.values()) > FILES_BYTES):
        _files.popitem(last=False)


def _file_put(cid: int, name: str, data: bytes) -> int:
    _files_sweep()
    key = secrets.randbelow(2 ** 31 - 1) + 1
    _files[key] = {"cid": int(cid), "name": name[:120], "data": data, "exp": time.time() + FILE_TTL}
    return key


def _file_url(cid: int, key: int) -> str:
    return f"{SITE_URL}/?src=tg&tgfile={_make_token('F', cid, key, FILE_TTL)}"


def _incoming_file(msg: dict) -> Optional[Tuple[str, str, int]]:
    """Xabardagi rasm/hujjat/video/GIF -> (file_id, fayl_nomi, hajmi) yoki None."""
    doc = msg.get("document")
    if isinstance(doc, dict) and doc.get("file_id"):
        return str(doc["file_id"]), str(doc.get("file_name") or "fayl"), int(doc.get("file_size") or 0)
    ph = msg.get("photo")
    if isinstance(ph, list) and ph and isinstance(ph[-1], dict):
        best = max((p for p in ph if isinstance(p, dict) and p.get("file_id")), key=lambda p: int(p.get("file_size") or 0), default=None)
        if best:
            return str(best["file_id"]), "foto.jpg", int(best.get("file_size") or 0)
    for key, nm in (("animation", "animatsiya.mp4"), ("video", "video.mp4")):
        v = msg.get(key)
        if isinstance(v, dict) and v.get("file_id"):
            return str(v["file_id"]), str(v.get("file_name") or nm), int(v.get("file_size") or 0)
    return None


async def _run_file(chat_id: int, user: dict, file_id: str, fname: str, size: int) -> None:
    st = _state(chat_id)
    _set_busy(st)
    try:
        if not EDITABLE_RE.search(fname):
            await _send(chat_id, "📎 Bu turdagi fayl muharrirda ochilmaydi.\nQo'llanadi: <b>rasm, GIF, video, PPTX, PDF, HTML</b>.", kb_reply())
            return
        if size and size > FILE_MAX:
            await _send(chat_id, "⚠️ Fayl katta — 15 MB gacha yuboring.", kb_reply())
            return
        sent = await _send(chat_id, "📎 <b>Fayl qabul qilinmoqda…</b>")
        mid = (sent or {}).get("message_id") if isinstance(sent, dict) else None
        data = await _download_tg_file(file_id, FILE_MAX)
        if not data:
            await _edit(chat_id, mid, "⚠️ Faylni yuklab bo'lmadi (15 MB dan oshmasin). Qayta yuboring.")
            return
        key = _file_put(chat_id, fname, data)
        n = len(data)
        data = None
        url = _file_url(chat_id, key)
        rows = [[{"text": "✏️ Redaktorda ochish", "web_app": {"url": url}}]]
        rows.append([{"text": "🌐 Brauzerda ochish", "url": url}])
        size_txt = f"{n / 1048576:.1f} MB" if n >= 1048576 else f"{max(1, n // 1024)} KB"
        await _edit(chat_id, mid, f"✅ <b>{esc(fname)}</b> ({size_txt}) qabul qilindi.\n"
                                  f"Muharrirda ochish uchun tugmani bosing. <i>Fayl {FILE_TTL // 60} daqiqa saqlanadi, so'ng o'chadi.</i>",
                    {"inline_keyboard": rows})
    except Exception as e:
        _warn("file", f"fayl qabuli xatosi: {type(e).__name__}: {str(e)[:140]}")
        await _send(chat_id, "⚠️ Faylni qabul qilib bo'lmadi. Keyinroq qayta urinib ko'ring.")
    finally:
        st["busy"] = False
        gc.collect()


# ----------------------------------------------------------------------------------------------
# v108: several pictures (+ a caption or a text right after them) are ONE request. Before, every picture of an
# album was a separate request: the 1st one got «Redaktorda ochish», the others «⏳ Oldingi so'rov hali
# bajarilmoqda», and the text after them became a separate topic without the pictures. Now the bot waits a moment
# (ALBUM_WAIT after the last picture), takes all pictures and the caption / text as the topic, and gives ONE
# button. The editor gets the pictures numbered #1, #2, … (the AI sees them and puts them on the slides).
# ----------------------------------------------------------------------------------------------
ALBUM_WAIT = 2.5              # seconds after the last picture / text before the pictures are taken
ALBUM_MAX = 10
ALBUM_TOPIC_WAIT = 10 * 60    # a text this soon after pictures without a caption = the topic for those pictures
IMAGE_RE = re.compile(r"\.(png|jpe?g|webp|bmp|avif)$", re.I)
_albums: "OrderedDict[int, dict]" = OrderedDict()


def _is_picture(msg: dict, fname: str) -> bool:
    """A photo, or an image sent as a file (GIF / video / PPTX / PDF keep the old one-file way)."""
    return bool(msg.get("photo")) or (bool(msg.get("document")) and bool(IMAGE_RE.search(fname or "")))


def _album_put(cid: int, keys: List[int]) -> int:
    now = time.time()
    for k in [k for k, v in _albums.items() if v["exp"] < now]:
        _albums.pop(k, None)
    while len(_albums) > FILES_KEEP:
        _albums.popitem(last=False)
    key = secrets.randbelow(2 ** 31 - 1) + 1
    _albums[key] = {"cid": int(cid), "keys": list(keys), "exp": now + FILE_TTL}
    return key


def _album_url(cid: int, key: int, topic: str = "") -> str:
    lang = _ctx_lang.get()
    u = f"{SITE_URL}/?src=tg&tgalbum={_make_token('A', cid, key, FILE_TTL)}" + (f"&lang={lang}" if lang else "")
    return u + (f"&topic={quote(topic[:500], safe='')}" if topic else "")


def _nums(n: int) -> str:
    return ", ".join(f"#{i}" for i in range(1, n + 1))


def album_text(n: int, topic: str = "") -> str:
    head = f"✅ <b>{n} ta rasm</b> qabul qilindi: {_nums(n)}\n" if n > 1 else "✅ <b>Rasm</b> qabul qilindi: #1\n"
    if topic:
        t = topic if len(topic) <= 120 else topic[:117] + "…"
        return (head + f"✨ Mavzu: <b>«{esc(t)}»</b>\n"
                "AI slaydlarni shu rasmlar bilan yasaydi.\n"
                "Boshlash uchun tugmani bosing 👇")
    return (head + "Endi mavzuni yozing — AI slaydlarni shu rasmlar bilan yasaydi.\n"
            "<i>Masalan: «Shu rasmlar haqida, 5 ta slayd»</i>\n"
            "Yoki rasmlarni hozir muharrirda oching 👇")


def kb_album(cid: int, key: int, topic: str = "") -> dict:
    btn = "🚀 Slaydni yaratish" if topic else "✏️ Muharrirda ochish"
    return {"inline_keyboard": [[_wa(btn, _album_url(cid, key, topic))]]}


async def _album_add(chat_id: int, user: dict, incoming: Tuple[str, str, int], caption: str, mg: str = "") -> None:
    st = _state(chat_id)
    al = st.get("alb")
    if not al or al.get("done"):
        al = st["alb"] = {"items": [], "topic": "", "gen": 0, "mg": ""}
        st.pop("alb_wait", None)
    if mg:
        al["mg"] = mg
    if len(al["items"]) < ALBUM_MAX:
        al["items"].append(incoming)
    if caption and not al["topic"]:
        al["topic"] = " ".join(caption.split())[:500]
    al["gen"] += 1
    _spawn(_album_flush(chat_id, al, al["gen"]))


def _album_take_text(chat_id: int, text: str) -> bool:
    """A text while pictures are still being collected = their topic. True if the text was taken."""
    al = _state(chat_id).get("alb")
    if not al or al.get("done"):
        return False
    if not al["topic"]:
        al["topic"] = " ".join(text.split())[:500]
    al["gen"] += 1
    _spawn(_album_flush(chat_id, al, al["gen"]))
    return True


async def _album_flush(chat_id: int, al: dict, gen: int) -> None:
    await asyncio.sleep(ALBUM_WAIT)
    if al.get("gen") != gen or al.get("done"):
        return                                           # another picture / the text came: that one finishes
    al["done"] = True
    st = _state(chat_id)
    items, topic = al["items"], al["topic"]
    try:
        sent = await _send(chat_id, f"📥 <b>{len(items)} ta rasm qabul qilinmoqda…</b>" if len(items) > 1 else "📥 <b>Rasm qabul qilinmoqda…</b>")
        mid = (sent or {}).get("message_id") if isinstance(sent, dict) else None
        keys = []
        for file_id, fname, size in items:
            if size and size > FILE_MAX:
                continue
            data = await _download_tg_file(file_id, FILE_MAX)
            if data:
                keys.append(_file_put(chat_id, fname, data))
            data = None
        if not keys:
            await _edit(chat_id, mid, "⚠️ Rasmlarni yuklab bo'lmadi (har biri 15 MB dan oshmasin). Qayta yuboring.")
            return
        key = _album_put(chat_id, keys)
        _funnel("album_topic" if topic else "album")
        await _edit(chat_id, mid, album_text(len(keys), topic), kb_album(chat_id, key, topic))
        if not topic:
            st["alb_wait"] = {"key": key, "n": len(keys), "ts": time.time()}
    except Exception as e:
        _warn("album", f"rasmlar qabuli xatosi: {type(e).__name__}: {str(e)[:140]}")
        await _send(chat_id, "⚠️ Rasmlarni qabul qilib bo'lmadi. Keyinroq qayta urinib ko'ring.")
    finally:
        gc.collect()


async def _album_topic(chat_id: int, text: str) -> bool:
    """A text soon after pictures without a caption: the topic for those pictures (one new message, one button)."""
    st = _state(chat_id)
    w = st.get("alb_wait")
    if not w:
        return False
    st.pop("alb_wait", None)
    a = _albums.get(w["key"])
    if time.time() - w["ts"] > ALBUM_TOPIC_WAIT or not a or a["exp"] < time.time():
        return False
    topic = " ".join(text.split())[:500]
    _funnel("album_topic")
    await _send(chat_id, album_text(w["n"], topic), kb_album(chat_id, w["key"], topic))
    return True


async def _show_balance(cid: int, user: dict, mid: Optional[int] = None) -> None:
    i = await _balance_info(user)
    if not i:
        await _screen(cid, mid, "⚠️ Hozir balansni o'qib bo'lmadi. Birozdan keyin qayta urinib ko'ring.", {"inline_keyboard": [_back_row()]})
        return
    await _screen(cid, mid, await _credits_text(user), kb_balance(i))


async def _do_buy(cid: int, user: dict, product: str = "pack") -> None:
    res: Dict[str, Any] = {}
    try:
        uid, email = await _ensure_uid(user)
        fn = _deps.get("checkout")
        # v78: ichki tg<ID>@t.me manzili Dodo'ga YUBORILMAYDI. Avval to'lovda kiritilgan email bo'lsa (chek uchun) — shu,
        # bo'lmasa bo'sh: Dodo to'lov oynasining o'zi email so'raydi (chek o'sha manzilga boradi).
        pay_email = "" if email.endswith("@" + TG_EMAIL_DOMAIN) else email
        if not pay_email:
            pay_email = await asyncio.to_thread(_contact_email_sync, uid)
        res = await fn(uid, pay_email, SITE_URL, "pack", telegram_id=int(user["id"])) if fn else {"error": "no_checkout"}
    except Exception as e:
        _warn("buy", f"checkout xatosi: {type(e).__name__}: {str(e)[:140]}")
        res = {"error": f"{type(e).__name__}: {str(e)[:120]}"}
    if res.get("url"):
        try:                                            # v81.4: birlik -> Tez / Chuqur varaq (admin paneldagi tarif)
            units = int(res.get("pages") or 0) * int(_deps.get("UNIT") or 20)
            fast_p, deep_p = units // _page_units("fast"), units // _page_units("deep")
            pages_txt = f"{fast_p} Tez varaq (= {deep_p} Chuqur)"
        except Exception:
            pages_txt = f"{res.get('pages')} varaq"
        info = f"💎 <b>{pages_txt}</b>" + (f" — <b>${res.get('price')}</b>" if res.get("price") else "")
        await _send(cid, f"🧾 {info}\nTo'lovdan so'ng varaqlar darhol qo'shiladi.\n<i>Chek uchun email to'lov oynasida so'raladi.</i>",
                    {"inline_keyboard": [[{"text": "💳 To'lovga o'tish", "url": res["url"]}], [_btn("⬅️ Orqaga", "bal")]]})
        return
    # xato: oddiy foydalanuvchiga mayin matn, ADMINGA — aniq sabab
    reason = str(res.get("error") or "") + ((" — " + str(res.get("hint"))) if res.get("hint") else "")
    adm = _deps.get("admin")
    if adm and adm.is_tg_admin(user.get("id")):
        await _send(cid, f"🛠 <b>To'lov sozlanmagan</b> (faqat sizga ko'rinadi)\n<code>{esc(reason[:600])}</code>\n\n"
                         "Tekshiring: DODO_PAYMENTS_API_KEY, DODO_PRODUCT_ID, DODO_WEBHOOK_SECRET.\n"
                         "Vaqtincha: /give ID SON bilan varaq bering.", kb_main())
        return
    await _send(cid, "⚙️ To'lov hozircha ishlamayapti. Birozdan keyin urinib ko'ring.", kb_main())


def _contact_email_sync(uid: str) -> str:
    """v78: Telegram foydalanuvchisi oldingi to'lovda kiritgan email (chek uchun). Yo'q bo'lsa ''."""
    sb = _sb()
    if not sb:
        return ""
    try:
        r = sb.table("user_usage").select("contact_email").eq("user_id", str(uid)).limit(1).execute()
        e = str(((r.data or [{}])[0] or {}).get("contact_email") or "").strip()
        return e if ("@" in e and not e.lower().endswith("@" + TG_EMAIL_DOMAIN)) else ""
    except Exception:
        return ""


async def _link_help(cid: int, mid: Optional[int] = None, back: str = "home") -> None:
    url = f"{SITE_URL}/?tglink={_make_token('L', cid, 0, LINK_TTL)}"
    await _screen(
        cid, mid,
        "🔗 <b>Sayt akkauntini ulash</b> (Google)\n\n1️⃣ Pastdagi tugmani bosing — sayt ochiladi\n2️⃣ Google bilan kiring — ulash <b>o'zi</b> tugaydi ✅\n\n"
        "<i>Telegram ichida Google kirishga ruxsat bermasa: havolani ⋮ → «Brauzerda ochish» orqali oching.</i>\n"
        "Yoki saytda: ⚙️ Sozlamalar → <b>«Telegram botni ulash»</b> (bir bosish).",
        {"inline_keyboard": [[{"text": "🌐 Saytda ulash", "url": url}], [_btn(BACK_BTN, back)]]},
    )


UNLINKED_TEXT = ("🔌 Sayt akkauntingiz (Google) bu Telegram'dan <b>uzildi</b>.\n"
                 "Sotib olingan varaqlar Google akkauntingizda qoladi — saytda Google bilan kirsangiz ishlatasiz. "
                 "Bot endi alohida Telegram akkauntida ishlaydi (kunlik bepul varaqlar bilan).\n"
                 "Qayta ulash: «⚙️ Sozlamalar» → «Google akkauntni ulash».")


def _linked_text(res: dict) -> str:
    extra = f"\n💎 Botdagi {_fmt_pages(res['moved_pages'])} pullik varaq sayt akkauntingizga qo'shildi." if res.get("moved_pages") else ""
    return (f"✅ <b>Ulandi!</b> Sayt akkauntingiz ({esc(_mask_email(res['email']))}) bilan balans endi <b>bitta</b>: "
            f"botda ham, saytda ham sotib olingan varaqlar shu yerga tushadi.{extra}\n"
            "<i>Kunlik bepul varaqlar qo'shilmaydi — bitta akkaunt, bitta kunlik limit.</i>\n\n"
            "Mavzuni yozing — AI taqdimot tayyorlaydi 👇")


async def _do_link(cid: int, user: dict, code: str) -> bool:
    res = await asyncio.to_thread(_link_consume_sync, user, code)
    if res.get("ok"):
        got = res
        res = await _link_apply(got["tid"], got["user_id"], got["email"])
        if not res.get("ok"):                                  # v69: one retry (short DB / network hiccup)
            await asyncio.sleep(1.5)
            res = await _link_apply(got["tid"], got["user_id"], got["email"])
        if not res.get("ok"):
            await asyncio.to_thread(_link_code_restore_sync, got)
    if res.get("ok"):
        await _send(cid, _linked_text(res), kb_home())   # v113: the full main menu after linking
        await _claim_pending_ref(cid, user)               # do'st havolasi bilan kelgan bo'lsa — endi bonus hisoblanadi
        return True
    elif res.get("error") == "db":
        await _send(cid, "⚙️ Ulashni hozir bajarib bo'lmadi. 1 daqiqadan keyin saytdagi o'sha tugmani qayta bosing — kod hali ishlaydi.")
    else:
        await _send(cid, "❌ Kod noto'g'ri yoki eskirgan (30 daqiqa yashaydi). Saytda «Telegram botni ulash» ni bosib yangi kod oling.")


def _ref_api() -> dict:
    try:
        from backend import community
        return community.api
    except Exception:
        return {}


_REF_RE = re.compile(r"^[A-Za-z0-9]{6,12}$")


async def _show_invite(cid: int, user: dict, mid: Optional[int] = None) -> None:
    api = _ref_api()
    if not api.get("stats"):
        await _screen(cid, mid, "⚙️ Taklif tizimi hozircha mavjud emas.", {"inline_keyboard": [_back_row()]})
        return
    try:
        uid, email = await _ensure_uid(user)
    except Exception:
        await _send(cid, "⚠️ Akkauntni ochib bo'lmadi. Birozdan keyin urinib ko'ring.")
        return
    r = await api["stats"](uid)
    if r.get("error"):
        await _screen(cid, mid, "⚙️ Taklif tizimi hozir ishlamayapti. Keyinroq urinib ko'ring.", {"inline_keyboard": [_back_row()]})
        return
    code = r["code"]
    uname = await _bot_username()
    bot_link = f"https://t.me/{uname}?start=ref_{code}" if uname else f"{SITE_URL}/?ref={code}"
    site_link = f"{SITE_URL}/?ref={code}"
    per = r.get("bonus_per_friend", 15)
    text = (f"🎁 <b>Do'st taklif qiling — har biri uchun +{per} varaq</b>\n"
            f"Do'stingiz havolangiz orqali botga (yoki saytga) kirsa, balansingizga {per} ta pullik varaq qo'shiladi.\n\n"
            f"🤖 Bot havolasi:\n<code>{esc(bot_link)}</code>\n\n🌐 Sayt havolasi:\n<code>{esc(site_link)}</code>\n\n"
            f"👥 Taklif qilinganlar: <b>{r.get('invited', 0)}</b> · 🎉 Olingan bonus: <b>+{r.get('bonus_total', 0)}</b> varaq")
    share = f"https://t.me/share/url?url={quote(bot_link, safe='')}&text={quote('Slide Studio — AI bilan slayd yarating. Mening havolam orqali kiring:', safe='')}"
    await _screen(cid, mid, text, {"inline_keyboard": [[{"text": "📤 Do'stga yuborish", "url": share}], _back_row()]})


async def _claim_ref(cid: int, user: dict, code: str, quiet: bool = False) -> None:
    api = _ref_api()
    if not api.get("claim") or not _REF_RE.match(code or ""):
        return
    try:
        uid, _email = await _ensure_uid(user)
        r = await api["claim"](uid, None, code)
    except Exception as e:
        _warn("ref", f"taklif xatosi: {str(e)[:100]}")
        return
    if r.get("ok"):
        await _send(cid, "🎉 Taklif qabul qilindi! Sizni taklif qilgan do'stingizga bonus varaqlar berildi. Xush kelibsiz!")
    elif not quiet and r.get("error"):
        await _send(cid, f"ℹ️ {esc(r['error'])}")


# v69: a friend's invite code waits until the new user links Google. It used to live ONLY in the chat RAM state
# (dropped after 3 h idle, on a restart / redeploy, or when many chats push it out) — the inviter lost the bonus.
# Now it is also kept in the DB (tg_pending_refs, SUPABASE_SCHEMA.sql section 15). Without that table: RAM as before.
def _ref_pending_save_sync(tid: int, code: str) -> None:
    sb = _sb()
    if not sb:
        return
    try:
        sb.table("tg_pending_refs").upsert({"tg_id": int(tid), "code": str(code)[:16], "created_at": _now_iso()}).execute()
    except Exception as e:
        _warn("ref-save", f"tg_pending_refs (SUPABASE_SCHEMA.sql 15-bo'lim): {str(e)[:100]}")


def _ref_pending_pop_sync(tid: int) -> str:
    sb = _sb()
    if not sb:
        return ""
    try:
        r = sb.table("tg_pending_refs").delete().eq("tg_id", int(tid)).execute()
        rows = r.data or []
        return str(rows[0].get("code") or "") if rows else ""
    except Exception:
        return ""


async def _claim_pending_ref(cid: int, user: dict) -> None:
    """After Google is linked (in the bot OR on the website): count the waiting invite, if there is one."""
    pend = _state(cid).pop("ref", None)
    saved = await asyncio.to_thread(_ref_pending_pop_sync, int(user["id"]))
    pend = pend or saved
    if pend:
        await _claim_ref(cid, user, pend, quiet=True)


async def _handle_ref_start(cid: int, user: dict, code: str) -> None:
    st = _state(cid)
    code = (code or "").strip().upper()
    if not _REF_RE.match(code):
        return
    try:
        await _ensure_uid(user)                 # v78: mustaqil Telegram akkaunti darhol — bonus ham darhol
    except Exception:
        st["ref"] = code                        # baza vaqtincha javob bermadi — keyingi safar hisoblanadi
        await asyncio.to_thread(_ref_pending_save_sync, int(user["id"]), code)
        return
    await _claim_ref(cid, user, code)


async def _show_settings(cid: int, user: dict, mid: Optional[int] = None) -> None:
    st = _state(cid)
    try:
        info = await asyncio.wait_for(_balance_info(user), timeout=6)
    except Exception:
        info = None
    bal = f"\n{_balance_block(info)}" if info else ""
    if info and info.get("linked"):                  # bitta tugma: ulangan bo'lsa — uzish, aks holda — ulash
        acc = f"\n🔗 Google: <b>ulangan</b> ({esc(_mask_email(info['email']))})"
        first = [_btn("🔓 Google'ni uzish", "unl")]
    else:
        acc = "\n🔗 Google: <b>ulanmagan</b> (ixtiyoriy)"
        first = [_btn("🔗 Google ulash", "linkinfo:set")]
    text = f"⚙️ <b>Sozlamalar</b>{bal}{acc}"
    kb = {"inline_keyboard": [
        first,
        [_btn(SUP_BTN, "sup:set")],                  # v114: «Balans» removed (it is in the main menu)
        [_btn("🌐 Til / Язык / Language", "langpick:set")],
        _back_row(),
    ]}
    await _screen(cid, mid, text, kb)


async def _menu_action(cid: int, user: dict, action: str) -> None:
    st = _state(cid)
    if action in ("new", "my"):
        _funnel("new_btn")
        st["ui"] = None
        await _send(cid, LITE_NEW_TEXT, kb_lite_new())
    elif action == "bal":
        await _show_balance(cid, user)
    elif action == "site":
        await _send(cid, f"🌐 {esc(SITE_URL)}", kb_main())
    elif action == "set":
        await _show_settings(cid, user)
    elif action == "about":
        await _send_guide(cid)
    elif action == "inv":
        await _show_invite(cid, user)


async def _handle_callback(cb: dict) -> None:
    cid = (cb.get("message") or {}).get("chat", {}).get("id")
    mid = (cb.get("message") or {}).get("message_id")
    user = cb.get("from") or {}
    data = str(cb.get("data") or "")
    limited = isinstance(cid, int) and _limited(cid, 14)
    if limited:      # v82.4: too many taps — say so (before: the button silently «did nothing»)
        await tg("answerCallbackQuery", callback_query_id=cb.get("id"),
                 text=i18n.translate(TAP_TOO_FAST, _cur_lang(cid)))
        return
    await tg("answerCallbackQuery", callback_query_id=cb.get("id"))
    if not isinstance(cid, int) or not isinstance(user.get("id"), int):
        return
    st = _state(cid)
    await _use_lang(user)
    _activity(user)
    if data.startswith("lang:") and data.endswith(":set"):       # v114: chosen in «Sozlamalar» -> settings, new language
        lang = i18n.norm_lang(data[5:-4]) or "uz"
        tid = int(user["id"])
        await asyncio.to_thread(_lang_save_sync, tid, lang)
        _lang_remember(tid, lang)
        _ctx_lang.set(lang)
        if _https():
            await tg("setChatMenuButton", chat_id=cid, menu_button=_menu_button())
        await _show_settings(cid, user, mid)
        return
    if data.startswith("lang:"):
        await _choose_lang(cid, mid, user, data[5:])
        return
    if data == "langpick:set":
        rows = [[_btn(i18n.NAMES[l], f"lang:{l}:set")] for l in i18n.LANGS] + [[_btn(BACK_BTN, "set")]]
        await _screen(cid, mid, i18n.PICK_TEXT, {"inline_keyboard": rows})
        return
    if data == "langpick":
        await _send(cid, i18n.PICK_TEXT, i18n.picker_markup())
        return
    if data.startswith("a:"):
        await _admin_cb(cid, mid, user, data)
        return
    if data == "sup":
        await _support_open(cid, user)
        return
    if data in ("sup:set", "sup:about"):
        await _support_open(cid, user, mid, data[4:])
        return
    if data.startswith("sup_x"):
        # v114: cancel / back — the same message goes back (settings, «Bot haqida» or the main menu); before it said
        # «Bekor qilindi.» and the user was left without any menu
        st.pop("sup_await", None)
        back = data[6:]
        if back == "set":
            await _show_settings(cid, user, mid)
        elif back == "about":
            await _send_guide(cid, mid)
        else:
            await _show_home(cid, user, mid)
        return
    if data == "home":
        await _show_home(cid, user, mid)
    elif data in ("credits", "bal"):
        await _show_balance(cid, user, mid)
    elif data == "inv":
        await _show_invite(cid, user, mid)
    elif data == "buy":
        await _do_buy(cid, user, "pack")
    elif data in ("pro", "buypro"):                      # eski xabarlardagi Pro tugmalari
        await _show_balance(cid, user, mid)
    elif data == "linkinfo":                             # from «Balans» -> back to the balance
        await _link_help(cid, mid, "bal")
    elif data == "linkinfo:set":                         # v114: from «Sozlamalar» -> back to the settings
        await _link_help(cid, mid, "set")
    elif data == "unl":
        await _screen(cid, mid, UNLINK_ASK, kb_unlink_ask())
    elif data in ("unl_yes", "unl_tg"):                  # v112: the user chooses where the paid pages stay
        await tg("editMessageReplyMarkup", chat_id=cid, message_id=mid, reply_markup={"inline_keyboard": []})
        to_tg = data == "unl_tg"
        ok, moved = await _unlink_keep(int(user["id"]), user, to_tg)
        if ok:                                           # v111: the main menu comes back with the message
            await _send(cid, unlinked_text(to_tg, moved), kb_home())
        else:
            await _send(cid, "⚙️ Hozir bajarib bo'lmadi. Keyinroq urinib ko'ring.")
    elif data == "unl_no":                               # v113: «Yo'q» — back to the settings in the same message
        await _show_settings(cid, user, mid)
    elif data == "dismiss":
        await tg("editMessageReplyMarkup", chat_id=cid, message_id=mid, reply_markup={"inline_keyboard": []})
    elif data == "about":
        await _send_guide(cid, mid)
    elif data == "set":
        await _show_settings(cid, user, mid)
    else:
        # v102: eski xabarlardagi slayd tugmalari (qayta yaratish, tahrir, dizayn, rasm, «Slaydlarim» ...) — slayd endi
        # muharrirda (Mini App) yasaladi va tahrirlanadi
        await _menu_action(cid, user, "new")


SMALLTALK_PAUSE = 1.0          # tests set 0


async def _send_guide(cid: int, mid: Optional[int] = None) -> None:
    """v83: «ℹ️ Bot haqida»: imkoniyatlar, 3 kunlik saqlash qoidasi va qisqa yo'riqnoma (saytdagi bilan bir xil matn)."""
    try:
        deep_min = int(_deps["usage_payload"]({}).get("deep_min_paid_pages", 10))
    except Exception:
        deep_min = 10
    # v113: «Bot haqida» — a report button (complaint / idea to the admin) and «Orqaga» instead of «Yangi slayd»
    await _screen(cid, mid, _smalltalk.guide_text(_cur_lang(cid), deep_min),
                  {"inline_keyboard": [[_btn(REPORT_BTN, "sup:about")], _back_row()]})


async def _show_home(cid: int, user: dict, mid: Optional[int] = None) -> None:
    """v113: «⬅️ Orqaga» — the same message becomes the main menu again (the /start text with the balance)."""
    _state(cid)["ui"] = None
    _state(cid).pop("sup_await", None)
    try:
        info = await asyncio.wait_for(_balance_info(user), timeout=WELCOME_WAIT_SEC)
    except Exception:
        info = None
    await _screen(cid, mid, _welcome_text(user.get("first_name") or "", info), kb_home())


async def _smalltalk_reply(cid: int, user: dict, st: dict, talk: dict) -> None:
    """v83.1: salom / rahmat / xayr / «nima qila olasan» — har safar BITTA standart javob (bot kabi, AI tokenisiz).
    Salomga doim asosiy salom (balans + menyu) — sayt ham xuddi shu matnni beradi (js/59_smalltalk.js)."""
    in_new = st.get("ui") in ("new", "edit") and not _new_expired(st)
    if talk["intent"] == "greet" and not in_new:
        await _send_welcome(cid, user)
        return
    lang = _cur_lang(cid)
    text = _smalltalk.reply("greet" if talk["intent"] == "greet" else talk["intent"], lang)
    kb = None if in_new else {"inline_keyboard": [[_btn("🆕 Yangi slayd", "new")]]}
    try:                                         # «yozmoqda…» and a short natural pause
        await tg("sendChatAction", chat_id=cid, action="typing")
        await asyncio.sleep(min(1.0, 0.35 + len(text) / 600) * SMALLTALK_PAUSE)
    except Exception:
        pass
    await _send(cid, text, kb)


async def _handle_text(chat_id: int, user: dict, text: str) -> None:
    """v102: bot slaydni o'zi yasamaydi — mavzu Mini App (muharrir) ga yuboriladi; salom/rahmat — tekin standart javob."""
    st = _state(chat_id)
    act = MENU.get(text.strip())
    if act:
        st.pop("sup_await", None)
        await _menu_action(chat_id, user, act)
        return
    if st.get("sup_await"):                               # v70: «💬 Adminga yozish» dan keyingi xabar — adminga
        await _support_take(chat_id, user, text)
        return
    if _album_take_text(chat_id, text) or await _album_topic(chat_id, text):   # v108: the topic for the pictures
        return
    st["ui"] = None
    talk = _smalltalk.classify(text) or ({"intent": "greet", "lang": ""} if GREETING_RE.match(text) else None)
    if talk:
        await _smalltalk_reply(chat_id, user, st, talk)
        return
    topic = " ".join(text.split())[:500]
    _funnel("topic_lite")
    await _send(chat_id, lite_topic_text(topic), kb_lite_topic(topic))


async def _choose_lang(cid: int, mid: Optional[int], user: dict, code: str) -> None:
    """Til tugmasi bosildi: saqlaymiz, menyu va Mini App tugmasini shu tilda qayta yuboramiz."""
    lang = i18n.norm_lang(code) or "uz"
    tid = int(user["id"])
    await asyncio.to_thread(_lang_save_sync, tid, lang)
    _lang_remember(tid, lang)
    _ctx_lang.set(lang)
    if mid:
        await tg("editMessageText", chat_id=cid, message_id=mid, text="✅ " + i18n.NAMES[lang], reply_markup={"inline_keyboard": []})
    if _https():                                              # shu chat uchun «Muharrir» tugmasi ham shu tilda ochilsin
        await tg("setChatMenuButton", chat_id=cid, menu_button=_menu_button())
    st = _state(cid)
    arg = st.pop("start_arg", None) or ""
    if arg.lower().startswith("link_"):
        await _do_link(cid, user, arg[5:])
    elif arg.lower().startswith("ref_"):
        await _handle_ref_start(cid, user, arg[4:])
    await _send_welcome(cid, user)


async def _drop_old_keyboard(chat_id: int) -> None:
    """Shu chatning chapdagi «✨ Muharrir» tugmasini yangi nom / tilga o'tkazadi (orqa fonda, javobni kuttirmaydi).
    v83: the «⌛» helper message (sent and deleted to close the very old v74 reply keyboard) is gone: the state lives in
    RAM, so after every server sleep / restart the first message of a returning user flashed «⌛» for a second."""
    st = _state(chat_id)
    if st.get("kb_dropped"):
        return
    st["kb_dropped"] = True
    if _https():
        await tg("setChatMenuButton", chat_id=chat_id, menu_button=_menu_button())


WELCOME_WAIT_SEC = 0.4          # the balance line is included if it is ready this fast; otherwise added in place


async def _send_welcome(chat_id: int, user: dict) -> None:
    """v78: mustaqil Telegram akkaunti shu yerda ochiladi (yo'q bo'lsa) — boshlang'ich bepul balans bilan.
    v83: the text comes AT ONCE (first message after a long pause too). If the account / balance is not read within
    WELCOME_WAIT_SEC, the welcome is sent without it and the balance line is added to the SAME message a moment later."""
    _state(chat_id)["ui"] = None
    name = user.get("first_name") or ""
    _spawn(_drop_old_keyboard(chat_id))
    task = asyncio.ensure_future(_balance_info(user))
    info = None
    try:
        info = await asyncio.wait_for(asyncio.shield(task), timeout=WELCOME_WAIT_SEC)
    except Exception:
        info = None
    sent = await _send(chat_id, _welcome_text(name, info), kb_home())
    if info is not None:
        return
    mid = sent.get("message_id") if isinstance(sent, dict) else None

    async def _late():
        try:
            late = await asyncio.wait_for(task, timeout=6)
        except Exception:
            return
        if late and mid:
            await _edit(chat_id, mid, _welcome_text(name, late), kb_home())
    if mid:
        _spawn(_late())
    else:
        task.cancel()


async def handle_update(data: dict) -> None:
    cb = data.get("callback_query")
    if cb:
        await _handle_callback(cb)
        return

    msg = data.get("message")
    if not msg:
        return
    chat = msg.get("chat") or {}
    if chat.get("type") != "private":          # guruh/kanalda jim turamiz
        return
    chat_id = chat.get("id")
    user = msg.get("from") or {}
    if not isinstance(chat_id, int) or user.get("is_bot") or not isinstance(user.get("id"), int):
        return
    _mg = msg.get("media_group_id")                # v108: the pictures of one album count once (up to 10 in a second)
    if not (_mg and (_state(chat_id).get("alb") or {}).get("mg") == str(_mg)) and _limited(chat_id):
        return
    await _use_lang(user)
    _activity(user)

    if _is_admin(user):
        _ast = _state(chat_id)
        if not (_ast.get("adm") or {}).get("await"):
            _d = _adm_disk_load(chat_id)         # qayta ishga tushgan bo'lsa — qoralama diskdan tiklanadi
            if _d and _d.get("await"):
                _ast["adm"] = _d
        if (_ast.get("adm") or {}).get("await") and await _admin_input(chat_id, user, msg, _ast):
            return

    _sst = _state(chat_id)
    if _sst.get("sup_await") and not (msg.get("text") or "").startswith("/"):
        _media = _support_media(msg)
        if _media:                              # v83: «💬 Adminga yozish» — a screenshot / voice goes to the admin
            await _support_take(chat_id, user, "", _media, msg.get("message_id"))
            return

    incoming = _incoming_file(msg)
    if incoming and _is_picture(msg, incoming[1]):        # v108: pictures (+ caption) are collected into one request
        await _album_add(chat_id, user, incoming, str(msg.get("caption") or ""), str(msg.get("media_group_id") or ""))
        return
    if incoming:
        if _is_busy(_state(chat_id)):
            await _send(chat_id, "⏳ Oldingi so'rov hali bajarilmoqda — biroz kuting.")
        else:
            _spawn(_run_file(chat_id, user, *incoming))
        return

    text = (msg.get("text") or "").strip()
    if not text:
        if msg.get("voice") or msg.get("audio") or msg.get("video_note"):
            await _send(chat_id, "🎤 Ovozli xabarni hozircha tushunmayman. Mavzuni <b>matn</b> bilan yozing, masalan: "
                                 "<i>«Sun'iy intellekt kelajagi»</i>.\nAdminga ovozli xabar yubormoqchi bo'lsangiz: "
                                 "<b>⚙️ Sozlamalar → 💬 Adminga yozish</b>.", kb_reply())
            return
        await _send(chat_id, "Mavzuni <b>matn</b> ko'rinishida yozib yuboring, masalan: <i>«Sun'iy intellekt kelajagi»</i>.\nRasm yuborsangiz — AI uni ko'radi (matnini o'qiydi, savolingizga javob beradi, shu rasm bo'yicha slayd yasaydi). Fayl yuborsangiz — muharrirda ochib beraman.", kb_reply())
        return

    if text.startswith("/"):
        parts = text.split(maxsplit=1)
        cmd = parts[0].split("@")[0].lower()
        arg = parts[1].strip() if len(parts) > 1 else ""
        st = _state(chat_id)
        if cmd == "/start":
            _funnel("start")
            st["ui"] = None
            if not await _saved_lang(int(user["id"])):          # v78: til so'ralmaydi — Telegram tilidan (/lang bilan o'zgaradi)
                lang = i18n.guess(user.get("language_code"))
                await asyncio.to_thread(_lang_save_sync, int(user["id"]), lang)
                _lang_remember(int(user["id"]), lang)
                _ctx_lang.set(lang)
            if arg.lower().startswith("link_"):               # ixtiyoriy: SAYTdagi Google foydalanuvchi o'zi «Telegram» ni bossa
                if await _do_link(chat_id, user, arg[5:]):
                    return                                    # v111: «✅ Ulandi!» is the greeting (before: 2 messages)
            elif arg.lower().startswith("ref_"):              # do'st havolasi: t.me/bot?start=ref_KOD
                await _handle_ref_start(chat_id, user, arg[4:])
            await _send_welcome(chat_id, user)
        elif cmd in ("/lang", "/language", "/til", "/язык"):
            st["start_arg"] = None
            await _send(chat_id, i18n.PICK_TEXT, i18n.picker_markup())
        elif cmd == "/help":
            await _send(chat_id, HELP, kb_home())
        elif cmd == "/new":
            await _menu_action(chat_id, user, "new")
        elif cmd in ("/my", "/slides", "/clear", "/tozalash"):
            await _menu_action(chat_id, user, "new")
        elif cmd in ("/credits", "/kredit", "/kreditlar", "/balance", "/balans"):
            await _show_balance(chat_id, user)
        elif cmd in ("/invite", "/taklif", "/referral"):
            await _show_invite(chat_id, user)
        elif cmd == "/buy":
            await _do_buy(chat_id, user, "pack")
        elif cmd == "/pro":
            await _show_balance(chat_id, user)
        elif cmd == "/id":
            await _send(chat_id, f"🆔 Sizning Telegram ID: <code>{int(user['id'])}</code>")
        elif cmd in ADMIN_CMDS or cmd == "/admin":
            await _admin_command(chat_id, user, cmd, arg)
        elif cmd == "/link":
            if arg:
                await _do_link(chat_id, user, arg)
            else:
                await _link_help(chat_id)
        elif cmd == "/unlink":
            if await asyncio.to_thread(_linked_sync, int(user["id"])):    # v112: asks where the paid pages stay
                await _send(chat_id, UNLINK_ASK, kb_unlink_ask())
            else:
                await _send(chat_id, "ℹ️ Bu Telegram hech qanday Google akkauntga ulanmagan.", kb_home())
        elif cmd == "/site":
            await _menu_action(chat_id, user, "site")
        elif cmd in ("/support", "/yordam", "/admin_yoz"):
            await _support_open(chat_id, user)
        elif cmd in ("/settings", "/sozlamalar"):
            await _menu_action(chat_id, user, "set")
        elif cmd in ("/about", "/bot"):
            await _menu_action(chat_id, user, "about")
        else:
            await _send(chat_id, "Bunday buyruq mavjud emas.", kb_reply())
        return

    if re.fullmatch(r"(?i)\s*admin(\s*panel)?\s*[!.]?\s*", text):          # «admin» — faqat haqiqiy adminga menyu ochiladi
        if _is_admin(user):
            await _admin_command(chat_id, user, "/admin", "")
            return
        # admin bo'lmasa — oddiy matn sifatida davom etadi (hech narsa oshkor bo'lmaydi)
    await _handle_text(chat_id, user, text)


async def _warm_account(user: dict) -> None:
    try:
        await _ensure_uid(user)
    except Exception as e:
        _warn("warm", f"akkaunt tayyorlanmadi: {str(e)[:120]}")


async def _safe_handle(data: dict) -> None:
    try:
        await asyncio.wait_for(handle_update(data), timeout=60)
    except asyncio.TimeoutError:
        _warn("timeout", "update ishlovi vaqtdan oshdi")
    except Exception as e:
        _warn("handle", f"update xatosi: {type(e).__name__}: {str(e)[:150]}")


# ----------------------------------------------------------------------------------------------
# One worker handles the bot (gunicorn runs several workers in one container).
# Telegram sends each webhook update to ANY worker, but chat state (_chats: topic, current deck, busy flag,
# dedupe) lives in one worker's RAM. Without this: «Mavzu topilmadi» after a button press, an OLD deck version
# sent/edited after an edit made on another worker, two generations at once, 4x setWebhook / 409 polling conflicts.
# Now: the worker holding a file lock is the leader; other workers forward updates to it over a local
# Unix socket. If the leader dies, its lock is released and another worker takes over within a few seconds.
# If forwarding fails, the update is handled locally (old behaviour) so nothing is lost.
# Several containers: still one state per container -> use a sticky/single bot instance (or Redis) there.
# TG_ONE_WORKER=0 turns this off.
# ----------------------------------------------------------------------------------------------
TG_ONE_WORKER = _env("TG_ONE_WORKER", "1") != "0"
_LEAD_TAG = hashlib.sha256((BOT_TOKEN or "none").encode()).hexdigest()[:10]
_LEAD_DIR = os.environ.get("TMPDIR", "/tmp")
_LEAD_LOCK = os.path.join(_LEAD_DIR, f"ss_tg_{_LEAD_TAG}.lock")
_LEAD_SOCK = os.path.join(_LEAD_DIR, f"ss_tg_{_LEAD_TAG}.sock")
if len(_LEAD_SOCK) > 100:                          # AF_UNIX path limit (~107 bytes) with a long TMPDIR
    _LEAD_SOCK = f"/tmp/ss_tg_{_LEAD_TAG}.sock"
_lead: Dict[str, Any] = {"fd": None, "server": None, "started": False}


def _is_leader() -> bool:
    return _lead["fd"] is not None


def _try_lead() -> bool:
    if _lead["fd"] is not None:
        return True
    try:
        import fcntl
        fd = os.open(_LEAD_LOCK, os.O_CREAT | os.O_RDWR, 0o600)
    except Exception:
        return False
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        os.close(fd)
        return False
    _lead["fd"] = fd
    return True


async def _on_follower(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        while True:
            line = await reader.readline()
            if not line:
                break
            try:
                data = json.loads(line)
            except Exception:
                continue
            if isinstance(data, dict) and not _is_dup(data.get("update_id")):
                _spawn(_safe_handle(data))
    except Exception:
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


async def _serve_followers() -> None:
    try:
        os.unlink(_LEAD_SOCK)
    except FileNotFoundError:
        pass
    except Exception:
        pass
    _lead["server"] = await asyncio.start_unix_server(_on_follower, path=_LEAD_SOCK, limit=8 * 1024 * 1024)
    try:
        os.chmod(_LEAD_SOCK, 0o600)
    except Exception:
        pass


async def _forward_to_leader(data: dict) -> bool:
    """Follower worker: hand the update to the leader. False = not delivered (caller handles it locally)."""
    if not TG_ONE_WORKER or _is_leader():
        return False
    try:
        _r, w = await asyncio.wait_for(asyncio.open_unix_connection(_LEAD_SOCK), 2)
        w.write(json.dumps(data, ensure_ascii=False).encode("utf-8") + b"\n")
        await asyncio.wait_for(w.drain(), 2)
        w.close()
        try:
            await asyncio.wait_for(w.wait_closed(), 1)
        except Exception:
            pass
        return True
    except Exception:
        return False


async def _start_as_leader() -> None:
    if _lead["started"]:
        return
    _lead["started"] = True
    if TG_ONE_WORKER:
        try:
            await _serve_followers()
        except Exception as e:
            _warn("lead-sock", f"leader socket: {type(e).__name__}: {str(e)[:100]}")
    t = asyncio.create_task(_bootstrap())          # startni bloklamaydi
    _bg.add(t)
    t.add_done_callback(_bg.discard)


async def _follow_loop() -> None:
    """Follower: take over when the leader worker exits (its file lock is released)."""
    while True:
        await asyncio.sleep(5)
        if _try_lead():
            print(f"[TG] pid={os.getpid()} bot uchun yetakchi worker bo'ldi")
            await _start_as_leader()
            return


@router.post(WEBHOOK_PATH)
async def telegram_webhook(request: Request, background: BackgroundTasks):
    if not ENABLED:
        raise HTTPException(404)
    got = request.headers.get("x-telegram-bot-api-secret-token", "")
    if not hmac.compare_digest(got.encode(), SECRET.encode()):
        raise HTTPException(403)
    try:
        data = await request.json()
    except Exception:
        return {"ok": True}
    if not isinstance(data, dict) or _is_dup(data.get("update_id")):
        return {"ok": True}
    if await _forward_to_leader(data):           # chat holati bitta workerda (yuqoridagi izohga qarang)
        return {"ok": True}
    background.add_task(_safe_handle, data)      # darhol 200 — Telegram qayta yubormaydi
    return {"ok": True}


@router.get("/api/telegram/status")
async def telegram_status():
    """Diagnostika: bot yoqilganmi, webhook to'g'ri o'rnatilganmi (maxfiy ma'lumotsiz)."""
    if not ENABLED:
        return {"enabled": False, "hint": "TELEGRAM_BOT_TOKEN yo'q yoki noto'g'ri (format: 123456:ABC...)"}
    info = await tg("getWebhookInfo") or {}
    want = f"{SITE_URL}{WEBHOOK_PATH}"
    return {
        "enabled": True, "mode": _mode_now, "webhook_ok": info.get("url") == want, "webhook_url_set": bool(info.get("url")),
        "pending": info.get("pending_update_count"), "last_error": str(info.get("last_error_message") or "")[:120] or None,
        "site_url": SITE_URL,
    }


# ----------------------------------------------------------------------------------------------
# Mini App: Telegram orqali kirish (initData tekshiruvi + Supabase sessiyasi)
# ----------------------------------------------------------------------------------------------
def verify_init_data(init_data: str, max_age: int = 86400) -> Optional[dict]:
    """Telegram WebApp initData imzosini tekshiradi. To'g'ri bo'lsa user dict, aks holda None."""
    try:
        if not init_data or len(init_data) > 4096:
            return None
        pairs = dict(parse_qsl(init_data, keep_blank_values=True))
        got = pairs.pop("hash", "")
        if not got:
            return None
        check = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
        secret = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
        calc = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(calc, got):
            return None
        age = time.time() - int(pairs.get("auth_date", "0"))
        if age > max_age or age < -300:
            return None
        user = json.loads(pairs.get("user", "{}"))
        if not isinstance(user, dict) or not isinstance(user.get("id"), int):
            return None
        return user
    except Exception:
        return None


def _login_sync(user: dict) -> dict:
    """Mini App kirishi. Telegram sayt akkauntiga ulangan bo'lsa — SHU akkaunt sessiyasi (balans bir xil)."""
    res = _login_sync_inner(user)
    if not res.get("error"):
        _funnel("miniapp")
    fn = _deps.get("touch")
    if fn and not res.get("error"):
        try:
            uid = (_uids.get(int(user["id"])) or (None,))[0] or _ensure_uid_sync(user)[0]
            fn(uid, _profile_extra(user), force=True)        # v79: Mini App ochildi = faollik (+ ism / @username)
        except Exception as e:
            _warn("touch-login", f"{type(e).__name__}: {str(e)[:100]}")
    return res


def _login_sync_inner(user: dict) -> dict:
    tid = int(user["id"])
    linked = _linked_sync(tid)
    if linked:
        _uid, email = linked
        try:
            link = _sb().auth.admin.generate_link({"type": "magiclink", "email": email})
            hashed = getattr(getattr(link, "properties", None), "hashed_token", None)
            if hashed:
                return {"token_hash": hashed, "type": "magiclink", "email": email, "name": ""}
        except Exception as e:
            _warn("login-linked", f"ulangan akkaunt bilan kirib bo'lmadi, Telegram akkauntiga o'tildi: {str(e)[:120]}")
    r = _provision_sync(user)
    if r.get("error"):
        return {"error": r["error"]}
    if not r.get("hashed"):
        return {"error": "auth_unavailable"}
    return {"token_hash": r["hashed"], "type": "magiclink", "email": r["email"], "name": r["name"]}


async def _web_user(request: Request) -> Optional[Tuple[str, str]]:
    """Sayt sessiyasi (Supabase access token) -> (user_id, email) yoki None."""
    try:
        body = await request.json()
    except Exception:
        return None
    return await _token_user(str((body or {}).get("token") or "").strip())


async def _token_user(token: str) -> Optional[Tuple[str, str]]:
    """v81.3: token -> (user_id, email). Saytning qolgan qismi bilan BIR XIL tekshiruv (main.auth_user_cached: imzo
    lokal tekshiriladi, Supabase Auth vaqtincha javob bermasa ham to'g'ri token qabul qilinadi). Avval to'g'ridan-to'g'ri
    sb.auth.get_user edi — u xato bersa Telegram ulash / oxirgi taqdimot doim 401 qaytarardi."""
    sb = _sb()
    if not token or token == "dev-token" or not sb:
        return None
    fn = _deps.get("auth_user")
    if fn:
        try:
            who = await asyncio.to_thread(fn, token)
            return (str(who[0]), str(who[1] or "")) if who else None
        except Exception as e:
            _warn("auth-user", f"token tekshiruvi: {type(e).__name__}: {str(e)[:100]}")
    try:
        res = await asyncio.to_thread(sb.auth.get_user, token)
        if res and res.user:
            return str(res.user.id), str(res.user.email or "")
    except Exception as e:
        _warn("auth-get-user", f"sb.auth.get_user: {type(e).__name__}: {str(e)[:100]}")
    return None


def _tid_for_uid_sync(uid: str, email: str) -> Optional[int]:
    """v110: the Telegram chat of a SITE account: a Google account linked to the bot (tg_links), or a Telegram account
    itself (tg<ID>@t.me). None when the account has no Telegram."""
    m = re.fullmatch(r"tg(\d{3,20})@" + re.escape(TG_EMAIL_DOMAIN), str(email or "").strip().lower())
    if m:
        return int(m.group(1))
    sb = _sb()
    if not sb:
        return None
    try:
        r = sb.table("tg_links").select("tg_id").eq("user_id", str(uid)).limit(1).execute()
        if r.data and r.data[0].get("tg_id") is not None:
            return int(r.data[0]["tg_id"])
    except Exception as e:
        _warn("links", f"tg_links o'qilmadi: {str(e)[:100]}")
    return None


@router.post("/api/telegram/link-code")
async def telegram_link_code(request: Request):
    """Saytdagi «✈️ Telegram» tugmasi: bir martalik kod (30 daqiqa) + botni ochish havolasi."""
    if not ENABLED:
        return JSONResponse({"error": "telegram_disabled"}, status_code=503)
    me = await _web_user(request)
    if not me or not me[1]:
        return JSONResponse({"error": "login_required"}, status_code=401)
    if me[1].endswith("@" + TG_EMAIL_DOMAIN):
        return JSONResponse({"error": "already_telegram"}, status_code=400)
    try:
        code = await asyncio.to_thread(_link_code_sync, me[0], me[1])
    except Exception as e:
        _db_warn(e)
        return JSONResponse({"error": "db_not_ready"}, status_code=503)
    uname = await _bot_username()
    return JSONResponse({"code": code, "bot": uname, "expires_in": LINK_TTL,
                         "url": f"https://t.me/{uname}?start=link_{code}" if uname else ""}, headers={"Cache-Control": "no-store"})


@router.post("/api/telegram/link-status")
async def telegram_link_status(request: Request):
    if not ENABLED:
        return JSONResponse({"linked": False, "enabled": False})
    me = await _web_user(request)
    if not me:
        return JSONResponse({"error": "login_required"}, status_code=401)
    linked = False
    try:
        sb = _sb()
        r = await asyncio.to_thread(lambda: sb.table("tg_links").select("tg_id").eq("user_id", me[0]).limit(1).execute())
        linked = bool(r.data)
    except Exception:
        pass
    is_tg = str(me[1] or "").lower().endswith("@" + TG_EMAIL_DOMAIN)
    # v110 can_send: the account has a Telegram chat -> «✈️ Telegram'ga ham yuborish» in the export window
    return JSONResponse({"linked": linked, "enabled": True, "can_send": bool(linked or is_tg)}, headers={"Cache-Control": "no-store"})


@router.post("/api/telegram/unlink")
async def telegram_unlink_web(request: Request):
    """v61: saytdan (Google akkaunt) Telegram botni UZISH. Balanslar ajraladi — bot o'z (Telegram) akkauntiga qaytadi."""
    if not ENABLED:
        return JSONResponse({"error": "telegram_disabled"}, status_code=503)
    try:
        body = await request.json()
    except Exception:
        body = {}
    me = await _token_user(str((body or {}).get("token") or "").strip())
    if not me:
        return JSONResponse({"error": "login_required"}, status_code=401)
    to_tg = str((body or {}).get("keep") or "").lower() == "telegram"      # v112: where the paid pages stay
    try:
        sb = _sb()
        r = await asyncio.to_thread(lambda: sb.table("tg_links").select("tg_id").eq("user_id", me[0]).execute())
        tids = [int(x["tg_id"]) for x in (r.data or []) if x.get("tg_id") is not None]
    except Exception as e:
        _db_warn(e)
        return JSONResponse({"error": "db_not_ready"}, status_code=503)
    moved_all: Optional[float] = 0.0
    for i, tid in enumerate(tids):
        ok, moved = await _unlink_keep(tid, {"id": tid}, to_tg and i == 0)
        if ok:
            if i == 0:
                moved_all = moved
            try:
                await _send(tid, unlinked_text(to_tg and i == 0, moved), kb_home())
            except Exception:
                pass
    return JSONResponse({"ok": True, "unlinked": len(tids), "moved_pages": moved_all, "move_failed": moved_all is None},
                        headers={"Cache-Control": "no-store"})


@router.post("/api/telegram/miniapp-link")
async def telegram_miniapp_link(request: Request):
    """v61: Mini App ichida Google akkaunt holati: action = status | link | unlink (init_data bilan tasdiqlanadi)."""
    if not ENABLED:
        return JSONResponse({"error": "telegram_disabled"}, status_code=503)
    try:
        body = await request.json()
    except Exception:
        body = {}
    user = verify_init_data(str((body or {}).get("init_data") or ""))
    if not user:
        return JSONResponse({"error": "invalid_init_data"}, status_code=401)
    tid = int(user["id"])
    action = str((body or {}).get("action") or "status")
    if action == "link":
        return JSONResponse({"url": f"{SITE_URL}/?tglink={_make_token('L', tid, 0, LINK_TTL)}"}, headers={"Cache-Control": "no-store"})
    if action == "unlink":
        to_tg = str((body or {}).get("keep") or "").lower() == "telegram"    # v112: where the paid pages stay
        ok, moved = await _unlink_keep(tid, user, to_tg)
        if ok:
            try:
                await _send(tid, unlinked_text(to_tg, moved), kb_home())
            except Exception:
                pass
        return JSONResponse({"ok": True, "moved_pages": moved, "move_failed": moved is None} if ok else {"error": "db"},
                            status_code=200 if ok else 503)
    try:
        linked = await asyncio.to_thread(_linked_sync, tid)
    except Exception:
        linked = None
    return JSONResponse({"linked": bool(linked), "email": _mask_email(linked[1]) if linked else ""},
                        headers={"Cache-Control": "no-store"})


_used_links: "OrderedDict[str, float]" = OrderedDict()


def _mark_link_used_sync(key: str, uid: str, email: str) -> Optional[bool]:
    """v69: «this link was used» is written to the DB, so it holds across ALL workers / instances (before only one
    worker's RAM knew it — the same link could be used again through another worker). True = marked now,
    False = already used, None = DB not reachable (then the RAM check alone decides, as before).
    The marker code contains ':' — the bot strips it from typed codes, so a marker can never be consumed as a code."""
    sb = _sb()
    if not sb:
        return None
    try:
        exp = int(str(key).split(".")[3])
    except Exception:
        exp = int(time.time()) + LINK_TTL
    try:
        sb.table("tg_link_codes").insert({"code": "used:" + str(key).rsplit(".", 1)[-1], "user_id": uid, "email": email,
                                          "expires_at": datetime.fromtimestamp(exp, timezone.utc).isoformat()}).execute()
        return True
    except Exception as e:
        m = str(e).lower()
        if "duplicate" in m or "23505" in m or "unique" in m:
            return False
        _db_warn(e)
        return None


def _unmark_link_used_sync(key: str) -> None:
    try:
        _sb().table("tg_link_codes").delete().eq("code", "used:" + str(key).rsplit(".", 1)[-1]).execute()
    except Exception:
        pass


@router.post("/api/telegram/link-complete")
async def telegram_link_complete(request: Request):
    """Botdagi «Saytda ulash» havolasi (?tglink=TOKEN): sayt Google bilan kirgach shu yerga murojaat qiladi — ulash o'zi tugaydi."""
    if not ENABLED:
        return JSONResponse({"error": "telegram_disabled"}, status_code=503)
    try:
        body = await request.json()
    except Exception:
        body = {}
    key = str((body or {}).get("link") or "")
    ids = _check_token("L", key)
    if not ids:
        return JSONResponse({"error": "expired"}, status_code=410)
    me = await _web_user(request)
    if not me or not me[1]:
        return JSONResponse({"error": "login_required"}, status_code=401)
    if me[1].endswith("@" + TG_EMAIL_DOMAIN):
        return JSONResponse({"error": "already_telegram"}, status_code=400)
    mark = None if key in _used_links else await asyncio.to_thread(_mark_link_used_sync, key, me[0], me[1])
    if key in _used_links or mark is False:   # already used (a retry, a parallel request, or another worker)
        try:
            cur = await asyncio.to_thread(_linked_sync, ids[0])
        except Exception:
            cur = None
        if cur and str(cur[0]) == me[0]:      # v69: it is linked to THIS account — the earlier answer was just lost
            return JSONResponse({"ok": True, "already": True}, headers={"Cache-Control": "no-store"})
        return JSONResponse({"error": "used"}, status_code=409)
    _used_links[key] = time.time()            # ishlatishdan OLDIN band qilinadi — bir havola ikki marta ishlamaydi
    while len(_used_links) > 500:
        _used_links.popitem(last=False)
    res = await _link_apply(ids[0], me[0], me[1])
    if not res.get("ok"):
        _used_links.pop(key, None)            # xato bo'lsa qayta urinish mumkin
        if mark:
            await asyncio.to_thread(_unmark_link_used_sync, key)
        return JSONResponse({"error": res.get("error") or "link_failed"}, status_code=503)
    await _send(ids[0], _linked_text(res), kb_home())   # v113: the full main menu after linking
    try:                                      # v69: the invite bonus also counts when Google is linked from the WEBSITE
        await _claim_pending_ref(ids[0], {"id": ids[0]})
    except Exception as e:
        _warn("ref-web", f"{type(e).__name__}: {str(e)[:100]}")
    return JSONResponse({"ok": True}, headers={"Cache-Control": "no-store"})


@router.get("/api/telegram/file")
async def telegram_file(t: str = ""):
    """Botga yuborilgan faylni (RAM'da, 15 daqiqa) muharrirga beradi. Havola imzolangan va faqat shu chatga tegishli."""
    if not ENABLED:
        return JSONResponse({"error": "disabled"}, status_code=503)
    ids = _check_token("F", t)
    f = _files.get(ids[1]) if ids else None
    if not ids or not f or f["cid"] != ids[0] or f["exp"] < time.time():
        return JSONResponse({"error": "expired"}, status_code=410)
    return Response(content=f["data"], media_type="application/octet-stream",
                    headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-File-Name": quote(f["name"])})


@router.get("/api/telegram/album")
async def telegram_album(t: str = ""):
    """v108: the pictures of one bot request -> a list of one-file links (each read by /api/telegram/file)."""
    if not ENABLED:
        return JSONResponse({"error": "disabled"}, status_code=503)
    ids = _check_token("A", t)
    a = _albums.get(ids[1]) if ids else None
    if not ids or not a or a["cid"] != ids[0] or a["exp"] < time.time():
        return JSONResponse({"error": "expired"}, status_code=410)
    left = max(60, int(a["exp"] - time.time()))
    files = [{"t": _make_token("F", ids[0], k, left), "name": _files[k]["name"]} for k in a["keys"] if k in _files]
    if not files:
        return JSONResponse({"error": "expired"}, status_code=410)
    return JSONResponse({"files": files}, headers={"Cache-Control": "no-store"})


SEND_FILE_MAX = 25 * 1024 * 1024                 # Telegram Bot API: 50 MB gacha; sayt so'rov limiti 25 MB
_SEND_MIME = {"pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              "pdf": "application/pdf", "html": "text/html"}
_SEND_MAGIC = {"pptx": (b"PK\x03\x04",), "pdf": (b"%PDF",)}
_send_hits: "OrderedDict[int, List[float]]" = OrderedDict()


def _send_limited(tid: int, per_min: int = 6) -> bool:
    now = time.time()
    hits = [t for t in _send_hits.pop(tid, []) if now - t < 60]
    limited = len(hits) >= per_min
    if not limited:
        hits.append(now)
    _send_hits[tid] = hits
    while len(_send_hits) > 5000:
        _send_hits.popitem(last=False)
    return limited


@router.post("/api/telegram/send-file")
async def telegram_send_file(request: Request, name: str = ""):
    """v75: Mini App «PPTX / PDF / HTML» — tayyor faylni BOTNING O'ZI shu foydalanuvchi chatiga yuboradi
    (Telegram WebView'da yuklab olish ko'pincha ishlamaydi). initData bilan tasdiqlanadi; fayl saqlanmaydi (RAM)."""
    if not ENABLED:
        return JSONResponse({"error": "telegram_disabled"}, status_code=503)
    user = verify_init_data(str(request.headers.get("x-tg-init-data") or ""))
    if user:
        tid = int(user["id"])
    else:
        # v110: from the WEBSITE (Google or Telegram account): the site's token; the file goes to the linked Telegram
        auth = str(request.headers.get("authorization") or "")
        me = await _token_user(auth[7:].strip() if auth.lower().startswith("bearer ") else "")
        if not me:
            return JSONResponse({"error": "invalid_init_data"}, status_code=401)
        t = await asyncio.to_thread(_tid_for_uid_sync, me[0], me[1])
        if not t:
            return JSONResponse({"error": "no_telegram"}, status_code=409)
        tid, user = int(t), {"id": int(t)}
    fname = re.sub(r"[\x00-\x1f\x7f/\\]+", " ", str(name or "")).strip()[:120] or "slayd.pptx"
    ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else ""
    if ext not in _SEND_MIME:
        return JSONResponse({"error": "bad_type"}, status_code=415)
    cl = request.headers.get("content-length") or ""
    if cl.isdigit() and int(cl) > SEND_FILE_MAX:
        return JSONResponse({"error": "too_large"}, status_code=413)
    if _send_limited(tid):
        return JSONResponse({"error": "rate_limited"}, status_code=429)
    buf = bytearray()
    try:
        async for chunk in request.stream():
            buf += chunk
            if len(buf) > SEND_FILE_MAX:
                return JSONResponse({"error": "too_large"}, status_code=413)
    except Exception:
        return JSONResponse({"error": "bad_request"}, status_code=400)
    if not buf:
        return JSONResponse({"error": "empty"}, status_code=400)
    magic = _SEND_MAGIC.get(ext)
    if magic and not any(bytes(buf[:8]).startswith(m) for m in magic):
        return JSONResponse({"error": "bad_type"}, status_code=415)
    lang = await _saved_lang(tid) or i18n.guess(user.get("language_code"))
    _ctx_lang.set(lang)
    ok = await tg_send_document(tid, fname, io.BytesIO(bytes(buf)), _SEND_MIME[ext],
                                i18n.translate(f"📩 Muharrirdan: <b>{esc(fname)}</b>", lang))
    buf = None
    if not ok:
        return JSONResponse({"error": "send_failed"}, status_code=502)
    return JSONResponse({"ok": True}, headers={"Cache-Control": "no-store"})


@router.post("/api/telegram/account")
async def telegram_account(request: Request):
    """v81: Mini App har ochilishda so'raydi: shu Telegram QAYSI akkaunt bilan kirishi kerak (Google ulangan bo'lsa —
    Google akkaunt, aks holda Telegram akkaunti). Brauzerdagi eski sessiya boshqa bo'lsa — Mini App qayta kiradi
    (avval Google ulangandan keyin ham Mini App eski Telegram sessiyasida qolib ketardi)."""
    if not ENABLED:
        return JSONResponse({"error": "telegram_disabled"}, status_code=503)
    try:
        body = await request.json()
    except Exception:
        body = {}
    user = verify_init_data(str((body or {}).get("init_data") or ""))
    if not user:
        return JSONResponse({"error": "invalid_init_data"}, status_code=401)
    tid = int(user["id"])
    try:
        linked = await asyncio.to_thread(_linked_sync, tid)
    except Exception:
        linked = None
    return JSONResponse({"email": (linked[1] if linked else _tg_email(tid)).lower(), "linked": bool(linked)},
                        headers={"Cache-Control": "no-store"})


@router.post("/api/telegram/auth")
async def telegram_auth(request: Request):
    if not ENABLED:
        return JSONResponse({"error": "telegram_disabled"}, status_code=503)
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"error": "bad_request"}, status_code=400)
    user = verify_init_data(str((body or {}).get("init_data") or ""))
    if not user:
        return JSONResponse({"error": "invalid_init_data"}, status_code=401)
    try:
        res = await asyncio.to_thread(_login_sync, user)
    except Exception as e:
        _warn("login", f"login xatosi: {type(e).__name__}: {str(e)[:150]}")
        return JSONResponse({"error": "login_failed"}, status_code=502)
    if res.get("error"):
        return JSONResponse(res, status_code=409 if res["error"] == "account_conflict" else 503)
    return JSONResponse(res, headers={"Cache-Control": "no-store"})


# ----------------------------------------------------------------------------------------------
# Ulanish: webhook (+ nazorat) yoki long-polling (zaxira)
# ----------------------------------------------------------------------------------------------
_mode_now = "off"
ALLOWED = ["message", "callback_query"]


async def _set_commands() -> None:
    await tg("setMyCommands", commands=[
        {"command": "start", "description": "Bosh menyu"},
        {"command": "new", "description": "Yangi slayd yaratish"},
        {"command": "my", "description": "Slaydlarim"},
        {"command": "clear", "description": "Slaydlarimni tozalash"},
        {"command": "credits", "description": "Balans"},
        {"command": "invite", "description": "Do'st taklif qilish (+15 varaq)"},
        {"command": "link", "description": "Google akkauntni ulash (ixtiyoriy)"},
        {"command": "settings", "description": "Sozlamalar"},
        {"command": "support", "description": "Adminga yozish (Support)"},
        {"command": "mode", "description": "Tez ⚡ / Chuqur 🧠 AI"},
        {"command": "lang", "description": "Til / Язык / Language"},
        {"command": "help", "description": "Yordam"},
    ])
    for _lc, _cmds in i18n.COMMANDS.items():                 # v66: ruscha / inglizcha Telegram'da shu tilda
        await tg("setMyCommands", language_code=_lc,
                 commands=[{"command": "start", "description": "Main menu" if _lc == "en" else "Главное меню"}]
                 + [{"command": c, "description": d} for c, d in _cmds])
    await tg("setChatMenuButton", menu_button=_menu_button())


async def _register_webhook(attempts: int = 4) -> bool:
    if not SITE_URL.startswith("https://") or "localhost" in SITE_URL or "127.0.0.1" in SITE_URL:
        _warn("https", "PUBLIC_BASE_URL https:// bo'lishi kerak — webhook o'rnatilmadi")
        return False
    url = f"{SITE_URL}{WEBHOOK_PATH}"
    for attempt in range(attempts):
        ok = await tg("setWebhook", url=url, secret_token=SECRET, max_connections=60, allowed_updates=ALLOWED)
        if ok:
            await _set_commands()
            print(f"[TG] bot tayyor — webhook: {url}")
            return True
        await asyncio.sleep(2 * (attempt + 1))
    return False


async def _poll_loop() -> None:
    """Webhook o'rnatilmasa ham bot javob bersin: getUpdates (long-polling)."""
    global _mode_now
    await tg("deleteWebhook", drop_pending_updates=False)
    await _set_commands()
    _mode_now = "polling"
    print("[TG] bot tayyor — long-polling rejimi")
    offset = 0
    while True:
        try:
            r = await _http().post(f"{API}/getUpdates", json={"offset": offset, "timeout": 25, "allowed_updates": ALLOWED},
                                   timeout=httpx.Timeout(40.0, connect=8.0))
            j = r.json()
            if not j.get("ok"):
                _warn("poll", f"getUpdates: {str(j.get('description'))[:120]}")
                await asyncio.sleep(5)
                continue
            for upd in j.get("result") or []:
                offset = max(offset, int(upd.get("update_id", 0)) + 1)
                if isinstance(upd, dict) and not _is_dup(upd.get("update_id")):
                    _spawn(_safe_handle(upd))
        except asyncio.CancelledError:
            raise
        except Exception as e:
            _warn("poll-net", f"polling xatosi: {type(e).__name__}")
            await asyncio.sleep(4)


async def _watchdog() -> None:
    """Har 10 daqiqada webhook hali o'rnatilganini tekshiradi; yo'qolgan bo'lsa qayta o'rnatadi."""
    want = f"{SITE_URL}{WEBHOOK_PATH}"
    while True:
        await asyncio.sleep(600)
        try:
            info = await tg("getWebhookInfo") or {}
            if info.get("url") != want:
                _warn("wd", "webhook yo'qolgan — qayta o'rnatilmoqda")
                await _register_webhook(2)
            elif info.get("last_error_message"):
                _warn("wd-err", f"webhook xatosi: {str(info.get('last_error_message'))[:120]}")
        except Exception as e:
            _warn("wd-ex", f"watchdog: {str(e)[:100]}")


async def _bootstrap() -> None:
    global _mode_now
    if MODE == "polling" or (MODE == "auto" and not _env("PUBLIC_BASE_URL")):
        # PUBLIC_BASE_URL yo'q (masalan, lokal kompyuter) — webhook Render'ning webhookini buzmasligi uchun polling
        await _poll_loop()
        return
    ok = await _register_webhook()
    if ok:
        _mode_now = "webhook"
        t = asyncio.create_task(_watchdog())
        _bg.add(t)
        t.add_done_callback(_bg.discard)
        return
    if MODE == "webhook":
        _warn("webhook", "setWebhook bajarilmadi — TELEGRAM_BOT_TOKEN va PUBLIC_BASE_URL ni tekshiring")
        return
    _warn("fallback", "webhook o'rnatilmadi -> long-polling rejimiga o'tildi")
    await _poll_loop()


async def startup() -> None:
    if not ENABLED:
        print("[TG] TELEGRAM_BOT_TOKEN yo'q yoki noto'g'ri — bot o'chiq")
        return
    if not TG_ONE_WORKER or _try_lead():
        await _start_as_leader()                   # webhook/polling faqat bitta workerda o'rnatiladi
    else:
        _spawn(_follow_loop())
    _ad_sweeper_start()                            # reklama/ko'rib chiqish xabarlarini tozalovchi (restartdan keyin ham)


async def shutdown() -> None:
    global _client
    for t in list(_bg):
        t.cancel()
    srv = _lead.get("server")
    if srv is not None:
        try:
            srv.close()
        except Exception:
            pass
        try:
            os.unlink(_LEAD_SOCK)
        except Exception:
            pass
    if _lead.get("fd") is not None:
        try:
            os.close(_lead["fd"])                  # lock released -> another worker becomes the leader
        except Exception:
            pass
    _lead.update(fd=None, server=None, started=False)
    if _client is not None and not _client.is_closed:
        try:
            await _client.aclose()
        except Exception:
            pass
    _client = None
