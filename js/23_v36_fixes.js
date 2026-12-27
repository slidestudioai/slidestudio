/* v36 — matn qutisi, tahrirlash va shrift o'lchamlari
 *  1. Matn qutisi ANIQ (qat'iy) o'lchamli: width + height (_boxH). Matn so'zma-so'z pastga tushadi,
 *     sig'maganda shrift (fontSize) kichrayadi (auto-fit), joy ko'paysa asl o'lchamgacha qaytadi (_baseFont),
 *     eng kichik shriftda ham sig'masa — quti chegarasida kesiladi (overflow: hidden), boshqa elementlarga chiqmaydi.
 *  2. Shrift yuklangach Fabric "harf kengligi keshi" eskirib qolardi → matn oxiridagi 1-2 harf belgilanmas,
 *     kursor oxirga bormasdi. Endi shrift yuklanganda va tahrirlashga kirganda kesh yangilanadi.
 *  3. Matn ichida harflarga alohida fontSize yozilib qolishi ("boshida bitta katta harf") — tozalanadi.
 *  4. AI yaratgan matn quti balandligi CardFit.fit dan keyin qat'iylanadi (qo'lda yozilganidek ishlaydi).
 */
(function () {
  'use strict';

  var MIN_RATIO = 0.35, MIN_PX = 9;
  // Matn belgilanganda ko'k "bo'yoq" matn rangini ko'k ko'rsatardi — neytral kulrang
  try { fabric.IText.prototype.selectionColor = 'rgba(0,0,0,0.14)'; fabric.Textbox.prototype.selectionColor = 'rgba(0,0,0,0.14)'; } catch (e) {}

  // ------------------------------------------------------------------
  // 0. dispose() qilingan vaqtinchalik kanvasda kechikib ishga tushadigan render:
  //    "Cannot read properties of null (reading 'clearRect')" xatolarining (yuzlab) manbai
  // ------------------------------------------------------------------
  try {
    [fabric.StaticCanvas.prototype, fabric.Canvas.prototype].forEach(function (P) {
      ['renderAll', 'renderAndReset', 'renderTop'].forEach(function (n) {
        if (!Object.prototype.hasOwnProperty.call(P, n) || P[n].__ssSafe) return;
        var orig = P[n];
        P[n] = function () { if (!this.contextContainer || !this.lowerCanvasEl) return this; return orig.apply(this, arguments); };
        P[n].__ssSafe = true;
      });
    });
    var _cc = fabric.StaticCanvas.prototype.clearContext;
    fabric.StaticCanvas.prototype.clearContext = function (ctx) { if (!ctx) return this; return _cc.apply(this, arguments); };
  } catch (e) { console.warn('v36 safe render:', e); }

  function isTB(o) { return !!o && o.type === 'textbox' && !o.isButton && !o.isEmbed; }
  function isAnyText(o) { return !!o && (o.type === 'textbox' || o.type === 'i-text' || o.type === 'text'); }

  // ------------------------------------------------------------------
  // 2. Shrift o'lchov keshi
  // ------------------------------------------------------------------
  function flushFontCache(fam) {
    try {
      if (!fabric.charWidthsCache) return;
      if (fam) delete fabric.charWidthsCache[String(fam).toLowerCase()];
      else fabric.charWidthsCache = {};
    } catch (e) {}
  }
  function remeasure(o) { try { o.initDimensions(); o.setCoords(); o.dirty = true; } catch (e) {} }
  function flushAll() {
    flushFontCache();
    try {
      if (typeof canvas === 'undefined' || !canvas) return;
      canvas.getObjects().forEach(function (o) { if (isAnyText(o)) remeasure(o); });
      canvas.requestRenderAll();
    } catch (e) {}
  }
  window.ssFlushTextMetrics = flushAll;
  var flushTimer = null;
  function flushSoon() { clearTimeout(flushTimer); flushTimer = setTimeout(flushAll, 30); }
  try {
    if (document.fonts) {
      if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', flushSoon);
      if (document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(flushSoon);
    }
    // document.fonts.load(...) va FontFace.load() tugagach ham (loadingdone har doim ham kelmaydi)
    if (document.fonts && typeof document.fonts.load === 'function' && !document.fonts.__ssWrapped) {
      var _dfl = document.fonts.load.bind(document.fonts);
      document.fonts.load = function () { var pr = _dfl.apply(null, arguments); try { pr.then(flushSoon, function () {}); } catch (e) {} return pr; };
      document.fonts.__ssWrapped = true;
    }
    // v101: kanvas web-shriftni o'zi yuklamaydi. Telefonda Arial/Times New Roman yo'q — o'lchovi bir xil
    // o'rinbosarlarni (js/fonts/metric.css) darhol yuklaymiz, keyin matn qatorlari qayta hisoblanadi.
    if (document.fonts && typeof document.fonts.load === 'function') {
      // only the two common fonts, upright (400 and 700 are one file); others load when a slide uses them
      ['Arial', 'Times New Roman'].forEach(function (f) {
        try { document.fonts.load('400 16px "' + f + '"', 'AaЯя\u02bb').catch(function () {}); } catch (e) {}
      });
      // a text that uses Georgia / Courier New / italic loads its stand-in the first time it is measured
      var asked = {}, ALIAS = { 'arial': 1, 'helvetica': 1, 'times new roman': 1, 'times': 1, 'courier new': 1, 'georgia': 1 };
      var askFont = function (o) {
        try {
          var fam = String(o.fontFamily || '').replace(/["']/g, '').split(',')[0].trim();
          var key = fam.toLowerCase() + '|' + (o.fontStyle === 'italic' ? 'i' : '');
          if (ALIAS[fam.toLowerCase()] && !asked[key]) {
            asked[key] = 1;
            document.fonts.load((o.fontStyle === 'italic' ? 'italic ' : '') + '400 16px "' + fam + '"', 'AaЯя\u02bb').catch(function () {});
          }
        } catch (e) {}
      };
      [fabric.Text.prototype, fabric.IText.prototype, fabric.Textbox.prototype].forEach(function (P) {
        if (!Object.prototype.hasOwnProperty.call(P, 'initDimensions') || P.initDimensions.__ssFont) return;
        var orig = P.initDimensions;
        P.initDimensions = function () { askFont(this); return orig.apply(this, arguments); };
        P.initDimensions.__ssFont = true;
      });
    }
    if (window.FontFace && FontFace.prototype && !FontFace.prototype.__ssWrapped) {
      var _ffl = FontFace.prototype.load;
      FontFace.prototype.load = function () { var pr = _ffl.apply(this, arguments); try { pr.then(flushSoon, function () {}); } catch (e) {} return pr; };
      FontFace.prototype.__ssWrapped = true;
    }
  } catch (e) {}

  // ------------------------------------------------------------------
  // 3. Harflarga alohida fontSize yozilib qolishini tozalash
  // ------------------------------------------------------------------
  function stripSizeStyles(o) {
    var changed = false;
    try {
      var st = o && o.styles;
      if (!st) return false;
      Object.keys(st).forEach(function (ln) {
        var row = st[ln];
        Object.keys(row).forEach(function (ch) {
          if (row[ch] && row[ch].fontSize !== undefined) { delete row[ch].fontSize; changed = true; }
          if (row[ch] && !Object.keys(row[ch]).length) delete row[ch];
        });
        if (!Object.keys(row).length) delete st[ln];
      });
    } catch (e) {}
    return changed;
  }

  // ------------------------------------------------------------------
  // 1. Aniq o'lchamli quti + auto-fit + overflow:hidden
  // ------------------------------------------------------------------
  function naturalH(o) { o.initDimensions(); return o.calcTextHeight(); }

  function fit(o) {
    if (!isTB(o) || !o._boxH || o.__ssFitting) return;
    o.__ssFitting = true;
    try {
      stripSizeStyles(o);
      var base = o._baseFont || o.fontSize || 24;
      o._baseFont = base;
      var minF = Math.min(base, Math.max(MIN_PX, Math.round(base * MIN_RATIO)));
      var box = o._boxH;
      o.fontSize = base;
      if (naturalH(o) > box + 0.5) {
        var lo = minF, hi = base, best = minF;
        while (lo <= hi) {
          var mid = (lo + hi) >> 1;
          o.fontSize = mid;
          if (naturalH(o) <= box + 0.5) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
        }
        o.fontSize = best;
        o.initDimensions();
      }
      o.height = box;          // quti balandligi o'zgarmaydi
      o.dirty = true;
      try { o.setCoords(); } catch (e) {}
    } finally { o.__ssFitting = false; }
  }
  // grow=true: foydalanuvchi o'zi o'lcham/uslub tanladi → quti kerak bo'lsa KENGAYADI (tanlov orqaga kichraymaydi)
  window.SSTextFit = function (o, grow) {
    if (!isTB(o)) return;
    if (grow) {
      o.__ssFitting = true;
      var h = 24;
      try { o.initDimensions(); h = o.calcTextHeight(); } finally { o.__ssFitting = false; }
      o._boxH = Math.max(o._boxH || 0, h, 24);
    }
    fit(o);
  };

  (function patchTextbox() {
    try {
      var P = fabric.Textbox.prototype;
      if (P.__ssV36) return;
      P.__ssV36 = true;

      var _init = P.initDimensions;           // (17_ux_fix.js dagi _boxH yamog'i ham shu yerda)
      P.initDimensions = function () {
        _init.apply(this, arguments);
        if (this._boxH && !this.__ssFitting && !window.__ssNoFit) fit(this);
      };

      var _to = P.toObject;
      P.toObject = function () {
        var out = _to.apply(this, arguments);
        if (this._baseFont) out._baseFont = this._baseFont;
        return out;
      };

      var _rn = P._render;
      P._render = function (ctx) {
        if (this._boxH && !this.isEditing && this.height > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(-this.width / 2 - 60, -this.height / 2 - 60, this.width + 120, this.height + 60);   // faqat pastdan kesadi
          ctx.clip();
          try { _rn.apply(this, arguments); } finally { ctx.restore(); }
        } else {
          _rn.apply(this, arguments);
        }
      };
    } catch (e) { console.warn('v36 patchTextbox:', e); }
  })();

  // ------------------------------------------------------------------
  // 4. AI slaydi: CardFit.fit dan keyin matn qutilarini qat'iylash
  // ------------------------------------------------------------------
  function freezeBoxes(cv) {
    try {
      (cv.getObjects ? cv.getObjects() : []).forEach(function (o) {
        if (!isTB(o) || o._boxH) return;
        o.initDimensions();
        var h = o.calcTextHeight();
        o._baseFont = o.fontSize;
        o._boxH = Math.max(h, (o._aiBoxH && o._aiBoxH > h) ? o._aiBoxH : 0, 24);
        delete o._aiBoxH;
        o.initDimensions();
      });
    } catch (e) { console.warn('v36 freezeBoxes:', e); }
  }
  // ------------------------------------------------------------------
  // 5. AI slaydida ustma-ust tushgan elementlarni avtomatik ajratish (kod darajasida kafolat)
  // ------------------------------------------------------------------
  var SW = 960, SH = 540, GAP = 14, EDGE = 24;
  function fillAlpha(f) {
    if (f == null || f === '' || f === 'transparent') return 0;
    if (typeof f !== 'string') return 1;
    var m = /rgba?\(([^)]+)\)/i.exec(f);
    if (m) { var p = m[1].split(','); return p.length > 3 ? (parseFloat(p[3]) || 0) : 1; }
    var h = /^#([0-9a-f]{8})$/i.exec(f);
    if (h) return parseInt(h[1].slice(6), 16) / 255;
    return 1;
  }
  // AI ba'zan butun slayd kattaligidagi, lekin siljigan (chap-yuqori ochiq, pastga/o'ngga chiqib ketgan) yoki
  // shaffof to'rtburchak qo'yadi. Shaffof bo'lsa o'chiriladi; chiqib ketgan bo'lsa slayd ichiga to'g'rilanadi.
  function fixBigRects(cv) {
    try {
      (cv.getObjects ? cv.getObjects().slice() : []).forEach(function (o) {
        if (!o || o.type !== 'rect' || o.isButton || o.isEmbed || o.visible === false) return;
        var sx = o.scaleX || 1, sy = o.scaleY || 1, w = (o.width || 0) * sx, h = (o.height || 0) * sy, l = o.left || 0, t = o.top || 0;
        if (w < SW * 0.9 || h < SH * 0.9) return;
        var a = fillAlpha(o.fill) * (o.opacity == null ? 1 : o.opacity);
        if (a < 0.08 && !(o.stroke && o.strokeWidth > 0)) { cv.remove(o); return; }
        var over = l < -2 || t < -2 || l + w > SW + 2 || t + h > SH + 2;
        if (!over) return;
        if (w >= SW * 0.97 && h >= SH * 0.97) o.set({ left: 0, top: 0, width: SW / sx, height: SH / sy });
        else o.set({ left: 40, top: 40, width: (SW - 80) / sx, height: (SH - 80) / sy });
        o.setCoords();
      });
    } catch (e) { console.warn('v36 fixBigRects:', e); }
  }
  window.SSFixBigRects = fixBigRects;
  function box(o) {
    var w = (o.width || 0) * (o.scaleX || 1), h = (o.height || 0) * (o.scaleY || 1);
    return { l: o.left || 0, t: o.top || 0, w: w, h: h, r: (o.left || 0) + w, b: (o.top || 0) + h };
  }
  function isItem(o) {
    if (!o || o.visible === false) return false;
    if (o.type === 'textbox' || o.type === 'i-text' || o.type === 'text') return !!String(o.text || '').trim();
    return o.type === 'image' || o.type === 'gifImage' || o.isGif || o.isVideo || o.isEmbed || o.isButton || o.type === 'videoImage' || o.type === 'embedVideo' || o.type === 'slideButton';
  }
  function isShape(o) { return o && /^(rect|circle|ellipse|triangle|polygon|path|line)$/.test(o.type) && !isItem(o); }
  function inter(a, b) {
    var ox = Math.min(a.r, b.r) - Math.max(a.l, b.l), oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    return (ox > 3 && oy > 3) ? { ox: ox, oy: oy } : null;
  }
  function resolveOverlaps(cv) {
    try {
      var objs = (cv.getObjects ? cv.getObjects() : []);
      var items = objs.filter(isItem);
      if (items.length < 2) return;
      var cards = objs.filter(function (o) { if (!isShape(o)) return false; var bb = box(o); return bb.w * bb.h >= 0.06 * SW * SH || (bb.w >= 160 && bb.h >= 90); });
      function cardOf(o) {      // elementni to'liq o'z ichiga olgan eng kichik karta
        var bo = box(o), best = null, ba = 1e12;
        cards.forEach(function (c) { var bc = box(c); if (bo.l >= bc.l - 2 && bo.t >= bc.t - 2 && bo.r <= bc.r + 2 && bo.b <= bc.b + 2) { var a = bc.w * bc.h; if (a < ba) { ba = a; best = bc; } } });
        return best;
      }
      for (var pass = 0; pass < 4; pass++) {
        var moved = false;
        items.sort(function (a, b) { return (a.top || 0) - (b.top || 0) || (a.left || 0) - (b.left || 0); });
        for (var i = 0; i < items.length; i++) {
          for (var j = i + 1; j < items.length; j++) {
            var A = items[i], B = items[j], a = box(A), b = box(B);
            var x = inter(a, b);
            if (!x) continue;
            // B ni A ning tagiga suramiz (karta ichida bo'lsa — karta pastki chegarasigacha)
            var c = cardOf(B), limit = c ? c.b - 24 : SH - EDGE;
            var newTop = a.b + GAP;
            if (newTop + b.h <= limit) { B.top = newTop; B.setCoords && B.setCoords(); moved = true; continue; }
            // sig'masa: yonma-yon (o'ngga) surib ko'ramiz
            var newLeft = a.r + GAP, rlimit = c ? c.r - 24 : SW - EDGE;
            if (x.oy > 3 && newLeft + b.w <= rlimit) { B.left = newLeft; B.setCoords && B.setCoords(); moved = true; continue; }
            // baribir sig'masa: matn bo'lsa balandligini/shriftini kamaytirib pastga joylaymiz
            if (isTB(B) && B._boxH && limit - newTop >= 28) {
              B.top = newTop; B._boxH = Math.max(24, limit - newTop); B.initDimensions(); B.setCoords && B.setCoords(); moved = true;
            }
          }
        }
        if (!moved) break;
      }
    } catch (e) { console.warn('v36 resolveOverlaps:', e); }
  }
  window.SSResolveOverlaps = resolveOverlaps;

  // ------------------------------------------------------------------
  // v101: matn oqimi — yakuniy kafolat. Oldingi tuzatuvchilar elementlarni BITTADAN surardi: sarlavha o'z matnining
  // tagiga tushib qolar, matnlar ustma-ust chiqar va shrift 14px gacha kichrayardi. Endi har bir matn AI bergan
  // tartibda (asl top bo'yicha) o'zidan yuqoridagi matn/rasm tagidan boshlanadi; karta (yoki slayd) ga sig'masa,
  // shu karta ichidagi barcha matn BIR XIL nisbatda kichrayadi. Ustma-ust tushish bo'lmaydi.
  // ------------------------------------------------------------------
  function flowText(cv) {
    try {
      var objs = cv.getObjects ? cv.getObjects() : [];
      var texts = objs.filter(function (o) { return isTB(o) && o.__aiTop != null && String(o.text || '').trim() && !o.angle; });
      if (!texts.length) return;
      var cards = objs.filter(function (o) { if (!isShape(o) || o.ssRole === 'link') return false; /* v135: the road that joins the stops is not a card */ var bb = box(o); return (bb.w * bb.h >= 0.06 * SW * SH || (bb.w >= 160 && bb.h >= 90)) && !(bb.w >= SW * 0.95 && bb.h >= SH * 0.95); });
      var fixed = objs.filter(function (o) {
        if (texts.indexOf(o) >= 0 || !isItem(o) || isAnyText(o)) return false;
        var bb = box(o); return bb.w * bb.h < 0.5 * SW * SH;
      });
      function hov(a, b) { var ox = Math.min(a.r, b.r) - Math.max(a.l, b.l); return ox > 0.3 * Math.min(a.w, b.w) && ox > 8; }
      var info = texts.map(function (o) {
        var w = (o.width || 0) * (o.scaleX || 1), l = o.left || 0, t0 = o.__aiTop;
        var cx = l + w / 2, cy = t0 + 10, card = null, ba = 1e12;
        var cardObj = null;
        cards.forEach(function (c) { var bc = box(c); if (cx >= bc.l && cx <= bc.r && cy >= bc.t && cy <= bc.b) { var ar = bc.w * bc.h; if (ar < ba) { ba = ar; card = bc; cardObj = c; } } });
        var font = o.__aiFont || o._baseFont || o.fontSize || 24;
        var limit = card ? card.b - 14 : SH - 16;   // card: its box; cardObj: the group key
        var me = { l: l, r: l + w, w: w };
        var above = [];
        fixed.forEach(function (f) {      // rasm/tugma: tepasida bo'lsa — undan pastda, tagida bo'lsa — undan yuqorida tugaydi
          var fb = box(f); if (!hov(me, fb)) return;
          if (fb.b <= t0 + 6) above.push(fb.b);
          else if (fb.t >= t0 + 6) limit = Math.min(limit, fb.t - 10);
        });
        return { o: o, l: l, r: l + w, w: w, t0: t0, font: font, card: cardObj, limit: limit, fixedAbove: above.length ? Math.max.apply(null, above) : -1 };
      });
      info.sort(function (a, b) { return a.t0 - b.t0 || a.l - b.l; });
      // ✓ / raqam / ikonka: matn boshidagi kichik belgi o'sha matn bilan birga suriladi (avval joyida qolib matn ustiga chiqardi)
      var marks = [];
      objs.forEach(function (m) {
        if (m.__aiTop0 == null || isAnyText(m) || texts.indexOf(m) >= 0) return;
        var mb = box(m); if (mb.w > 72 || mb.h > 72) return;
        var my = m.__aiTop0 + mb.h / 2, mx = mb.l + mb.w / 2, best = null, bd = 1e9;
        info.forEach(function (it) {
          var line = it.font * 1.4;
          if (my < it.t0 - 14 || my > it.t0 + line + 14) return;
          if (mx > it.l + 16 || mx < it.l - 140) return;
          var d = Math.abs(my - (it.t0 + line / 2)); if (d < bd) { bd = d; best = it; }
        });
        if (best) marks.push({ m: m, it: best, dy: m.__aiTop0 - best.t0 });
      });
      // v101: a text that starts UNDER its own ✓ (the AI gave one bullet another left) moves right of it, with the
      // same gap as the other bullets of the slide (the last line of «Xulosa» was written over its check mark)
      (function () {
        var gaps = [];
        marks.forEach(function (k) { var mb = box(k.m); if (k.it.l >= mb.l + mb.w) gaps.push(k.it.l - (mb.l + mb.w)); });
        gaps.sort(function (a, b) { return a - b; });
        var gap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 12;
        gap = Math.max(6, Math.min(30, gap));
        marks.forEach(function (k) {
          var mb = box(k.m), mr = mb.l + mb.w, it = k.it, o = it.o;
          if (it.l >= mr - 1 || it.l < mb.l - 140) return;
          var nl = mr + gap, cut = nl - it.l;
          if (it.w - cut < 80) return;
          o.left = (o.left || 0) + cut; o.width = Math.max(80, (o.width || it.w) - cut);
          it.l += cut; it.w -= cut; it.r = it.l + it.w;
          o.setCoords && o.setCoords();
        });
      })();
      function heightAt(it, fs) {
        var o = it.o, keep = o._boxH;
        o.__ssFitting = true;
        try { o._boxH = 0; o.fontSize = fs; o.initDimensions(); return o.calcTextHeight(); }
        finally { o._boxH = keep; o.__ssFitting = false; }
      }
      function layout(scaleOf) {
        var ok = true;
        info.forEach(function (it, i) {
          it.fs = Math.max(MIN_PX, Math.round(it.font * scaleOf(it)));
          it.h = heightAt(it, it.fs);
          var top = Math.max(it.t0, it.fixedAbove >= 0 ? it.fixedAbove + 10 : -1e9);
          for (var j = 0; j < i; j++) {
            var p = info[j];
            if (hov(it, p) && p.t0 <= it.t0) top = Math.max(top, p.top + p.h + (p.fs >= it.fs * 1.15 || p.o.fontWeight === 'bold' ? 8 : 10));
          }
          it.top = top;
          if (top + it.h > it.limit + 0.5) ok = false;
        });
        return ok;
      }
      // har bir karta (va kartasiz matnlar) uchun o'z kichrayish nisbati: avval hammasi 1, sig'maganlar kamayadi
      var groups = [], scale = new Map();
      info.forEach(function (it) { var k = it.card ? it.card : 'slide'; if (groups.indexOf(k) < 0) groups.push(k); scale.set(k, 1); });
      var sOf = function (it) { return scale.get(it.card ? it.card : 'slide'); };
      for (var round = 0; round < 12 && !layout(sOf); round++) {
        groups.forEach(function (g) {
          var over = info.some(function (it) { return (it.card ? it.card : 'slide') === g && it.top + it.h > it.limit + 0.5; });
          if (over) scale.set(g, Math.max(0.45, scale.get(g) * 0.92));
        });
      }
      info.forEach(function (it) {
        var o = it.o;
        o.__ssFitting = true;
        try {
          o.fontSize = it.fs; o._baseFont = it.fs; o.top = it.top;
          o._boxH = Math.max(24, Math.min(it.h, Math.max(24, it.limit - it.top)));
          o.initDimensions(); o.height = Math.max(o.height, o._boxH);
        } finally { o.__ssFitting = false; }
        o.initDimensions(); o.setCoords && o.setCoords();
        delete o.__aiTop; delete o.__aiFont;
      });
      marks.forEach(function (k) {
        var sc = k.it.fs / (k.it.font || k.it.fs);
        k.m.top = k.it.top + k.dy * sc; k.m.setCoords && k.m.setCoords();
      });
      objs.forEach(function (o) { delete o.__aiTop0; });
    } catch (e) { console.warn('v101 flowText:', e); }
  }
  window.SSFlowText = flowText;

  (function wrapCardFit() {
    var tries = 0;
    var t = setInterval(function () {
      tries++;
      if (window.CardFit && typeof window.CardFit.fit === 'function') {
        clearInterval(t);
        if (window.CardFit.__ssV36) return;
        var orig = window.CardFit.fit;
        window.CardFit.fit = function (cv) { fixBigRects(cv); var r = orig.apply(this, arguments); freezeBoxes(cv); resolveOverlaps(cv); return r; };
        window.CardFit.__ssV36 = true;
      } else if (tries > 100) clearInterval(t);
    }, 100);
  })();

  // ------------------------------------------------------------------
  // Tahrirlash seansi
  // ------------------------------------------------------------------
  function init() {
    canvas.on('text:editing:entered', function (e) {
      var o = e && e.target; if (!isAnyText(o)) return;
      flushFontCache(o.fontFamily);
      if (isTB(o) && !o._boxH) {            // eski (qat'iylanmagan) quti: hozirgi o'lchami quti sifatida qotiriladi
        o.initDimensions();
        o._baseFont = o._baseFont || o.fontSize;
        o._boxH = Math.max(o.height, 24);
      }
      stripSizeStyles(o);
      remeasure(o);
      canvas.requestRenderAll();
    });
    canvas.on('text:changed', function (e) {
      var o = e && e.target; if (!isAnyText(o)) return;
      if (stripSizeStyles(o)) { remeasure(o); canvas.requestRenderAll(); }
    });
    canvas.on('text:editing:exited', function (e) {
      var o = e && e.target; if (!isTB(o)) return;
      stripSizeStyles(o); fit(o); canvas.requestRenderAll();
    });
    // slayd almashganda / yuklanganda mavjud matnlarni qayta o'lchash (shrift keshi eskirgan bo'lishi mumkin)
    setTimeout(flushAll, 400);
    try {
      if (typeof loadSlideCanvasAsync === 'function' && !loadSlideCanvasAsync.__ssWrapped) {
        var _ls = loadSlideCanvasAsync;
        var wl = function () { var pr = _ls.apply(this, arguments); try { Promise.resolve(pr).then(function () { flushSoon(); setTimeout(flushSoon, 500); }); } catch (e) {} return pr; };
        wl.__ssWrapped = true;
        window.loadSlideCanvasAsync = wl;
      }
    } catch (e) {}
  }

  var tries = 0;
  var ti = setInterval(function () {
    tries++;
    var ok = false;
    try { ok = typeof canvas !== 'undefined' && canvas && typeof canvas.on === 'function' && typeof fabric !== 'undefined'; } catch (e) {}
    if (ok) { clearInterval(ti); try { init(); } catch (e) { console.warn('v36 init:', e); } }
    else if (tries > 100) clearInterval(ti);
  }, 100);
})();

/* v36 — har qanday tahrirlash tugmasi (o'chirish, tepaga/pastga, kattalashtirish/kichraytirish, rang, shrift, animatsiya ...)
 * bosilgan SONIYADA slayd holati saqlanadi va chap paneldagi varaq (miniatyura) yangilanadi —
 * boshqa elementga tegib "turtish" shart emas. */
(function () {
  'use strict';
  var SEL = '#ribbonToolbar, .context-menu, #shapesMenu, #colorModal, #animPanel, .anim-panel, [id*="mediaFx"], [class*="media-fx"], [class*="mfx"]';
  var busy = false;
  function aiBusy() {
    try { return !!(window.isAiStreaming || window.isAiApplyingCommands || (typeof isAiStreaming !== 'undefined' && isAiStreaming) || (typeof isAiApplyingCommands !== 'undefined' && isAiApplyingCommands)); } catch (e) { return false; }
  }
  function commit() {
    if (busy || aiBusy()) return;
    busy = true;
    try {
      if (typeof saveCurrentSlideState === 'function') saveCurrentSlideState({ force: true });
      // (recordGlobalState bu yerda CHAQIRILMAYDI — aks holda Ctrl+Z tarixida bir xil nusxalar ko'payib, Undo "ishlamayotgandek" bo'ladi)
      if (typeof refreshSlideThumb === 'function' && typeof activeIndex === 'number') refreshSlideThumb(activeIndex);
      else if (typeof renderSidebar === 'function') renderSidebar();
    } catch (e) { console.warn('v36 commit:', e); }
    busy = false;
  }
  window.ssCommitNow = commit;
  function schedule() { setTimeout(commit, 0); setTimeout(commit, 220); }
  function inPanel(t) { try { return !!(t && t.closest && t.closest(SEL)); } catch (e) { return false; } }
  ['click', 'change', 'input'].forEach(function (ev) {
    document.addEventListener(ev, function (e) { if (inPanel(e.target)) schedule(); }, true);
  });
  window.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'Delete' || k === 'Backspace' || (e.ctrlKey || e.metaKey) && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      schedule();
    }
  }, true);
  var tries = 0;
  var ti = setInterval(function () {
    tries++;
    var ok = false;
    try { ok = typeof canvas !== 'undefined' && canvas && typeof canvas.on === 'function'; } catch (e) {}
    if (ok) {
      clearInterval(ti);
      canvas.on('object:removed', function () { if (!aiBusy() && !window.isUndoRedoAction) schedule(); });
      canvas.on('object:modified', function () { if (!aiBusy()) setTimeout(commit, 0); });
    } else if (tries > 100) clearInterval(ti);
  }, 100);
})();
