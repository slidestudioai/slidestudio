/* v103 — telefon: touch holatini tozalash, aniq imo-ishora holati (gestureState), pinch faqat varoqni kattalashtiradi.
 *
 * Topilgan sabablar (telefonda qayta hosil qilindi):
 *  1) fabric.js `touchcancel` ni tinglamaydi. Telefon touch'ni bekor qilsa (tizim imo-ishorasi, modal oyna, uzoq bosish,
 *     Telegram WebView), fabric «barmoq hali bosilgan» holatida qoladi: `mainTouchId` eski id, `_currentTransform` turibdi,
 *     document'da touchmove (har birini preventDefault qiladi) va touchend tinglovchilari qoladi, `mouse:up` chaqirilmaydi.
 *     Natija: markaz chizig'i (guide) ko'rinib qoladi va element «ushlab turiladi»; keyingi barmoq «asosiy emas» deb
 *     e'tiborsiz qoldiriladi — element surilmaydi; boshqa joydagi barmoq harakati ham elementni siljitishi mumkin edi.
 *  2) Ikki barmoq: birinchi barmoq fabric'ka tushib, ostidagi elementni TANLAB olardi; ikkinchi barmoq kelganda eski
 *     «tanlangan elementni ikki barmoq bilan kattalashtirish» ishga tushib, elementni o'zgartirardi (Undo'dan keyin ham —
 *     tanlov ko'rinmasa ham). Endi ikki barmoq = faqat varoqni kattalashtirish/surish.
 *
 * Holatlar: 'none' | 'drag' (bitta barmoq fabric'da) | 'pan' (12_mobile.js: bo'sh joyni surish) | 'pinch' (ikki barmoq).
 */
(function () {
  'use strict';
  var S = { state: 'none', preSel: null, preSelSet: false, saved: null };
  window.ssGesture = S;

  function cv() { try { return window.canvas || null; } catch (e) { return null; } }
  function wrap() { return document.getElementById('canvasWrapper'); }
  function inWrap(t) { var w = wrap(); return !!(w && t && w.contains(t)); }
  function coarse() { try { return matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } }

  function hideGuides() {
    try { if (window.ssSnap && ssSnap.reset) ssSnap.reset(); } catch (e) {}
    ['guideV', 'guideH'].forEach(function (id) { var g = document.getElementById(id); if (g && g.style.display !== 'none') g.style.display = 'none'; });
  }

  // fabric'ning o'z touch tinglovchilarini tozalash (touchend kelmagan holat). restore=true — boshlangan surishni bekor qiladi.
  function resetFabricTouch(restore) {
    var c = cv(); if (!c) return;
    var t = c._currentTransform;
    if (restore && t && t.target && t.original) {
      var o = t.target, og = t.original;
      try {
        o.set({ left: og.left, top: og.top, scaleX: og.scaleX, scaleY: og.scaleY, angle: og.angle, skewX: og.skewX || 0, skewY: og.skewY || 0, flipX: og.flipX, flipY: og.flipY });
        if (og.width && o.type === 'textbox') { o.set({ width: og.width }); o.initDimensions && o.initDimensions(); }
        o.setCoords();
      } catch (e) {}
    }
    c._currentTransform = null;
    c._groupSelector = null;
    c._isCurrentlyDrawing = false;
    c.mainTouchId = null;
    try {
      var U = fabric.util, opt = { passive: false };
      U.removeListener(fabric.document, 'touchend', c._onTouchEnd, opt);
      U.removeListener(fabric.document, 'touchmove', c._onMouseMove, opt);
      U.removeListener(fabric.document, 'mouseup', c._onMouseUp);
      U.removeListener(fabric.document, 'mousemove', c._onMouseMove, opt);
      // fabric touch boshlanganda kanvasdagi mousedown'ni olib qo'yadi va touchend'da 400 ms dan keyin qaytaradi —
      // touchend kelmagani uchun biz qaytaramiz (aks holda sichqoncha/stilus bilan ham bosib bo'lmasdi)
      var pre = c._getEventPrefix ? c._getEventPrefix() : 'mouse';
      if (c._willAddMouseDown) clearTimeout(c._willAddMouseDown);
      c._willAddMouseDown = setTimeout(function () {
        try { U.removeListener(c.upperCanvasEl, pre + 'down', c._onMouseDown); U.addListener(c.upperCanvasEl, pre + 'down', c._onMouseDown); } catch (e) {}
        c._willAddMouseDown = 0;
      }, 400);
    } catch (e) {}
    hideGuides();
  }
  window.ssResetFabricTouch = resetFabricTouch;

  // touchcancel: fabric uni bilmaydi — xuddi barmoq ko'tarilgandek yakunlaymiz (mouse:up, object:modified, saqlash)
  function finishCancelled(e) {
    var c = cv(); if (!c) return;
    if (c.mainTouchId === null && !c._currentTransform) { hideGuides(); return; }
    var ch = (e && e.changedTouches && e.changedTouches.length) ? e.changedTouches : [{ clientX: 0, clientY: 0, identifier: c.mainTouchId }];
    var fake = { type: 'touchend', touches: [], changedTouches: ch, target: c.upperCanvasEl, isPrimary: undefined,
      preventDefault: function () {}, stopPropagation: function () {} };
    try { c._onTouchEnd(fake); } catch (er) { resetFabricTouch(false); }
    if (c.mainTouchId !== null) resetFabricTouch(false);
    hideGuides();
  }

  function startPinch() {
    var c = cv();
    S.state = 'pinch';
    window.__ssPinching = true;
    if (!c) return;
    resetFabricTouch(true);                                // birinchi barmoq boshlagan surish/tanlash bekor
    if (!S.saved) S.saved = { selection: c.selection, skip: c.skipTargetFind };
    c.selection = false;
    c.skipTargetFind = true;                               // pinch paytida hech bir element tanlanmaydi/o'zgarmaydi
    // birinchi barmoq shu imo-ishorada tanlab olgan elementni qaytaramiz (oldin hech narsa tanlanmagan bo'lsa — hech narsa)
    try {
      var cur = c.getActiveObject();
      if (S.preSelSet && cur !== S.preSel) {
        if (S.preSel && c.getObjects().indexOf(S.preSel) >= 0) c.setActiveObject(S.preSel);
        else c.discardActiveObject();
        c.requestRenderAll();
      }
    } catch (e) {}
  }
  function endAll() {
    var c = cv();
    if (S.state === 'pinch' && c && S.saved) {
      c.selection = S.saved.selection;
      c.skipTargetFind = S.saved.skip;
      try { c.calcOffset(); c.requestRenderAll(); } catch (e) {}
      if (window.ssMobileDpr) window.ssMobileDpr();
    }
    S.saved = null;
    S.state = 'none';
    S.preSel = null; S.preSelSet = false;
    window.__ssPinching = false;
  }

  function onStart(e) {
    if (!inWrap(e.target)) return;
    var c = cv();
    if (e.touches.length === 1 && S.state === 'none') {
      // eski «yopilmagan» touch qolgan bo'lsa (masalan, touchcancel ko'rinmay qolgan) — yangi barmoqdan oldin tozalaymiz
      if (c && (c.mainTouchId !== null || c._currentTransform)) resetFabricTouch(false);
      S.preSel = c ? c.getActiveObject() : null; S.preSelSet = true;
      S.state = 'drag';
    } else if (e.touches.length >= 2 && S.state !== 'pinch') {
      startPinch();
    }
  }
  function onEnd(e) {
    if (e.type === 'touchcancel' && (!e.touches || e.touches.length === 0)) finishCancelled(e);
    if (!e.touches || e.touches.length === 0) {
      if (S.state === 'pinch') {
        // ikkinchi barmoq ko'tarilgandan keyin fabric qisman holatda qolmasin
        var c = cv();
        if (c && (c.mainTouchId !== null || c._currentTransform)) setTimeout(function () { var k = cv(); if (k && k.mainTouchId !== null) resetFabricTouch(false); }, 0);
      }
      endAll();
    }
  }
  document.addEventListener('touchstart', onStart, { capture: true, passive: true });
  document.addEventListener('touchend', onEnd, { capture: true, passive: true });
  document.addEventListener('touchcancel', onEnd, { capture: true, passive: true });
  // brauzer oynasi fonga o'tsa / sahifa yashirilsa — touch hech qachon tugamaydi
  document.addEventListener('visibilitychange', function () { if (document.hidden) { finishCancelled(null); endAll(); } });
  window.addEventListener('blur', function () { var c = cv(); if (c && c.mainTouchId !== null) { finishCancelled(null); endAll(); } });

  // ---- guide chiziqlari hech qachon qolib ketmasin ----
  function bindCanvas() {
    var c = cv();
    if (!c || !c.on) return setTimeout(bindCanvas, 300);
    if (c.__ssGestureBound) return;
    c.__ssGestureBound = true;
    c.on('selection:cleared', hideGuides);
    c.on('object:modified', hideGuides);
    c.on('mouse:up', function () { hideGuides(); });
    mobileDpr();
  }

  // ---- telefon: kanvas piksel zichligi (DPR) cheklovi ----
  // Kanvas 960x540 va CSS bilan kichraytiriladi (telefonda ~0.35 marta). DPR 3 da fabric 2880x1620 o'lchamli 2 ta kanvas
  // chizardi — ekranda ko'rinadigan piksellardan ~8 marta ko'p (sekinlik va xotira). Endi kerakli zichlik: ekrandagi masshtab
  // × qurilma DPR (biroz zaxira bilan), 1..2 oralig'ida; kattalashtirilganda (pinch tugagach) yana hisoblanadi.
  var realDpr = window.devicePixelRatio || 1;
  function mobileDpr() {
    var c = cv();
    if (!c || !coarse() || realDpr <= 1.01 || typeof fabric === 'undefined') return;
    var up = c.upperCanvasEl; if (!up) return;
    var css = up.getBoundingClientRect().width / (c.getWidth() || 960);
    if (!(css > 0)) return;
    var want = Math.min(2, realDpr, Math.max(1, Math.ceil(css * realDpr * 1.25 * 4) / 4));
    if (Math.abs((fabric.devicePixelRatio || realDpr) - want) < 0.01 && c.lowerCanvasEl.width === Math.round(c.getWidth() * want)) return;
    fabric.devicePixelRatio = want;
    try {
      c.setDimensions({ width: c.getWidth(), height: c.getHeight() });
      c.getObjects().forEach(function (o) { o.dirty = true; });
      c.requestRenderAll();
    } catch (e) {}
  }
  window.ssMobileDpr = mobileDpr;
  var dprT = 0;
  window.addEventListener('resize', function () { clearTimeout(dprT); dprT = setTimeout(mobileDpr, 400); });

  // ---- telefon: ortiqcha tugmalar ----
  // Telefonda pastki asboblar qatori va tanlangan element paneli bor; headerdagi «Asboblar paneli» (desktop ribbon'ni ochadi)
  // ularni takrorlaydi va telefonda tor joyni egallardi. touch-action: manipulation — tez ketma-ket bosishlar double-tap
  // zoom'ga aylanib «o'lik» bo'lib qolmasin (300 ms kutish ham yo'q).
  (function css() {
    var st = document.createElement('style');
    st.id = 'ssTouchGestureCss';
    st.textContent =
      'html,body,button,a,[role="button"],.header-actions,.mab-btn,#ssPhoneBar{touch-action:manipulation}' +
      '@media (max-width:820px) and (pointer:coarse){.header-actions>.btn-ribbon-toggle,.btn-ribbon-toggle{display:none!important}}';
    (document.head || document.documentElement).appendChild(st);
  })();

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindCanvas); else bindCanvas();
})();
