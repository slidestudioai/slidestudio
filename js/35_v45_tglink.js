/* =====================================================================
 * 35_v45_tglink.js  (v45) — Telegram bot bilan BIR XIL balans
 *  1) window.ssTgLink(): bir bosishda Telegram ochiladi (Start bosilsa akkaunt ulanadi). Tugma: Sozlamalar va balans oynasida.
 *  2) Botda varaq sarflansa / to'lov qilinsa — sayt balansi avtomatik yangilanadi (oynaga qaytganda va har 30 soniyada;
 *     server javob bermasa so'rovlar siyraklashadi — konsolni to'ldirmaydi).
 * Telegram Mini App ichida ishlamaydi (u allaqachon bot akkaunti bilan kirgan).
 * ===================================================================== */
(function () {
  'use strict';
  if (window.__ssTgLinkInit) return;
  window.__ssTgLinkInit = true;
  var tgw = window.Telegram && window.Telegram.WebApp;
  function toast(m, k) { try { if (typeof showToast === 'function') showToast(m, k || 'info'); } catch (e) {} }
  async function ask(title, text, okText) {
    try {
      if (window.Swal) { var r = await Swal.fire({ title: title, text: text, icon: 'question', showCancelButton: true, confirmButtonText: okText, cancelButtonText: 'Bekor', confirmButtonColor: '#d93025', reverseButtons: true, heightAuto: false }); return !!r.isConfirmed; }
    } catch (e) {}
    return confirm(title + '\n' + text);
  }

  /* v112: unlink — where do the PAID pages stay? -> 'google' | 'telegram' | null (cancel) */
  async function askKeep() {
    var title = 'Google va Telegram uzilsinmi?';
    var text = 'Pullik varaqlaringiz qayerda qolsin? Google — saytda Google bilan kirib ishlatasiz. Telegram — botda ishlatasiz. Kunlik bepul varaqlar ikkalasida ham alohida beriladi.';
    try {
      if (window.Swal) {
        var r = await Swal.fire({ title: title, text: text, icon: 'question', showCancelButton: true, showDenyButton: true,
          confirmButtonText: "💎 Google'da qolsin", denyButtonText: "💎 Telegram'ga o'tsin", cancelButtonText: 'Bekor',
          confirmButtonColor: '#4285F4', denyButtonColor: '#229ED9', heightAuto: false });
        return r.isConfirmed ? 'google' : (r.isDenied ? 'telegram' : null);
      }
    } catch (e) {}
    if (!confirm(title + '\n' + text)) return null;
    return confirm("Varaqlar Telegram'ga o'tsinmi? (OK — Telegram, Bekor — Google'da qoladi)") ? 'telegram' : 'google';
  }
  function keptToast(keep, d) {
    if (keep !== 'telegram') return 'Uzildi. Pullik varaqlar Google akkauntda qoldi.';
    if (d && d.move_failed) return "Uzildi, lekin varaqlarni o'tkazib bo'lmadi — ular Google akkauntda qoldi.";
    return "Uzildi. Pullik varaqlar Telegram akkauntiga o'tkazildi.";
  }

  /* v61: Mini App ichida — Google akkaunt holati: ulangan bo'lsa «Uzish», bo'lmasa «Google akkauntni ulash» */
  if (tgw && tgw.initData) {
    var gState = null, gAt = 0;
    var mpost = async function (action, keep) {
      var r = await fetch('/api/telegram/miniapp-link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ init_data: tgw.initData, action: action, keep: keep || '' }) });
      var j = {}; try { j = await r.json(); } catch (e) {}
      return { ok: r.ok, data: j };
    };
    window.ssGoogleStatus = async function (force) {
      if (!force && gState && Date.now() - gAt < 60000) return gState;
      try { var r = await mpost('status'); if (r.ok) { gState = r.data; gAt = Date.now(); } } catch (e) {}
      return gState || { linked: false };
    };
    window.ssGoogleDecorate = async function (root) {
      var els = (root || document).querySelectorAll('[data-google-link]');
      if (!els.length) return;
      var st = await window.ssGoogleStatus();
      els.forEach(function (el) {
        el.textContent = st.linked ? ('✅ Google ulangan' + (st.email ? ' (' + st.email + ')' : '') + ' · Uzish') : '🔗 Google akkauntni ulash';
        el.classList.toggle('is-linked', !!st.linked);
      });
    };
    window.ssGoogleLink = async function () {
      var st = await window.ssGoogleStatus(true);
      if (st.linked) {
        var keep = await askKeep();
        if (!keep) return;
        var u = await mpost('unlink', keep);
        if (u.ok) { toast(keptToast(keep, u.data)); setTimeout(function () { location.reload(); }, 1400); }
        else toast('Uzib bo\u2018lmadi. Keyinroq urinib ko\u2018ring.', 'error');
        return;
      }
      var r = await mpost('link');
      if (!r.ok || !r.data.url) { toast('Ulab bo\u2018lmadi. Keyinroq urinib ko\u2018ring.', 'error'); return; }
      toast('Brauzer ochiladi — Google bilan kiring, ulash o\u2018zi tugaydi.');
      try { tgw.openLink(r.data.url); } catch (e) { window.open(r.data.url, '_blank'); }
    };
    return;
  }

  function token() { try { return (typeof supabaseToken !== 'undefined') ? supabaseToken : ''; } catch (e) { return ''; } }
  function logged() { var t = token(); return !!t && t !== 'dev-token'; }

  /* v61: holat oldindan bilinadi — ulangan bo'lsa tugmada «Ulash» emas «Uzish» yoziladi */
  var tState = null, tAt = 0, tTok = '';
  window.ssTgStatus = async function (force) {
    if (!logged()) return { linked: false };
    if (!force && tState && tTok === token() && Date.now() - tAt < 60000) return tState;
    try { var r = await api('/api/telegram/link-status'); if (r.ok) { tState = r.data; tAt = Date.now(); tTok = token(); } } catch (e) {}
    return tState || { linked: false };
  };
  window.ssTgDecorate = async function (root) {
    var els = (root || document).querySelectorAll('[data-tg-link]');
    if (!els.length) return;
    var st = await window.ssTgStatus();
    els.forEach(function (el) {
      var short = el.getAttribute('data-tg-link') === 'short';
      el.textContent = st.linked ? (short ? 'Uzish' : '✅ Telegram ulangan · Uzish') : (short ? 'Ulash' : '✈️ Telegram botni ulash');
      el.classList.toggle('is-linked', !!st.linked);
      var lab = el.closest('.ss-set-row') && el.closest('.ss-set-row').querySelector('span');
      if (lab && short) lab.firstChild.textContent = st.linked ? 'Bot ulangan ✅' : 'Botni ulash';
    });
  };

  async function api(url, extra) {
    // v81.3: har doim YANGI token (eskirgani 401 berardi); 401 bo'lsa — sessiya yangilanib bir marta qayta
    var t = window.ssFreshToken ? await window.ssFreshToken(false) : token();
    var body = function (tok) { return JSON.stringify(Object.assign({ token: tok }, extra || {})); };
    var r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body(t) });
    if (r.status === 401 && window.ssFreshToken) {
      t = await window.ssFreshToken(true);
      r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body(t) });
    }
    var j = {}; try { j = await r.json(); } catch (e) {}
    return { ok: r.ok, status: r.status, data: j };
  }

  /* v69: after «Start» in the bot the site confirms by itself (checks every few seconds while the code lives) */
  var watchId = 0;
  function watchLinked(ms) {
    var id = ++watchId, until = Date.now() + Math.min(ms, 30 * 60000);
    (async function loop() {
      while (id === watchId && Date.now() < until) {
        await new Promise(function (r) { setTimeout(r, document.hidden ? 6000 : 3000); });
        if (document.hidden && Date.now() < until) continue;
        try {
          var st = await api('/api/telegram/link-status');
          if (st.ok && st.data && st.data.linked) {
            tState = { linked: true, enabled: true }; tAt = Date.now(); tTok = token();
            toast('✅ Telegram ulandi! Balans endi bot bilan bir xil.');
            try { window.ssTgDecorate(); } catch (e) {}
            try { if (typeof loadUserStats === 'function') loadUserStats(true); } catch (e) {}      // shared balance shows at once
            return;
          }
        } catch (e) {}
      }
    })();
  }

  var busy = false;
  window.ssTgLink = async function () {
    if (busy) return;
    if (!logged()) { toast('Avval Google bilan tizimga kiring.', 'error'); return; }
    busy = true;
    var win = null;
    var knownLinked = !!(tState && tState.linked && tTok === token());               // v61: ulanganligi ma'lum — bo'sh oyna ochilmaydi
    if (!knownLinked) { try { win = window.open('about:blank', '_blank'); } catch (e) { win = null; } }      // bosish paytida ochiladi (brauzer bloklamasin)
    try {
      var st = await api('/api/telegram/link-status');
      if (st.ok && st.data && st.data.linked) {
        if (win && !win.closed) win.close();
        // v61: allaqachon ulangan — uzishni taklif qilamiz
        var keep = await askKeep();                       // v112: where the paid pages stay
        if (keep) {
          var u = await api('/api/telegram/unlink', { keep: keep });
          if (u.ok) { tState = { linked: false, enabled: true }; tAt = Date.now(); toast(keptToast(keep, u.data)); try { if (typeof loadUserStats === 'function') loadUserStats(true); } catch (e) {} }
          else toast('Uzib bo\u2018lmadi. Keyinroq urinib ko\u2018ring.', 'error');
          try { window.ssTgDecorate(); } catch (e) {}
        }
        return;
      }
      var r = await api('/api/telegram/link-code');
      if (!r.ok || !r.data.url) {
        if (win && !win.closed) win.close();
        var m = r.data && r.data.error === 'db_not_ready' ? 'Server sozlanmagan (SUPABASE_SCHEMA.sql ishga tushirilmagan).'
          : (r.data && r.data.error === 'telegram_disabled' ? 'Telegram bot o‘chiq.' : 'Ulab bo‘lmadi. Keyinroq urinib ko‘ring.');
        toast(m, 'error');
        return;
      }
      toast('Telegram ochilmoqda… botda «Start» ni bosing.');
      if (win && !win.closed) win.location.href = r.data.url; else window.location.href = r.data.url;
      watchLinked((r.data.expires_in || 1800) * 1000);
    } catch (e) {
      if (win && !win.closed) win.close();
      toast('Ulab bo‘lmadi. Keyinroq urinib ko‘ring.', 'error');
    } finally { busy = false; }
  };

  /* Balansni bot bilan sinxron saqlash (jimgina; xato bo'lsa siyraklashadi) */
  var last = 0, fails = 0;
  async function sync() {
    if (document.hidden || !logged() || navigator.onLine === false) return;
    var now = Date.now();
    if (now - last < 30000) return;            // Audit H4: at most 1 call / 30 s on focus
    last = now;
    try {
      var r = await fetch('/api/user/usage', { headers: { Authorization: 'Bearer ' + token() } });
      if (!r.ok) throw new Error('http');
      var d = await r.json();
      if (d && !d.error && window.Monitoring && typeof window.Monitoring.applyServerUsage === 'function') window.Monitoring.applyServerUsage(d);
      fails = 0;
    } catch (e) { fails++; }
  }
  function loop() { setTimeout(function () { sync().then(loop, loop); }, Math.min(600000, 120000 * Math.pow(2, Math.min(fails, 2)))); }
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('focus', sync);
  loop();
})();
