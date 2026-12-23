/* Slide Studio v40 — (1) Namoyish: jonli GIF/video/animatsiya, oldindan yuklash, keshda saqlash
 *                    (2) Brauzerni yopib ochganda loyiha tiklanadi (IndexedDB)
 *                    (3) Chap panel miniatyuralari harakatsiz
 *                    (4) Eksport ogohlantirishlari
 * Namoyish eksport qilinadigan HTML bilan BIR XIL ko'rsatgich (29_v40_html_export.js) yordamida ishlaydi.
 */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function toast(m, k) { try { showToast(m, k); } catch (e) {  } }
  function safe(fn, d) { try { return fn(); } catch (e) { return d; } }

  // =====================================================================
  // 1) NAMOYISH
  // =====================================================================
  var cache = { frame: null, sig: '', ready: false, booting: null };
  var presOpen = false, skipRequested = false;

  // v81: imzo slayd JSON'ining TO'LIQ xeshi. Avval ~400 ta belgi tanlab olinardi — kichik o'zgarish (matn, joy)
  // ko'pincha sezilmay, namoyish ESKI holatni ko'rsatardi. Har slayd uchun natija eslab qolinadi (qayta hisob yo'q).
  var sigMemo = new WeakMap();
  function jsonHash(s) {
    var j = String(s.json || ''), m = sigMemo.get(s);
    if (m && m.j === j) return m.h;
    var h = 2166136261;
    for (var i = 0; i < j.length; i++) h = Math.imul(h ^ j.charCodeAt(i), 16777619);
    h = (h >>> 0).toString(36) + ':' + j.length;
    sigMemo.set(s, { j: j, h: h });
    return h;
  }
  function slideSig() {
    var parts = [String((window.slides || slides).length)];
    (window.slides || slides).forEach(function (s) {
      parts.push(jsonHash(s) + ':' + (s.transition || '') + ':' + (s.transDur || 0) + ':' + (s.transAuto || 0));
    });
    return parts.join('|');
  }

  // v81: GIF / rasm / video namoyishda QAYTA YUKLANMAYDI. Muharrirning MediaRAM xotirasida bor media — tayyor blob
  // nusxasi bilan beriladi (iframe internetga bormaydi); yo'qlari fonda xotiraga olinadi — keyingi safar darhol.
  // Avval har tahrirdan keyin namoyish butunlay qayta qurilib, barcha GIF'lar qaytadan yuklanardi (telefonda uzoq).
  function mediaFromRam(list) {
    var R = window.MediaRAM, urls = [], all = [];
    if (!R || typeof R.peek !== 'function') return { all: all, missing: urls };
    (function walk(n, depth) {
      if (!n || typeof n !== 'object' || depth > 8) return;
      Object.keys(n).forEach(function (k) {
        var v = n[k];
        if (k === 'text') return;
        if (typeof v === 'string') {
          if (!/^(https?:|\/api\/proxy-image)/i.test(v)) return;
          var hit = null; try { hit = R.peek(v); } catch (e) {}
          all.push(v);
          if (hit && hit.objectUrl) n[k] = hit.objectUrl;
          else urls.push(v);
        } else if (v && typeof v === 'object') walk(v, depth + 1);
      });
    })(list, 0);
    return { all: all, missing: urls };
  }

  function collectHeadAssets() {
    var out = '';
    document.querySelectorAll('link[rel="stylesheet"]').forEach(function (l) {
      if (/fonts\.googleapis\.com/.test(l.href || '')) out += '<link rel="stylesheet" href="' + l.href + '">';
    });
    document.querySelectorAll('style').forEach(function (st) {
      var t = st.textContent || '';
      if (/@font-face/.test(t) && t.length < 3e6) out += '<style>' + t.replace(/<\/style/gi, '') + '</style>';
    });
    return out;
  }

  function prepOverlay() {
    var o = $('ssPrepOverlay');
    if (!o) {
      o = document.createElement('div'); o.id = 'ssPrepOverlay';
      o.innerHTML = '<div class="ss-prep-card"><div class="ss-prep-title">Taqdimot tayyorlanmoqda…</div>' +
        '<div class="ss-prep-sub">Rasm, GIF, video va YouTube oldindan yuklanmoqda — namoyish qotmasdan ishlaydi</div>' +
        '<div class="ss-prep-track"><div class="ss-prep-fill"></div></div><div class="ss-prep-num">0%</div>' +
        '<button type="button" class="ss-prep-skip">Kutmasdan boshlash</button></div>';
      document.body.appendChild(o);
    }
    return o;
  }
  function setProgress(done, total) {
    var o = prepOverlay(), p = total ? Math.min(100, Math.round(done / total * 100)) : 100;
    var f = o.querySelector('.ss-prep-fill'), n = o.querySelector('.ss-prep-num');
    if (f) f.style.width = p + '%'; if (n) n.textContent = p + '%  (' + done + '/' + total + ')';
  }

  function destroyFrame() {
    if (cache.frame && cache.frame.parentNode) cache.frame.parentNode.removeChild(cache.frame);
    cache = { frame: null, sig: '', ready: false, booting: null };
  }

  async function buildFrame() {
    try { saveCurrentSlideState(); } catch (e) {  }
    var list = (window.slides || slides);
    var parsed = list.map(function (s) { try { return JSON.parse(s.json || '{}'); } catch (e) { return {}; } });
    try {
      var med = mediaFromRam(parsed);                        // nusxa (parsed) o'zgaradi, slaydlarning o'zi emas
      if (med.all.length && window.MediaRAM) {
        try { MediaRAM.setPinned(med.all); } catch (e) {}    // namoyish media'si xotiradan chiqarib yuborilmasin
        if (med.missing.length) { try { MediaRAM.warm(med.missing); } catch (e) {} }
      }
    } catch (e) {  }
    var sprites = {};
    try { if (window.ssBuildSprites) sprites = await window.ssBuildSprites(parsed); } catch (e) {  }
    window.__ssPresData = {
      project: { title: (typeof projectTitle === 'string' ? projectTitle : ''), slides: list.map(function (s) { return { json: s.json, transition: s.transition || '', transDur: s.transDur || 0, transAuto: s.transAuto || 0 }; }) },
      slides: parsed, sprites: sprites
    };
    var anim = ''; try { var ae = $('ssAnimStyle'); if (ae) anim = (ae.textContent || '').replace(/<\/style/gi, ''); } catch (e) {  }
    var html = '<!DOCTYPE html><html lang="uz" translate="no" class="notranslate"><head><meta charset="UTF-8"><meta name="google" content="notranslate"><base href="' + location.href.split('#')[0].replace(/"/g, '') + '">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' + collectHeadAssets() +
      '<style>' + anim + '\n' + (window.ssViewerCss || '') + '\nhtml,body{background:#000}#app{background:#0f0f12}</style></head><body>' +
      window.ssViewerShellHtml(parsed.length, true, false) +
      '<script>window.__SS_EMBED=true;<\/script><script>' + window.ssViewerRuntimeSource().replace(/<\/script/gi, '<\\/script') + '<\/script></body></html>';
    var fr = document.createElement('iframe');
    fr.id = 'presViewerFrame';
    fr.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
    fr.setAttribute('allowfullscreen', '');
    fr.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;visibility:hidden;z-index:5';
    fr.srcdoc = html;
    return fr;
  }

  function api() { return cache.frame && cache.frame.contentWindow && cache.frame.contentWindow.__ssPres; }

  function whenFrameLoaded(fr) {
    return new Promise(function (res) {
      if (fr.contentWindow && fr.contentWindow.__ssPres) return res();
      fr.addEventListener('load', function () { res(); }, { once: true });
    });
  }

  /** Viewerni tayyorlaydi (iframe + oldindan yuklash). Allaqachon tayyor bo'lsa — darhol. */
  async function ensureReady(visibleProgress) {
    var sig = slideSig();
    if (cache.frame && cache.sig === sig) {
      if (cache.ready) return true;
      if (cache.booting) { await cache.booting; return true; }
    } else if (cache.frame) {
      destroyFrame();
    }
    var ov = $('presentationOverlay');
    var fr = await buildFrame();
    cache.frame = fr; cache.sig = sig; cache.ready = false;
    ov.appendChild(fr);
    cache.booting = (async function () {
      await whenFrameLoaded(fr);
      var a = fr.contentWindow.__ssPres;
      await new Promise(function (res) {
        var h = function (ev) { if (ev.source === fr.contentWindow && ev.data && ev.data.ss === 'ready') { window.removeEventListener('message', h); res(); } };
        window.addEventListener('message', h);
        a.boot(0);
        if (skipRequested) a.skip();
      });
      cache.ready = true;
      try { a.pause(); } catch (e) {  }
    })();
    await cache.booting;
    return true;
  }

  async function startPresentationV40() {
    if (presOpen) return;
    var ov = $('presentationOverlay'); if (!ov) return;
    presOpen = true; skipRequested = false;
    try { saveCurrentSlideState(); } catch (e) {  }
    var needBuild = !(cache.frame && cache.ready && cache.sig === slideSig());
    var po = null;
    if (needBuild) {
      po = prepOverlay(); setProgress(0, 1); po.classList.add('show');
      po.querySelector('.ss-prep-skip').onclick = function () { skipRequested = true; var a = api(); if (a) a.skip(); };
    }
    ov.classList.add('pres-v40');
    // v42: muharrirning eski tugmalari (o'tkazish/X) HECH QACHON ko'rinmasin — faqat ko'rsatgichning o'z tugmalari qoladi
    try { Array.prototype.forEach.call(ov.querySelectorAll('.pres-controls,.close-pres-btn'), function (n) { n.style.setProperty('display', 'none', 'important'); }); } catch (e) {  }
    ov.style.display = 'flex'; ov.style.background = '#000';
    if (needBuild) { ov.style.visibility = 'hidden'; }   // tayyor bo'lguncha qora oyna ko'rinmasin
    try {
      var progress = function (ev) { if (cache.frame && ev.source === cache.frame.contentWindow && ev.data && ev.data.ss === 'progress') setProgress(ev.data.done, ev.data.total); };
      window.addEventListener('message', progress);
      await ensureReady(true);
      window.removeEventListener('message', progress);
    } catch (e) { console.warn('[v40] namoyish tayyorlash:', e); }
    if (po) po.classList.remove('show');
    ov.style.visibility = '';
    if (!presOpen) return;
    cache.frame.style.visibility = 'visible';
    var a = api(); if (a) { a.restart(0); try { cache.frame.contentWindow.focus(); } catch (e) {  } }
  }

  function closePresentationV40() {
    var ov = $('presentationOverlay');
    presOpen = false;
    var po = $('ssPrepOverlay'); if (po) po.classList.remove('show');
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) {  }
    try { var a = api(); if (a) a.pause(); } catch (e) {  }
    if (ov) { ov.style.display = 'none'; ov.style.visibility = ''; }
    try { if (cache.frame) cache.frame.style.visibility = 'hidden'; } catch (e) {  }
  }
  function nextV40() { var a = api(); if (a && presOpen) a.next(); }
  function prevV40() { var a = api(); if (a && presOpen) a.prev(); }

  window.startPresentation = startPresentationV40;
  window.closePresentation = closePresentationV40;
  window.nextPresentationSlide = nextV40;
  window.prevPresentationSlide = prevV40;
  window.ssPrewarmPresentation = function () { if (!presOpen && (!cache.ready || cache.sig !== slideSig())) { ensureReady(false).catch(function () {}); } };

  window.addEventListener('message', function (ev) {
    if (cache.frame && ev.source === cache.frame.contentWindow && ev.data && ev.data.ss === 'close') closePresentationV40();
  });
  // Namoyish tugmasi ustiga kelganda — fonda oldindan tayyorlab qo'yamiz (bosilganda darhol ochiladi)
  document.addEventListener('pointerover', function (e) {
    var t = e.target && e.target.closest && e.target.closest('.btn-slideshow'); if (t && !t.__ssw) { t.__ssw = true; setTimeout(function () { t.__ssw = false; }, 4000); window.ssPrewarmPresentation(); }
  }, { passive: true });

  // =====================================================================
  // 2) DOIMIY SAQLASH (IndexedDB) — brauzer yopilib ochilganda ham tayyor turadi
  // =====================================================================
  // DRAFT (auto-save): the deck survives a reload, a phone browser restart and the trip to the payment page.
  // One draft PER ACCOUNT (key = Supabase user id, or 'guest'), so another person on this browser never gets it.
  // It is deleted only when the user confirms «Akkauntdan chiqish» (handleLogout -> ssClearSavedProject).
  // IndexedDB (not localStorage): slides with images are far bigger than localStorage's ~5 MB, and the storage
  // lock in index.html keeps localStorage for the login token only.
  var DB_NAME = 'slide-studio-v40', STORE = 'project';
  // v83: a draft lives 3 days (here and in the cloud copy, backend/services/drafts.py), then it is not opened again
  var DRAFT_TTL_MS = 3 * 24 * 3600 * 1000;
  function draftKey(uid) {
    var u = (uid != null) ? uid : (window._ssAuthUid || '');
    return 'draft:' + (u ? String(u) : 'guest');
  }
  var dbp = null;
  function openDb() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      try {
        var rq = indexedDB.open(DB_NAME, 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore(STORE); };
        rq.onsuccess = function () { res(rq.result); };
        rq.onerror = function () { rej(rq.error); };
      } catch (e) { rej(e); }
    });
    return dbp;
  }
  function idbGet(key) { return openDb().then(function (db) { return new Promise(function (res, rej) { var r = db.transaction(STORE).objectStore(STORE).get(key); r.onsuccess = function () { res(r.result || null); }; r.onerror = function () { rej(r.error); }; }); }); }
  function idbPut(key, v) { return openDb().then(function (db) { return new Promise(function (res, rej) { var tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(v, key); tx.oncomplete = res; tx.onerror = function () { rej(tx.error); }; }); }); }
  function idbKeys() { return openDb().then(function (db) { return new Promise(function (res) { try { var r = db.transaction(STORE).objectStore(STORE).getAllKeys(); r.onsuccess = function () { res(r.result || []); }; r.onerror = function () { res([]); }; } catch (e) { res([]); } }); }); }
  // v84: the browser storage never fills up with old decks: other accounts' copies that are already in the cloud,
  // expired ones and the old single 'current' key are removed (at start-up, and when a save says «storage full»)
  async function cleanupOthers(keep) {
    try {
      var keys = await idbKeys();
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (k === keep) continue;
        var r = null;
        try { r = await idbGet(k); } catch (e) { r = null; }
        var expired = !r || Date.now() - (+r.savedAt || 0) > DRAFT_TTL_MS;
        var inCloud = r && +r.syncedAt && +r.syncedAt >= (+r.savedAt || 0);
        if (k === 'current' || expired || inCloud) await idbDel(k).catch(function () {});
      }
    } catch (e) {}
  }
  // this device's copy is in the cloud now (savedAt of that copy) — it may be replaced by the cloud copy next time
  function markSynced(key, savedAt) {
    idbGet(key).then(function (r) {
      if (r && +r.savedAt === +savedAt) { r.syncedAt = +savedAt; return idbPut(key, r); }
    }).catch(function () {});
  }
  function idbDel(key) { return openDb().then(function (db) { return new Promise(function (res) { var tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(key); tx.oncomplete = res; tx.onerror = res; }); }); }

  // blob: URL -> data: URL cache. Before, entries were never removed: every converted video/image stayed in RAM
  // as a base64 string for the whole session (also after the media was deleted from the slides).
  // Now only the URLs still used by the deck are kept (pruned after every save), and very big files are
  // not converted at all (they are session-only anyway, see fileToVideoUrl in 15_video_anim_btn.js).
  var MAX_PERSIST_BLOB = 60 * 1024 * 1024;
  var blobMap = new Map(), blobSeen = null;
  async function blobToData(u) {
    if (blobSeen) blobSeen.add(u);
    if (blobMap.has(u)) return blobMap.get(u);
    var p = fetch(u).then(function (r) { return r.blob(); }).then(function (b) {
      if (!b || b.size > MAX_PERSIST_BLOB) return null;
      return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = rej; fr.readAsDataURL(b); });
    }).catch(function () { return null; });
    blobMap.set(u, p); return p;
  }
  function pruneBlobMap() {
    if (!blobSeen) return;
    blobMap.forEach(function (_v, k) { if (!blobSeen.has(k)) blobMap.delete(k); });
    blobSeen = null;
  }
  async function detachBlobs(node, depth) {
    if (!node || typeof node !== 'object' || depth > 8) return;
    var keys = Object.keys(node);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], v = node[k];
      if (typeof v === 'string') { if (/^blob:/i.test(v)) { var d = await blobToData(v); if (d) node[k] = d; } }
      else if (v && typeof v === 'object') await detachBlobs(v, depth + 1);
    }
  }
  // A slide whose JSON has no blob: URL is saved as the same string: no JSON.parse + JSON.stringify of
  // every slide on every save (with inline images/videos that was tens of MB of work every 3.5 s).
  async function slideJsonForSave(j) {
    j = String(j || '{}');
    if (j.indexOf('blob:') < 0) return j;
    var p = {}; try { p = JSON.parse(j); } catch (e) { return j; }
    await detachBlobs(p, 0);
    return JSON.stringify(p);
  }

  /** v72: muharrir hali boshlang'ich holatda — bitta slayd, faqat «Sarlavha kiriting» kabi namuna matn, oq fon.
   *  Bunday holat saqlanmaydi (chiqishdan keyin yoki yangi akkauntda «bo'sh slayd» qoralama bo'lib qolmasin). */
  function isPristineDeck() {
    try {
      if (!Array.isArray(slides) || slides.length !== 1) return false;
      var ph = function (s) { s = String(s == null ? '' : s).trim(); return !s || !!(window.SSI18n && SSI18n.isPlaceholder && SSI18n.isPlaceholder(s)); };
      if (typeof projectTitle === 'string' && !ph(projectTitle)) return false;
      if (slides[0].transition) return false;
      var p = JSON.parse(slides[0].json || '{}');
      if (p.backgroundImage || p.backgroundGif || p.backgroundVideo) return false;
      var bg = String(p.background || '#ffffff').replace(/\s+/g, '').toLowerCase();
      if (['#ffffff', '#fff', 'white', 'rgb(255,255,255)', ''].indexOf(bg) < 0) return false;
      return (p.objects || []).every(function (o) {
        return !o || ((o.type === 'textbox' || o.type === 'i-text' || o.type === 'text') && ph(o.text));
      });
    } catch (e) { return false; }
  }
  window.ssIsPristineDeck = isPristineDeck;
  var savedKeys = {};                 // shu sessiyada haqiqatan saqlangan qoralamalar (faqat shularni o'chirish mumkin)
  var restoredKeys = {};              // v83: shu sessiyada ochilgan (tiklangan) qoralamalar — tozalansa ular ham o'chadi

  var lastSavedSig = '', saving = false, lastSavedContent = '';
  function contentSig() { return slideSig() + '|' + (typeof projectTitle === 'string' ? projectTitle : ''); }
  window.ssDraftDirtyContent = function () { return !!lastSavedContent && contentSig() !== lastSavedContent; };
  // v79: 2 AKKAUNT XAVFSIZLIGI. Ekrandagi slaydlar qaysi akkauntga tegishli — shu yerda eslanadi. Boshqa akkauntga
  // o'tilganda (sahifa qayta yuklanguncha bo'lgan 80 ms ichida «pagehide» avto-saqlashni chaqirardi) A akkauntning
  // slaydlari B akkaunt qoralamasiga yozilib qolardi. Endi: egasi boshqa bo'lsa — HECH NARSA yozilmaydi.
  // Istisno: mehmon -> akkaunt (mehmon slaydlari kirgandan keyin akkauntga o'tadi — 45_v63_guest_carry.js).
  var ownerKey = '';
  function aiBusy() { return !!(window.isAiApplyingCommands || window.isAiStreaming || safe(function () { return isAiApplyingCommands || isAiStreaming; }, false)); }
  function canvasBusy() { return safe(function () { return !!(canvas && (canvas._currentTransform || (canvas.getActiveObject && canvas.getActiveObject() && canvas.getActiveObject().isEditing))); }, false) || safe(function () { return !!_switchBusy; }, false); }
  setTimeout(function () { window.__ssRestoreChecked = true; }, 12000);
  var armedAt = Date.now() + 8000;   // ishga tushgandan keyin 8 soniya saqlanmaydi (tiklash tugashi uchun)
  async function persistNow(force) {
    if (saving || typeof indexedDB === 'undefined') return;
    if (window.__ssUserLogout || window.__ssAcctSwitch) return; // logging out / switching account: nothing is written
    if (!window.__ssRestoreChecked || (!force && Date.now() < armedAt)) return;
    if (!slides || !slides.length) return;
    if (safe(function () { return Date.now() < _canvasLoadingUntil; }, false)) return;   // half-loaded canvas: never save it
    if (!force && (aiBusy() || canvasBusy())) return;
    // v93: «✏️ Tahrirlash» shows the slides as they were when the message was sent — only a temporary view. Saving
    // it would put the OLD slides in place of the newest ones (also in the cloud) if the tab is closed meanwhile.
    if (window.ssInEditPreview && window.ssInEditPreview()) return;
    saving = true;
    try {
      if (!canvasBusy()) safe(function () { saveCurrentSlideState(); });
      var key = draftKey();
      if (ownerKey && ownerKey !== key && ownerKey !== draftKey('')) return;   // v79: begona akkauntga yozilmaydi
      ownerKey = key;
      var list = slides, sig = key + '|' + slideSig() + '|' + (typeof projectTitle === 'string' ? projectTitle : '') + '|' + activeIndex;
      if (sig === lastSavedSig) return;
      if (!isPristineDeck() && window.__ssRestoreAskDone) window.__ssRestoreAskDone(false);   // v92: edits = new deck kept
      if (isPristineDeck()) {
        // v84: an empty / starting deck («Sarlavha Kiriting») is NEVER saved — and it never deletes anything either.
        // Before, a restored deck that only LOOKED empty for a moment (a failed load, a blank canvas) deleted the
        // account's draft here AND in the cloud — the work of the other device was gone. Clearing on purpose is the
        // «Hamma varaqni tozalash» button: it deletes both copies itself (window.ssDropDraft).
        lastSavedSig = sig;
        return;
      }
      var out = [];
      blobSeen = new Set();
      for (var i = 0; i < list.length; i++) {
        out.push({ json: await slideJsonForSave(list[i].json), thumb: list[i].thumb || '', imageNumbers: list[i].imageNumbers || [], transition: list[i].transition || '',
                   transDur: list[i].transDur || 0, transAuto: list[i].transAuto || 0, bgType: list[i].bgType, bgVal: list[i].bgVal });
      }
      if (window.__ssUserLogout) return;
      pruneBlobMap();
      // «Shu qurilmadagini qoldirish»: this deck must count as newer than the other device's one even when the clock of
      // this device is behind
      // cloudAt: the saved_at of the cloud copy this device already has (uploaded or opened). Before, a new local
      // save dropped it: when the last upload had not finished (too big, page closed), the account's OWN older cloud
      // copy looked like «a newer deck from another device» on the next start and replaced the newer local deck.
      var rec = { v: 2, owner: key, title: projectTitle, activeIndex: activeIndex, slides: out, savedAt: stamp(Math.max(Date.now(), cloud.forceAt || 0)),
                  cloudAt: cloud.mine || 0, device: DEVICE };
      // v105: a REAL edit: the slides / title changed (not only the selected slide) and not the re-save right after a
      // deck was opened / synced (pictures load, texts are measured again)
      var content = contentSig();
      if (Date.now() > cloud.settleUntil) { if (content !== lastSavedContent) cloud.seq++; }
      else cloud.baseContent = content;                // still settling: the opened deck as it looks now
      lastSavedContent = content;
      cloud.forceAt = 0;
      try { await idbPut(key, rec); }
      catch (eq) {
        // v84: the browser storage is full: old copies are removed and it is tried once more; the CLOUD save below
        // goes on anyway (before, the error skipped it and the deck stayed nowhere)
        console.warn('[draft] brauzer xotirasiga yozilmadi — eski nusxalar tozalanadi', eq);
        await cleanupOthers(key);
        try { await idbPut(key, rec); } catch (eq2) { console.warn('[draft] brauzer xotirasi to‘la — faqat bulutga saqlanadi'); }
      }
      savedKeys[key] = true;
      lastSavedSig = sig;
      cloudQueue(rec, force);                     // v83: the same draft goes to the account's cloud copy
    } catch (e) { console.warn('[v40] saqlash:', e); }
    finally { saving = false; blobSeen = null; }
  }
  setInterval(function () { if (document.visibilityState === 'visible') persistNow(false); }, 3500);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') persistNow(true); });
  window.addEventListener('pagehide', function () { persistNow(true); });
  window.ssPersistNow = function () { return persistNow(true); };
  /** v82.3: true = there are edits the auto-saved draft does not have yet («Saytdan chiqasizmi?» only then) */
  window.ssDraftDirty = function () {
    try {
      if (!canvasBusy()) safe(function () { saveCurrentSlideState(); });
      var key = draftKey();
      if (ownerKey && ownerKey !== key && ownerKey !== draftKey('')) return false;     // not this account's draft
      if (isPristineDeck()) return false;
      var sig = key + '|' + slideSig() + '|' + (typeof projectTitle === 'string' ? projectTitle : '') + '|' + activeIndex;
      if (sig === lastSavedSig) return false;
      persistNow(true);                         // try to save now (the user may press «Cancel» and stay)
      return true;
    } catch (e) { return true; }
  };
  // =====================================================================
  // v83: BULUTDAGI NUSXA — bitta akkaunt = bitta oxirgi taqdimot (sayt, Telegram Mini App, telefon brauzeri).
  // Before, the deck lived only in THIS browser: the Mini App and the computer each had a different one.
  // Saved ~10 s after the last change (at once when the page is hidden); the newest copy wins when opening.
  // =====================================================================
  // this browser's own id: a cloud copy saved from HERE is never «a newer deck from another device» (before, a reload
  // asked «На другом устройстве есть более новая презентация» about this computer's own save)
  var DEVICE = (function () {
    try {
      var d = localStorage.getItem('ss-device-id');
      if (!d) { d = 'dv' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); localStorage.setItem('ss-device-id', d); }
      return d;
    } catch (e) { return ''; }
  })();
  window.ssDeviceId = function () { return DEVICE; };
  // v105: the last 3 digits of every saved_at this browser writes are its own tag (0..999). Then a cloud copy saved by
  // THIS browser — another tab, or the last save of the page before a reload that arrived late — is recognised as
  // ours and never shown as «a newer deck on another device» (the server keeps the tag, also when it corrects a clock).
  var TAG = (function () { var h = 7; for (var i = 0; i < DEVICE.length; i++) h = (h * 31 + DEVICE.charCodeAt(i)) % 1000; return h; })();
  function stamp(t) { var v = Math.floor(t / 1000) * 1000 + TAG; return v < t ? v + 1000 : v; }
  function isMine(at) { return !!(DEVICE && at > 0 && (at % 1000) === TAG); }
  window.ssSaveStampIsMine = isMine;
  var cloud = { timer: null, pending: null, busy: false, tooBig: false, savedAt: 0,
                seq: 0, syncedSeq: 0, settleUntil: 0, baseContent: '',   // v105: real edits made here / of them in the cloud
                mine: 0,        // saved_at of the deck this device has in sync with the cloud (saved or opened)
                localAt: 0 };   // saved_at of this device's last local save
  function cloudOn() {
    try {
      if (typeof window.fetch !== 'function') return false;
      var t = (typeof supabaseToken !== 'undefined') ? supabaseToken : '';
      return !!(t && t !== 'dev-token' && window._ssAuthUid && draftKey() !== draftKey(''));
    } catch (e) { return false; }
  }
  async function cloudAuth() {
    var t = '';
    try { t = window.ssFreshToken ? await window.ssFreshToken(false) : supabaseToken; } catch (e) { t = (typeof supabaseToken !== 'undefined') ? supabaseToken : ''; }
    return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + t };
  }
  // v84: what happened to the cloud copy — visible in the console and in Settings (ssCloudStatus), and a toast when
  // it keeps failing. Before, a failing save was silent: every device just kept its own deck.
  var status = { ok: 0, fail: 0, lastOkAt: 0, error: '', off: '' };
  window.ssCloudStatus = function () { return Object.assign({ on: cloudOn(), mine: cloud.mine, cloudAt: cloud.savedAt }, status); };
  function cloudFailed(reason, code) {
    status.fail++; status.error = reason + (code ? ' (' + code + ')' : '');
    console.warn('[draft] bulutga saqlanmadi: ' + status.error);
    if (status.fail === 3) toast('Taqdimot boshqa qurilmalarga yuborilmayapti: ' + reason + '. Faqat shu qurilmada saqlanyapti.', 'error');
  }
  // the cloud copy without the slide thumbnails (they are made again when the deck is opened): much smaller,
  // so decks with pictures fit under the size limit more often
  function cloudCopy(rec) {
    return Object.assign({}, rec, { slides: (rec.slides || []).map(function (x) { return Object.assign({}, x, { thumb: '' }); }) });
  }
  function cloudQueue(rec, now) {
    cloud.localAt = Math.max(cloud.localAt, +rec.savedAt || 0);
    if (!cloudOn()) {
      var signedIn = safe(function () { return !!(supabaseToken && supabaseToken !== 'dev-token'); }, false);
      if (signedIn && status.off !== 'no-uid') { status.off = 'no-uid'; console.warn('[draft] bulut o‘chiq: akkaunt ID hali ma’lum emas'); }
      return;
    }
    if (cloud.tooBig || cloud.disabled) return;
    cloud.pending = { rec: rec, key: draftKey(), seq: cloud.seq, content: lastSavedContent };
    clearTimeout(cloud.timer);
    if (cloud.hold) return;                       // a conflict is waiting for the user's choice: nothing is uploaded
    cloud.timer = setTimeout(cloudFlush, now ? 0 : 4000);   // v84: 4 s after the last edit (was 10 s)
  }
  async function cloudFlush() {
    var job = cloud.pending;
    if (!job || cloud.busy) return;
    if (job.key !== draftKey() || window.__ssUserLogout || window.__ssAcctSwitch) { cloud.pending = null; return; }
    cloud.pending = null; cloud.busy = true;
    try {
      var body = JSON.stringify({ deck: cloudCopy(job.rec), saved_at: job.rec.savedAt });
      // keepalive: a small deck saved while the tab is closing still reaches the server (limit 64 KB)
      var r = await fetch('/api/draft/save', { method: 'POST', headers: await cloudAuth(), keepalive: body.length < 60000, body: body });
      if (r.status === 429) {
        if (!cloud.pending) cloud.pending = job;                 // saved too often — try again in a moment
      } else if (r.status === 413) {
        cloud.tooBig = true;
        status.error = 'too_large ' + Math.round(body.length / 1048576 * 10) / 10 + ' MB';
        console.warn('[draft] bulutga saqlanmadi: ' + status.error);
        toast('Taqdimot juda katta (ko‘p rasm/video) — faqat shu qurilmada saqlandi.', 'info');
      } else if (r.ok) {
        var j = await r.json().catch(function () { return {}; });
        status.ok++; status.fail = 0; status.error = ''; status.lastOkAt = Date.now();
        if (status.ok === 1) console.info('[draft] bulutga saqlandi (' + Math.round(body.length / 1024) + ' KB)');
        cloud.savedAt = Math.max(cloud.savedAt, +j.saved_at || job.rec.savedAt);
        if (j.kept_newer) onNewerElsewhere(+j.saved_at || 0);    // another device of this account saved a newer deck
        else {
          cloud.mine = Math.max(cloud.mine, +j.saved_at || job.rec.savedAt); markSynced(job.key, job.rec.savedAt);
          cloud.syncedSeq = Math.max(cloud.syncedSeq, job.seq || 0); cloud.unsyncedLocal = false; if (job.content) cloud.baseContent = job.content;
        }
      } else {
        var msg = '';
        try { msg = String((await r.json()).error || ''); } catch (e) {}
        var fresh = '';
        if (r.status === 401 && !job.authRetry && window.ssFreshToken) {
          try { fresh = await window.ssFreshToken(true); } catch (e) { fresh = ''; }
        }
        if (fresh) {
          // v92: the token had run out (tab asleep): refresh it and send the same deck once more,
          // instead of turning the cloud off for the whole session
          job.authRetry = true;
          if (!cloud.pending) { cloud.pending = job; cloud.retryIn = 500; }
        } else if (r.status === 401 || /cloud_drafts|SUPABASE_SCHEMA|Supabase/i.test(msg)) {
          cloud.disabled = true;                                   // not configured / not signed in: no endless retries
          status.fail = 2;                                         // -> the toast comes at once (no retries follow)
          cloudFailed(r.status === 401 ? 'akkaunt tasdiqlanmadi' : 'serverda bulut sozlanmagan', r.status);
        } else {
          cloudFailed(r.status >= 500 ? 'server vaqtincha javob bermadi' : 'saqlab bo‘lmadi', r.status);
          if (r.status >= 500 && !cloud.pending) { cloud.pending = job; cloud.retryIn = 15000; }   // try again
        }
      }
    } catch (e) {
      cloudFailed('internet yo‘q', 0);
      if (!cloud.pending) { cloud.pending = job; cloud.retryIn = 15000; }      // no network: try again
    }
    finally {
      cloud.busy = false;
      if (cloud.pending) { clearTimeout(cloud.timer); cloud.timer = setTimeout(cloudFlush, cloud.retryIn || 3000); cloud.retryIn = 0; }
    }
  }
  async function cloudLoad() {
    if (!cloudOn()) return null;
    try {
      cloud.loadOk = false;
      var r = await fetch('/api/draft/load', { method: 'POST', headers: await cloudAuth(), body: '{}' });
      if (!r.ok) { console.warn('[draft] bulutdan o‘qib bo‘lmadi (' + r.status + ')'); return null; }
      var j = await r.json();
      cloud.loadOk = true;                        // the cloud answered (also «no deck»): it is the account's truth
      var d = j && j.deck;
      if (!d || !Array.isArray(d.slides) || !d.slides.length) return null;
      var at = +j.saved_at || 0;
      if (at && Date.now() - at > DRAFT_TTL_MS + 3600000) return null;
      cloud.savedAt = Math.max(cloud.savedAt, at);
      return Object.assign({}, d, { owner: draftKey(), savedAt: at, fromCloud: true });
    } catch (e) { return null; }
  }
  function cloudDelete() {
    if (!cloudOn()) return;
    cloudAuth().then(function (h) { return fetch('/api/draft/delete', { method: 'POST', headers: h, body: '{}' }); }).catch(function () {});
  }
  window.ssCloudSavedAt = function () { return cloud.savedAt; };

  // ---------------------------------------------------------------- same account, several devices
  // Before, the cloud copy was read only when the page opened: a tab left open on the computer kept its old deck,
  // never saw the phone's newer one, and the two devices showed different slides. Now an open tab looks at the time of
  // the cloud copy when it comes back to the screen and every minute. Newer and nothing unsaved here -> it is opened;
  // edits on both devices -> the user chooses.
  var syncBar = null, syncBusy = false;
  async function cloudPeek() {
    if (!cloudOn()) return 0;
    try {
      var r = await fetch('/api/draft/peek', { method: 'POST', headers: await cloudAuth(), body: '{}' });
      if (!r.ok) return 0;
      var j = await r.json();
      return +j.saved_at || 0;
    } catch (e) { return 0; }
  }
  function localUnsaved() {
    // v105: edits made HERE that the cloud does not have. Before, any difference counted: another slide selected
    // (activeIndex), a picture that finished loading, a text measured again after opening — and a newer deck from the
    // other device then asked «Qaysi birini qoldiramiz?» although nothing was edited here.
    if (isPristineDeck()) return false;
    if (cloud.unsyncedLocal) return true;
    if (cloud.seq > cloud.syncedSeq) return true;
    if (Date.now() <= cloud.settleUntil) return false;  // a deck was just opened / synced: pictures, fonts settle
    // edits not even saved here yet (the last 3.5 s): the slides differ from the deck last opened / synced here.
    // No such deck: it was made here and never reached the cloud.
    try { return !cloud.baseContent || contentSig() !== cloud.baseContent; } catch (e) { return false; }
  }
  function settle(ms) { cloud.settleUntil = Math.max(cloud.settleUntil, Date.now() + (ms || 8000)); cloud.syncedSeq = cloud.seq; cloud.unsyncedLocal = false; try { cloud.baseContent = contentSig(); } catch (e) {} }
  function sigNow() {
    return draftKey() + '|' + slideSig() + '|' + (typeof projectTitle === 'string' ? projectTitle : '') + '|' + activeIndex;
  }
  async function applyCloudDeck() {
    if (syncBusy) return false;
    syncBusy = true;
    try {
      var d = await cloudLoad();
      if (!d || !Array.isArray(d.slides) || !d.slides.length) return false;
      safe(function () { projectTitle = d.title || projectTitle; var te = $('presentationTitle'); if (te) te.innerText = projectTitle; });
      slides.length = 0;
      d.slides.forEach(function (x) {
        var o = { json: x.json || '{}', thumb: x.thumb || '', imageNumbers: x.imageNumbers || [], transition: x.transition || '', transDur: x.transDur || 0, transAuto: x.transAuto || 0 };
        if (x.bgType) { o.bgType = x.bgType; o.bgVal = x.bgVal; }
        slides.push(o);
      });
      activeIndex = Math.max(0, Math.min(slides.length - 1, d.activeIndex || 0));
      safe(function () { bumpObjectIdCounterFromSlides(); });
      safe(function () { recalculateGlobalImageCounter(); });
      safe(function () { _lastRenderedSlideIndex = -1; });
      safe(function () { renderSidebar(); });
      try { await loadSlideCanvasAsync(activeIndex); } catch (e) {}
      safe(function () { updateSlideCounterUI(); });
      cloud.mine = Math.max(cloud.mine, +d.savedAt || 0);
      cloud.localAt = cloud.mine;
      idbPut(draftKey(), Object.assign({}, d, { fromCloud: undefined, syncedAt: +d.savedAt || 0 })).catch(function () {});
      lastSavedSig = sigNow();                 // the opened deck is not «a new edit» to upload again
      lastSavedContent = contentSig();
      settle(8000);
      return true;
    } finally { syncBusy = false; }
  }
  function hideSyncBar() { if (syncBar) { syncBar.remove(); syncBar = null; } }
  function showSyncBar(at) {
    hideSyncBar();
    syncBar = document.createElement('div');
    syncBar.className = 'ss-sync-bar'; syncBar.setAttribute('role', 'alert');
    syncBar.innerHTML = '<span>Siz shu yerda tahrirlayotgan paytda bu akkauntda <b>boshqa joyda</b> (boshqa qurilma yoki Telegram Mini App) yangiroq taqdimot saqlandi. Qaysi birini qoldiramiz?</span>' +
      '<div class="ss-sync-btns"><button type="button" class="ss-sync-open">Yangisini ochish</button>' +
      '<button type="button" class="ss-sync-keep">Shu qurilmadagini qoldirish</button></div>';
    syncBar.querySelector('.ss-sync-open').addEventListener('click', async function () {
      hideSyncBar();
      cloud.hold = false; cloud.pending = null;
      if (await applyCloudDeck()) toast('Boshqa qurilmadagi oxirgi taqdimot ochildi ✅');
    });
    syncBar.querySelector('.ss-sync-keep').addEventListener('click', function () {
      hideSyncBar();
      cloud.hold = false;
      cloud.mine = Math.max(cloud.mine, at);    // do not ask again about this version
      cloud.forceAt = at + 1;
      lastSavedSig = '';                          // save this deck now: it becomes the newest one
      persistNow(true);
    });
    document.body.appendChild(syncBar);
  }
  async function onNewerElsewhere(at, force) {
    if (!at || (!force && at <= cloud.mine) || syncBusy) return;
    if (aiBusy() || canvasBusy()) return;          // not in the middle of an AI answer or a drag: the next check decides
    if (isMine(at)) {
      // v105: saved by THIS browser (another tab / the page before a reload) — never «another device»
      cloud.mine = Math.max(cloud.mine, at);
      if (localUnsaved() || window.__ssRestoreDeclined || window.__ssRestoreAsking) {
        cloud.forceAt = at + 1000; lastSavedSig = ''; persistNow(true);    // this tab's deck is the newest edit
      } else if (await applyCloudDeck()) toast('Boshqa oynadagi oxirgi o‘zgarishlar ochildi ✅');
      return;
    }
    if (!force && !localUnsaved()) {               // a known conflict (force) is always the user's choice
      if (await applyCloudDeck()) toast('Boshqa qurilmadagi oxirgi o‘zgarishlar ochildi ✅');
      return;
    }
    showSyncBar(at);
  }
  async function checkCloud() {
    if (!cloudOn() || document.visibilityState !== 'visible' || !window.__ssRestoreChecked) return;
    var at = await cloudPeek();
    if (at > Math.max(cloud.mine, cloud.localAt) + 500) onNewerElsewhere(at);
  }
  window.ssCheckCloudDeck = checkCloud;
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') setTimeout(checkCloud, 400); });
  window.addEventListener('focus', function () { setTimeout(checkCloud, 400); });
  setInterval(checkCloud, 60000);
  /** v83: «Hamma varaqni tozalash» — this account's draft is removed here AND in the cloud at once (no reload surprise). */
  window.ssDropDraft = function () {
    var key = draftKey();
    clearTimeout(cloud.timer); cloud.pending = null;
    delete savedKeys[key]; delete restoredKeys[key];
    lastSavedSig = '';
    cloud.savedAt = 0; window.__ssDraftSavedAt = 0;
    cloudDelete();
    return idbDel(key).catch(function () {});
  };

  /** v79: shu akkauntning qoralamasi qachon saqlangan (ms, yo'q bo'lsa 0) — 36_v45_tgdeck.js «eng oxirgisi» uchun.
   *  v83: the cloud copy counts too (the newest edit on ANY device of this account). */
  window.ssDraftSavedAt = async function () {
    var local = 0;
    try { var rec = await pTimeoutP(idbGet(draftKey()), 3000); local = (rec && rec.owner === draftKey() && +rec.savedAt) || 0; }
    catch (e) { local = 0; }
    return Math.max(local, cloud.savedAt || 0, window.__ssDraftSavedAt || 0);
  };
  /** v84: before a logout the deck goes to the cloud NOW (the cloud save waits 10 s after the last edit — the last
   *  edits were lost when the local copy was deleted right away). Resolves when done or after `ms`. */
  window.ssFlushCloud = async function (ms) {
    try { await persistNow(true); } catch (e) {}
    if (cloud.pending) { clearTimeout(cloud.timer); cloudFlush(); }
    var until = Date.now() + (ms || 5000);
    while ((cloud.busy || cloud.pending) && Date.now() < until) await new Promise(function (r) { setTimeout(r, 100); });
  };
  /** Logout (confirmed): this account's draft + the guest draft are deleted. The old single 'current' key too. */
  window.ssClearSavedProject = function (uid) {
    lastSavedSig = '';
    if (typeof indexedDB === 'undefined') return Promise.resolve();
    return Promise.all([idbDel(draftKey(uid)), idbDel(draftKey('')), idbDel('current')]).catch(function () {});
  };

  /** 03_auth_project.js: initProjectFromUrl() calls this AFTER the account is known (appInit awaits the auth). */
  window.ssLoadSavedProject = async function () {
    window.__ssRestoreChecked = true;
    armedAt = Date.now() + 4000;
    if (typeof indexedDB === 'undefined') return null;
    // a fresh guest deck carried through the Google login wins (45_v63_guest_carry.js restores it)
    try { if (window.__ssAuthStorage && window.__ssAuthStorage.getItem('ss-auth-v39-guest')) return null; } catch (e) {}
    // v84: the bot opens a deck of its own («✏️ Muharrirda tahrirlash», 36_v45_tgdeck.js): no old draft, no question
    if (window.__ssTgDeckPending) return null;
    try {
      ownerKey = draftKey();
      var key = draftKey();
      var pair = await Promise.all([pTimeoutP(idbGet(key), 3000), pTimeoutP(cloudLoad(), 7000)]);
      var local = pair[0], cl = pair[1], rec = null;
      if (local && (local.owner !== key || !Array.isArray(local.slides) || !local.slides.length)) local = null;
      if (local && Date.now() - (+local.savedAt || 0) > DRAFT_TTL_MS) {      // v83: 3 days passed — not opened again
        idbDel(key).catch(function () {});
        local = null;
      }
      setTimeout(function () { cleanupOthers(key); }, 5000);
      // v84: for a signed-in account the CLOUD is the truth. This device's copy opens only when it has edits the
      // cloud does not have yet (saved here, the upload did not finish — e.g. the site was closed at once); they are
      // uploaded then. A copy already in the cloud is never preferred over the cloud (device clocks may differ).
      var unsynced = !!(local && !(+local.syncedAt && +local.syncedAt >= (+local.savedAt || 0)));
      if (cloudOn() && cloud.loadOk) {
        if (unsynced) {
          rec = local;
          var knownCloud = Math.max(+local.cloudAt || 0, +local.syncedAt || 0);
          cloud.mine = Math.max(cloud.mine, knownCloud);
          if (cl && DEVICE && (cl.device === DEVICE || isMine(+cl.savedAt || 0))) {
            // both copies are from THIS browser: the newer one simply opens, nothing to ask
            if ((+cl.savedAt || 0) > (+local.savedAt || 0)) rec = cl;
            cloud.mine = Math.max(cloud.mine, +cl.savedAt || 0);
          } else if (cl && (+cl.savedAt || 0) > knownCloud + 500) {
            // edits here AND a newer deck from another device: nothing is uploaded until the user chooses — after the
            // «Oldingi taqdimotingiz bor» question is answered (before, this ran behind the open question)
            cloud.hold = true;
            var clAt = +cl.savedAt || 0;
            var askLater = function () {
              if (window.__ssRestoreAsking) return setTimeout(askLater, 800);
              if (window.__ssRestoreDeclined) { cloud.hold = false; return; }    // «Yangi taqdimot»: nothing to merge
              onNewerElsewhere(clAt, true);
            };
            setTimeout(askLater, 1500);
          }
        } else {
          rec = cl;
          if (!cl && local) idbDel(key).catch(function () {});              // removed / expired in the cloud
        }
      } else {
        rec = (cl && (!local || (+cl.savedAt || 0) > (+local.savedAt || 0))) ? cl : local;   // guest / no answer
      }
      if (rec && rec === cl) {
        cloud.mine = Math.max(cloud.mine, +cl.savedAt || 0);
        idbPut(key, Object.assign({}, cl, { fromCloud: undefined, syncedAt: +cl.savedAt || 0 })).catch(function () {});
      }
      if (!rec) return null;
      // v84: an OLDER deck opens only when the user says so («Ochish» / «Yangi taqdimot»): one from another device
      // (the cloud — also after a logout + sign-in) or one not touched for 30 min. A reload while working (this device
      // saved it in the last 30 min) just opens it. (sessionStorage is wiped by the storage lock in index.html.)
      // v93: the user wants the question on EVERY new open of the site (a reload too), not only after 30 min —
      // a reload opened the old deck by itself. Asked once per page load.
      var working = false;
      if (window.__ssRestoreAsking || window.__ssRestoreDeclined) return null;   // already asked on this page load
      var accept = function () {
        settle(10000);
        if (!rec.fromCloud) {                       // this device's own copy (edits not in the cloud yet)
          cloud.localAt = Math.max(cloud.localAt, +rec.savedAt || 0);
          cloud.mine = Math.max(cloud.mine, +rec.syncedAt || 0, +rec.cloudAt || 0);
          if (unsynced) cloud.unsyncedLocal = true;
        }
        lastSavedSig = '';
        restoredKeys[key] = true;
        window.__ssDraftSavedAt = +rec.savedAt || 0;               // v79: Mini App — botdagi taqdimot yangiroqmi?
        return rec;
      };
      var decline = function () {
        cloud.mine = Math.max(cloud.mine, +rec.savedAt || 0, cl ? (+cl.savedAt || 0) : 0);   // not opened again by itself
        window.__ssRestoreDeclined = true;
      };
      // v109: opened from the bot for a NEW deck (a topic, «🆕 Yangi slayd», pictures): the old deck is not offered —
      // before, «Oldingi taqdimotingiz bor» came up over the deck the AI was already making
      if (window.__ssFreshDeck || FRESH_FROM_BOT) { decline(); return null; }
      if (!working && !window.__ssNoRestoreAsk) {
        // v92: the editor opens fully first (a new deck); the choice is a card INSIDE the page, not a full-screen
        // window in front of a half-loaded editor. «Ochish» puts the old deck in place of the new one.
        askRestore(rec).then(async function (ok) {
          if (!ok) { decline(); return; }
          if (key !== draftKey()) return;                            // the account changed meanwhile
          try { if (await window.ssOpenSavedDeck(accept())) { globalHistory = []; historyStep = -1; recordGlobalState(); } }
          catch (e) { console.warn('[draft] ochilmadi', e); }
        });
        return null;
      }
      return accept();
    } catch (e) { return null; }
  };
  // read at load, before 33_v43_telegram.js takes &topic= off the address
  var FRESH_FROM_BOT = /[?&](topic|tgalbum)=/.test(location.search);    // v120: not «new=1» — that one asks
  function askRestore(rec) {
    if (window.__ssNoRestoreAsk) return Promise.resolve(true);         // tests / embedded uses
    window.__ssRestoreAsking = true;
    return new Promise(function (resolve) {
      var n = (rec.slides || []).length;
      var t = String(rec.title || '').trim();
      var when = '';
      try {
        var d = new Date(+rec.savedAt || Date.now());
        var today = new Date().toDateString() === d.toDateString();
        var L = (window.SSI18n && SSI18n.lang) || 'uz';
        when = (today ? ({ ru: 'сегодня ', en: 'today ' }[L] || 'bugun ') : d.toLocaleDateString() + ' ') + d.toTimeString().slice(0, 5);
      } catch (e) {}
      var ov = document.createElement('div');
      ov.className = 'ss-restore-ask'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'false');
      ov.innerHTML = '<div class="ss-ra-card"><b class="ss-ra-h">Oldingi taqdimotingiz bor</b>' +
        '<div class="ss-ra-meta"></div>' +
        '<div class="ss-ra-btns"><button type="button" class="ss-ra-open">Ochish</button>' +
        '<button type="button" class="ss-ra-new">Yangi taqdimot</button></div>' +
        '<div class="ss-ra-note">Yangi taqdimotda ishlay boshlasangiz, eskisining o‘rniga yangisi saqlanadi.</div></div>';
      var L2 = (window.SSI18n && SSI18n.lang) || 'uz';
      var cnt = L2 === 'ru' ? n + ' слайд(ов)' : (L2 === 'en' ? n + (n === 1 ? ' slide' : ' slides') : n + ' ta varoq');
      ov.querySelector('.ss-ra-meta').textContent = (t ? '«' + t + '» · ' : '') + cnt + (when ? ' · ' + when : '');
      var unhook = null;
      var done = function (v) {
        if (!window.__ssRestoreAsking) return;
        try { if (unhook) unhook(); } catch (e) {}
        window.__ssRestoreAskDone = null;
        ov.classList.add('ss-ra-out');
        setTimeout(function () { try { ov.remove(); } catch (e) {} }, 220);
        window.__ssRestoreAsking = false; resolve(v);
      };
      window.__ssRestoreAskDone = done;           // the user started working on the new deck -> «Yangi taqdimot»
      // v116: the AI started building (or the deck changed) — the question goes away at once. Before, it waited for
      // the autosave, which waits for the AI to finish: the card stayed over the slides while they were made.
      var watch = setInterval(function () {
        if (!window.__ssRestoreAsking) { clearInterval(watch); return; }
        var busy = false, changed = false;
        try { busy = !!aiBusy(); } catch (e) {}
        try { changed = !isPristineDeck(); } catch (e) {}
        if (busy || changed) { clearInterval(watch); done(false); }
      }, 300);
      // v117: ANY action on the slide (a click on an object, a new text, a move, typing, a new slide) is «working on
      // the new deck» — the card goes away. Before only a non-empty deck closed it, but «Yangi Matn» still counts as
      // an empty sample and a click changes nothing.
      var t0 = Date.now();      // (a new slide is a tap on «Slayd qo'shish» — the page's own loading changes the count)
      var cv = null;
      try { cv = canvas; } catch (e) {}
      // Only what the USER does counts: the page's own loading also adds objects to the canvas (that closed the card
      // by itself after a reload). A real tap anywhere on the page except the card, the AI panel and the account /
      // language buttons; typing in a text; moving / resizing an object.
      var act = function () { if (Date.now() - t0 > 600) done(false); };
      var tap = function (e) {
        if (!e || e.isTrusted === false) return;
        var t = e.target;
        if (t && t.closest && t.closest('.ss-restore-ask, #aiSidebar, .header-actions, .swal2-container, .ss-ra-card')) return;
        act();
      };
      var evs = ['object:modified', 'text:changed', 'text:editing:entered'];
      if (cv && cv.on) evs.forEach(function (ev) { cv.on(ev, act); });
      document.addEventListener('pointerdown', tap, true);
      unhook = function () {
        if (cv && cv.off) evs.forEach(function (ev) { cv.off(ev, act); });
        document.removeEventListener('pointerdown', tap, true);
      };
      ov.querySelector('.ss-ra-open').addEventListener('click', function () { done(true); });
      ov.querySelector('.ss-ra-new').addEventListener('click', function () { done(false); });
      // v119: on a phone the AI panel (opened from the bot) covers the whole editor — the card inside the slide area
      // was hidden under it. There it sits on top of everything (the AI panel too).
      var phone = false;
      try { phone = window.matchMedia('(max-width: 768px)').matches; } catch (e) {}
      if (phone) { ov.classList.add('ss-ra-fixed'); document.body.appendChild(ov); }
      else (document.getElementById('canvasWrapper') || document.body).appendChild(ov);
      // v123: never take the focus from a text field (the phone keyboard closed 1 s after it opened when the card
      // came up while the user tapped the AI input), and never on a touch screen (focus there opens nothing useful)
      try {
        var ae = document.activeElement, typing = ae && (/^(INPUT|TEXTAREA)$/.test(ae.tagName) || ae.isContentEditable);
        var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        if (!typing && !touch && !phone) ov.querySelector('.ss-ra-open').focus({ preventScroll: true });
      } catch (e) {}
    });
  }
  window.ssAskRestore = askRestore;
  function pTimeoutP(p, ms) { return Promise.race([p, new Promise(function (r) { setTimeout(function () { r(null); }, ms); })]); }

  // v83: first sign-in inside the Telegram Mini App (or Google) happens AFTER the start-up restore. If nothing was
  // made yet, the account's newest deck (cloud copy) is opened now — the user does not have to open any file.
  window.addEventListener('ss-logged-in', function () {
    setTimeout(async function () {
      try {
        if (!(window.ssIsPristineDeck && window.ssIsPristineDeck())) return;
        // v118: only a saved deck is opened here. Before, initProjectFromUrl() was called: with nothing to open (the
        // Mini App opened for a NEW deck) it built the empty deck again from zero — the slides were cleared and drawn
        // again, so the Mini App looked like it loaded a second time right after opening.
        if (typeof window.ssLoadSavedProject !== 'function' || typeof window.ssOpenSavedDeck !== 'function') return;
        var sv = await window.ssLoadSavedProject();
        if (sv && window.ssIsPristineDeck && window.ssIsPristineDeck()) await window.ssOpenSavedDeck(sv);
      } catch (e) { console.warn('[draft] kirgandan keyin', e); }
    }, 300);
  });

  // =====================================================================
  // 3) CHAP PANEL: miniatyuralar harakatsiz (GIF birinchi kadr), sakrash yo'q
  // =====================================================================
  function freezeImg(img) {
    if (!img || img.__ssFrozen) return;
    img.__ssFrozen = true;
    var run = function () {
      try {
        var w = img.naturalWidth, h = img.naturalHeight; if (!w || !h) return;
        var k = Math.min(1, 480 / Math.max(w, h)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        img.src = c.toDataURL('image/png');
      } catch (e) {  }
    };
    if (img.complete && img.naturalWidth) run(); else img.addEventListener('load', run, { once: true });
  }
  function freezeAllThumbs(root) {
    (root || document).querySelectorAll('#sidebar .slide-thumb-bg-gif img, #sidebar .thumb-gif-item img').forEach(freezeImg);
  }
  function startThumbFreezer() {
    var sb = $('sidebar'); if (!sb) return setTimeout(startThumbFreezer, 500);
    var t = null;
    new MutationObserver(function () { clearTimeout(t); t = setTimeout(function () { freezeAllThumbs(sb); }, 60); }).observe(sb, { childList: true, subtree: true });
    freezeAllThumbs(sb);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startThumbFreezer); else startThumbFreezer();

})();
