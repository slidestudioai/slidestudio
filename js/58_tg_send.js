/* =====================================================================
 * 58_tg_send.js  (v75) — Mini App: tayyor fayl Telegram chatga keladi
 *
 *  Telegram ichida «PPTX / PDF / HTML» bosilganda fayl telefonga yuklanmaydi (WebView'da ko'pincha ishlamaydi),
 *  balki serverga (/api/telegram/send-file, initData bilan) yuboriladi va BOTNING O'ZI uni shu chatga tashlaydi.
 *  Foydalanuvchi botni tark etmasdan ishini tugatadi. Xato bo'lsa — oddiy yuklab olishga qaytadi.
 *  Oddiy brauzerda bu modul hech narsa qilmaydi.
 * ===================================================================== */
(function () {
  'use strict';
  if (window.__ssTgSend) return;
  window.__ssTgSend = true;

  var tg = window.Telegram && window.Telegram.WebApp;
  if (!tg || !tg.initData) { siteMode(); return; }
  window.__ssTgSendOn = true;                  // «PDF yuklab olindi» kabi toastlar Telegram'da chiqmaydi

  var SEND_EXT = { pptx: 1, pdf: 1, html: 1 };
  var MAX = 25 * 1024 * 1024;

  /* v111: the export window says it — in the Mini App every format goes to the Telegram chat (before it said
     «Qaysi formatda yuklab olmoqchisiz?» and people looked for a «Telegram'ga yuborish» button) */
  function tgLabels() {
    var m = document.querySelector('#exportModal .modal-card');
    if (!m || m.__ssTgLbl) return;
    m.__ssTgLbl = true;
    var p = m.querySelector('p');
    if (p) p.innerHTML = '📩 <b>Fayl Telegram chatingizga yuboriladi.</b> Qaysi formatda yuborilsin?';
    m.querySelectorAll('.modal-btn').forEach(function (b) {
      var tag = document.createElement('span');
      tag.textContent = '✈️';
      tag.style.cssText = 'margin-left:auto;padding-left:8px;font-size:16px';
      b.appendChild(tag);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tgLabels); else tgLabels();

  function toast(m, k) { try { if (typeof showToast === 'function') showToast(m, k || 'info'); } catch (e) {} }
  function haptic(kind) { try { tg.HapticFeedback && tg.HapticFeedback.notificationOccurred(kind); } catch (e) {} }

  async function sendToChat(blob, filename) {
    var r = await fetch('/api/telegram/send-file?name=' + encodeURIComponent(filename), {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Tg-Init-Data': tg.initData },
      body: blob
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return true;
  }

  function wrap(orig) {
    if (typeof orig !== 'function' || orig.__ssTg) return orig;
    var fn = function (blob, filename) {
      var name = String(filename || '');
      var ext = (name.split('.').pop() || '').toLowerCase();
      if (!SEND_EXT[ext] || !blob || blob.size > MAX) return orig.apply(this, arguments);
      var self = this, args = arguments;
      toast('📩 Fayl Telegram chatga yuborilmoqda…', 'info');
      sendToChat(blob, name).then(function () {
        haptic('success');
        toast('✅ Fayl Telegram chatga yuborildi', 'success');
      }).catch(function () {
        haptic('error');
        toast('Chatga yuborib bo‘lmadi — fayl yuklab olinmoqda.', 'error');
        try { orig.apply(self, args); } catch (e) {}
      });
    };
    fn.__ssTg = true;
    return fn;
  }

  /* 14_pptx_io.js window.downloadBlob ni e'lon qiladi; keyin kim qayta yozsa ham — o'ramiz */
  var cur = wrap(window.downloadBlob);
  try {
    Object.defineProperty(window, 'downloadBlob', {
      configurable: true,
      get: function () { return cur; },
      set: function (v) { cur = wrap(v); }
    });
  } catch (e) { window.downloadBlob = cur; }

  /* ---------------------------------------------------------------------------------------------------------------
   * v110: on the WEBSITE the export window has «✈️ Telegram'ga yuborish» (only when pressed — no file after every
   * change). Telegram linked (or a Telegram account): «Qaysi formatda?» PPTX / PDF / HTML -> the bot sends that file
   * to the user's chat (if sending fails, it is downloaded). Only Google: a short offer + «Telegramni ulash».
   * A guest sees nothing. (Inside the Mini App every export already goes to the chat — see above.)
   * ------------------------------------------------------------------------------------------------------------- */
  function siteMode() {
    var SEND = { pptx: 1, pdf: 1, html: 1 };
    var LIMIT = 25 * 1024 * 1024;
    var ARM_MS = 5 * 60 * 1000;                  // a PDF of a big deck can take a few minutes
    var armedAt = 0;
    function t(x) { try { return typeof window.t === 'function' ? window.t(x) : x; } catch (e) { return x; } }
    function token() { try { return (typeof supabaseToken !== 'undefined') ? supabaseToken : ''; } catch (e) { return ''; } }
    function logged() { var k = token(); return !!k && k !== 'dev-token'; }
    var BTN = 'display:flex;align-items:center;gap:8px;justify-content:center;flex:1;padding:11px 12px;border-radius:10px;border:0;cursor:pointer;font-weight:700;font-size:14px;';

    function row() {
      var m = document.querySelector('#exportModal .modal-card');
      if (!m) return null;
      var r = document.getElementById('ssTgSendRow');
      if (!r) {
        r = document.createElement('div');
        r.id = 'ssTgSendRow';
        r.style.cssText = 'display:none;flex-direction:column;gap:8px;margin:6px 0 2px';
        m.insertBefore(r, m.querySelector('.tb-btn') || null);
      }
      return r;
    }
    function showButton(r) {
      r.innerHTML = '<button type="button" id="ssTgSendBtn" style="' + BTN + 'background:#229ED9;color:#fff">✈️ <span></span></button>';
      r.querySelector('span').textContent = t("Telegram'ga yuborish");
      r.querySelector('button').addEventListener('click', function () { onSendClick(r); });
    }
    async function onSendClick(r) {
      var st = null;
      try { st = await window.ssTgStatus(true); } catch (e) {}
      if (st && st.can_send) showFormats(r); else showOffer(r);
    }
    function showFormats(r) {                    // «Qaysi formatda Telegram'ga yuborilsin?»
      r.innerHTML = '<div style="font-size:13px;font-weight:700;color:#1f2937"></div>' +
        '<div style="display:flex;gap:8px">' +
        '<button type="button" data-f="pptx" style="' + BTN + 'background:#fff7ed;color:#b06000;border:1px solid #fed7aa">PPTX</button>' +
        '<button type="button" data-f="pdf" style="' + BTN + 'background:#fef2f2;color:#d93025;border:1px solid #fecaca">PDF</button>' +
        '<button type="button" data-f="html" style="' + BTN + 'background:#f1f5f9;color:#475569;border:1px solid #cbd5e1">HTML</button></div>';
      r.firstChild.textContent = '✈️ ' + t("Qaysi formatda Telegram'ga yuborilsin?");
      r.querySelectorAll('[data-f]').forEach(function (b) {
        b.addEventListener('click', function () {
          var f = b.getAttribute('data-f');
          armedAt = Date.now();
          try { closeExportModal(); } catch (e) {}
          try { if (f === 'pptx') exportPPTX(); else if (f === 'pdf') exportPDF(); else exportHTML(); }
          catch (e) { armedAt = 0; toast(t("Faylni tayyorlab bo'lmadi."), 'error'); }
        });
      });
    }
    function showOffer(r) {                      // only Google: offer to link Telegram
      r.innerHTML = '<div style="padding:10px 12px;border-radius:10px;background:#eef6ff;border:1px solid #cfe3fb;font-size:13px;color:#1f2937"></div>' +
        '<button type="button" style="' + BTN + 'background:#229ED9;color:#fff">✈️ <span></span></button>';
      r.firstChild.textContent = t("Telegram akkauntingizni ulang — tayyor slaydlarni to'g'ridan-to'g'ri botga yuboramiz.");
      r.querySelector('span').textContent = t('Telegramni ulash');
      r.querySelector('button').addEventListener('click', function () {
        try { closeExportModal(); } catch (e) {}
        try { window.ssTgLink && window.ssTgLink(); } catch (e) {}
      });
    }
    async function render() {
      var r = row();
      if (!r) return;
      armedAt = 0;
      if (!logged() || typeof window.ssTgStatus !== 'function') { r.style.display = 'none'; return; }
      showButton(r);
      r.style.display = 'flex';
      try { var st = await window.ssTgStatus(); if (st && st.enabled === false) r.style.display = 'none'; } catch (e) {}
    }

    async function sendSite(blob, name) {
      var k = window.ssFreshToken ? await window.ssFreshToken(false) : token();
      var go = function (tok) {
        return fetch('/api/telegram/send-file?name=' + encodeURIComponent(name), {
          method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Authorization': 'Bearer ' + tok }, body: blob
        });
      };
      var r = await go(k);
      if (r.status === 401 && window.ssFreshToken) r = await go(await window.ssFreshToken(true));
      return r;
    }
    function wrapSite(orig) {
      if (typeof orig !== 'function' || orig.__ssTgSite) return orig;
      var fn = function (blob, filename) {
        var name = String(filename || '');
        var ext = (name.split('.').pop() || '').toLowerCase();
        if (!(armedAt && Date.now() - armedAt < ARM_MS && SEND[ext] && blob)) return orig.apply(this, arguments);
        armedAt = 0;
        var self = this, args = arguments;
        var fallback = function (msg) { toast(msg, 'error'); try { orig.apply(self, args); } catch (e) {} };   // then it is downloaded
        if (blob.size > LIMIT) { fallback(t("Fayl 25 MB dan katta — Telegram'ga yuborilmadi, yuklab olindi.")); return; }
        toast(t("📩 Fayl Telegram'ga yuborilmoqda…"), 'info');
        sendSite(blob, name).then(function (r) {
          if (r.ok) toast(t("✅ Fayl Telegram botingizga yuborildi"), 'success');
          else if (r.status === 409) fallback(t("Telegram ulanmagan — fayl yuklab olindi. Sozlamalarda botni ulang."));
          else if (r.status === 429) fallback(t("Juda tez-tez yuboryapsiz — fayl yuklab olindi."));
          else fallback(t("Telegram'ga yuborib bo'lmadi — fayl yuklab olindi."));
        }).catch(function () { fallback(t("Telegram'ga yuborib bo'lmadi — fayl yuklab olindi.")); });
      };
      fn.__ssTgSite = true;
      return fn;
    }
    var curS = wrapSite(window.downloadBlob);
    try {
      Object.defineProperty(window, 'downloadBlob', {
        configurable: true,
        get: function () { return curS; },
        set: function (v) { curS = wrapSite(v); }
      });
    } catch (e) { window.downloadBlob = curS; }

    var hook = function () {                     // the row is drawn each time the export window opens
      var o = window.openExportModal;
      if (typeof o !== 'function' || o.__ssTgRow) return false;
      var f = function () { var v = o.apply(this, arguments); render(); return v; };
      f.__ssTgRow = true;
      window.openExportModal = f;
      return true;
    };
    if (!hook()) document.addEventListener('DOMContentLoaded', hook);
  }
})();
