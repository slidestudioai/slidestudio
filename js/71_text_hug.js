/* v102 — matn ramkasi matnga mos ("hug").
 * Muammo: matn qutisi qat'iy balandlik (_boxH) va katta en bilan yaratiladi, matn esa kichik bo'lsa ramka
 * matndan ancha katta ko'rinadi. Yechim:
 *  - tanlanganda / tahrir tugaganda / shrift o'lchami o'zgarganda ramka matnning haqiqiy o'lchamiga qisqaradi
 *    (shrift kichraytirilmagan bo'lsa — demak matn to'liq sig'adi, hech narsa ko'rinishdan o'zgarmaydi);
 *  - tahrirlash paytida matn ko'paysa ramka avval o'sadi (asl joy yoki slayd pastigacha), shundan keyingina shrift kichrayadi;
 *  - eni qisqargan qutida yozish paytida qator bo'linsa — en asl kenglikka qaytadi.
 * Foydalanuvchi ramkani o'zi cho'zgan bo'lsa (_ssKeepH/_ssKeepW) — uning tanlovi saqlanadi. */
(function () {
  'use strict';
  var PAD_W = 12;                     // v106: bold letters (g, y) touched the frame with 6

  function isTB(o) { return !!o && o.type === 'textbox' && !o.isButton; }
  function aiBusy() {
    try { return !!(window.isAiStreaming || window.isAiApplyingCommands || (typeof isAiStreaming !== 'undefined' && isAiStreaming) || (typeof isAiApplyingCommands !== 'undefined' && isAiApplyingCommands)); } catch (e) { return false; }
  }
  function slideSize() {
    try {
      var z = canvas.getZoom ? (canvas.getZoom() || 1) : 1;
      return { w: canvas.getWidth() / z, h: canvas.getHeight() / z };
    } catch (e) { return { w: 960, h: 540 }; }
  }
  // berilgan shriftda matnning tabiiy balandligi (quti cheklovisiz)
  function naturalH(o, fs) {
    var keepB = o._boxH, keepF = o.fontSize;
    o.__ssFitting = true;
    try { o._boxH = 0; if (fs) o.fontSize = fs; o.initDimensions(); return o.calcTextHeight(); }
    finally { o._boxH = keepB; o.fontSize = keepF; o.__ssFitting = false; }
  }
  function hardLines(o) { return String(o.text || '').split('\n').length; }
  function shiftForWidth(o, oldW, newW) {
    // ko'rinishda matn joyida qolishi uchun left ni moslash (faqat burilmagan quti)
    var d = oldW - newW, a = o.textAlign || 'left', ox = o.originX || 'left', s = 0;
    if (a === 'center') s = d / 2; else if (a === 'right' || a === 'end') s = d;
    if (ox === 'center') s -= d / 2; else if (ox === 'right') s -= d;
    o.left = (o.left || 0) + s;
  }

  function hug(o) {
    if (!isTB(o) || !o._boxH || o.isEditing || o.__ssFitting || aiBusy()) return false;
    if (!String(o.text || '').trim()) return false;
    var changed = false;
    try {
      o.initDimensions();
      // 1) EN: barcha qatorlar qisqa bo'lsa — eng uzun qator kengligigacha
      var rot = Math.abs((o.angle || 0) % 360) > 0.5;
      // v106: only a NEW text box (added with «Matn») follows its text in width. A box from a layout / the AI (the
      // title) keeps its width, like in PowerPoint / Canva: before, editing it shrank the frame to the words and the
      // left / right handles came close to the text. A frame shrunk by older versions gets its width back.
      if (!o._ssHug) {
        if (!o._ssKeepW && !rot && o._ssWideW > o.width + 1) {
          var w1 = o.width; o.width = o._ssWideW; shiftForWidth(o, w1, o.width); o.initDimensions(); changed = true;
        }
        delete o._ssWideW;
      }
      if (o._ssHug && !o._ssKeepW && !rot && o.textAlign !== 'justify' && o._ssWideW > o.width + 1) {
        // avval asl kenglikka qaytaramiz (shrift kattalashgan / matn uzaygan bo'lsa qator bo'linmasin), keyin qisqartiramiz
        var w0 = o.width; o.width = o._ssWideW; shiftForWidth(o, w0, o.width); o.initDimensions(); changed = true;
      }
      if (o._ssHug && !o._ssKeepW && !rot && o.textAlign !== 'justify' && o._textLines && o._textLines.length) {
        var lines = o._textLines.length, maxW = 0;
        for (var i = 0; i < lines; i++) maxW = Math.max(maxW, o.getLineWidth(i) || 0);
        var newW = Math.max(30, Math.ceil(maxW + PAD_W));
        if (maxW > 0 && newW < o.width - 4) {
          var oldW = o.width, oldLeft = o.left;
          o._ssWideW = Math.max(o._ssWideW || 0, oldW);
          o.width = newW; o.initDimensions();
          if (o._textLines.length !== lines) { o.width = oldW; o.left = oldLeft; o.initDimensions(); }
          else { shiftForWidth(o, oldW, newW); changed = true; }
        }
      }
      // 2) BALANDLIK: shrift kichraytirilmagan bo'lsa (matn sig'adi) — quti = matn balandligi
      var base = o._baseFont || o.fontSize;
      if (!o._ssKeepH && o.fontSize >= base - 0.5) {
        var h = Math.ceil(naturalH(o) + 1);
        if (h < o._boxH - 2) {
          o._boxMax = Math.max(o._boxMax || 0, o._boxH);
          o._boxH = Math.max(10, h);
          changed = true;
        }
      }
      if (changed) { o.initDimensions(); o.setCoords(); o.dirty = true; }
    } catch (e) { console.warn('text hug:', e); }
    return changed;
  }
  window.ssTextHug = hug;

  // tahrir paytida (yoki eni o'zgarganda) quti o'sadi, shrift esa faqat joy tugaganda kichrayadi
  function allowH(o, keep) {
    var top = o.top || 0;
    if ((o.originY || 'top') === 'center') top -= (o.height || 0) / 2;
    var room = slideSize().h - top - 8;
    return Math.max(keep, Math.min(Math.max(o._boxMax || 0, room), room > 0 ? room : keep));
  }
  function regrow(o) {
    if (!isTB(o) || !o._boxH) return;
    var base = o._baseFont || o.fontSize;
    var h = Math.ceil(naturalH(o, base) + 1);
    if (h > o._boxH) {
      o._boxH = Math.max(o._boxH, Math.min(h, allowH(o, o._boxH)));
      o.fontSize = base;
    }
  }

  (function patch() {
    try {
      var P = fabric.Textbox.prototype;
      if (P.__ssHug) return;
      P.__ssHug = true;
      var prev = P.initDimensions;
      P.initDimensions = function () {
        if (this.isEditing && this._boxH && !this.__ssFitting && !window.__ssNoFit) {
          try { regrow(this); } catch (e) {}
        }
        return prev.apply(this, arguments);
      };
      var _to = P.toObject;
      P.toObject = function () {
        var out = _to.apply(this, arguments);
        if (this._boxMax) out._boxMax = this._boxMax;
        if (this._ssWideW) out._ssWideW = this._ssWideW;
        if (this._ssKeepH) out._ssKeepH = true;
        if (this._ssKeepW) out._ssKeepW = true;
        if (this._ssHug) out._ssHug = true;
        return out;
      };
    } catch (e) { console.warn('text hug patch:', e); }
  })();

  // shrift o'lchami/uslubi o'zgarganda ham ramka moslashsin
  (function wrapFit() {
    var n = 0;
    var t = setInterval(function () {
      n++;
      if (typeof window.SSTextFit === 'function') {
        clearInterval(t);
        if (window.SSTextFit.__ssHug) return;
        var orig = window.SSTextFit;
        var w = function (o) {
          var r = orig.apply(this, arguments);
          if (isTB(o) && !o.isEditing) {
            regrow(o); o.initDimensions();
            if (hug(o) && typeof canvas !== 'undefined') canvas.requestRenderAll();
          }
          return r;
        };
        w.__ssHug = true;
        window.SSTextFit = w;
      } else if (n > 100) clearInterval(t);
    }, 100);
  })();

  function onText(e) {
    var o = e && e.target;
    if (!isTB(o) || !o.isEditing) return;
    // eni qisqargan quti: yangi so'z qatorga sig'masa — kenglikni asl holatga qaytaramiz
    if (o._ssWideW && o.width < o._ssWideW && o._textLines && o._textLines.length > hardLines(o)) {
      var oldW = o.width, sw = slideSize().w;
      var left = (o.left || 0);
      var newW = Math.min(o._ssWideW, Math.max(oldW, sw - 16));
      // o'ng chetdan chiqib ketmasin
      var tmpLeft = left; shiftForWidth(o, oldW, newW); var nl = o.left; o.left = tmpLeft;
      if (nl + newW > sw - 4) newW = Math.max(oldW, sw - 4 - nl);
      if (newW > oldW + 1) {
        o.width = newW; shiftForWidth(o, oldW, newW);
        o.initDimensions(); o.setCoords();
        canvas.requestRenderAll();
      }
    }
    if (o._ssHug) liveHug(o);
  }

  // v115: a NEW text box («Matn») follows the text WHILE typing too: before, one word too many brought back the
  // whole 400 px width and the height grown for 2 lines stayed — the frame looked big until a click elsewhere.
  function liveHug(o) {
    try {
      if (o._ssKeepW || o.textAlign === 'justify' || Math.abs((o.angle || 0) % 360) > 0.5) return;
      var full = Math.max(o._ssWideW || 0, o.width);
      var oldW = o.width;
      o.__ssFitting = true;
      try { o.width = full; o.initDimensions(); } finally { o.__ssFitting = false; }
      var maxW = 0;
      for (var i = 0; i < (o._textLines || []).length; i++) maxW = Math.max(maxW, o.getLineWidth(i) || 0);
      var newW = Math.min(full, Math.max(30, Math.ceil(maxW + PAD_W)));
      if (full > newW) o._ssWideW = full;
      o.width = newW;
      o.left = (o.left || 0);
      shiftForWidth(o, oldW, newW);
      var base = o._baseFont || o.fontSize;
      if (!o._ssKeepH && o._boxH && o.fontSize >= base - 0.5) {
        o._boxMax = Math.max(o._boxMax || 0, o._boxH);
        o._boxH = Math.max(10, Math.ceil(naturalH(o) + 1));
      }
      o.initDimensions(); o.setCoords(); o.dirty = true;
      canvas.requestRenderAll();
    } catch (e) { console.warn('text hug live:', e); }
  }

  function init() {
    canvas.on('selection:created', sel);
    canvas.on('selection:updated', sel);
    function sel() {
      var o = canvas.getActiveObject && canvas.getActiveObject();
      if (hug(o)) canvas.requestRenderAll();
    }
    canvas.on('text:changed', onText);
    // v105: after editing the frame hugs the text again — also a little later (the phone keyboard closes, a font
    // finishes loading and the text is measured again); before, it could stay as wide as while typing
    canvas.on('text:editing:exited', function (e) {
      var o = e && e.target;
      [0, 250, 900].forEach(function (ms) { setTimeout(function () { if (hug(o)) canvas.requestRenderAll(); }, ms); });
    });
    canvas.on('mouse:up', function () {
      var o = canvas.getActiveObject && canvas.getActiveObject();
      if (isTB(o) && !o.isEditing && !canvas._currentTransform) setTimeout(function () { if (hug(o)) canvas.requestRenderAll(); }, 60);
    });
    try {
      if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function () {
        var o = canvas.getActiveObject && canvas.getActiveObject();
        if (isTB(o) && !o.isEditing) { o.initDimensions(); if (hug(o)) canvas.requestRenderAll(); }
      });
    } catch (e) {}
    // foydalanuvchi ramkani o'zi cho'zsa (v104: balandlik 17_ux_fix da matnga tenglanadi; bu yerda faqat en tanlovi saqlanadi)
    canvas.on('object:scaling', function (e) {
      var o = e && e.target; if (!isTB(o)) return;
      var c = (e.transform && e.transform.corner) || '';
      if (c === 'ml' || c === 'mr') { o._ssKeepW = true; delete o._ssWideW; }
    });
  }

  // yangi matn: boshqa elementlar (sarlavha) ustiga tushmasin — bo'sh joyga qo'yamiz
  function freeSpot(o) {
    try {
      var sz = slideSize(), w = o.width, h = o.height, M = 24;
      var rects = canvas.getObjects().filter(function (x) { return x !== o && x.visible !== false && !x.isBg && !x.excludeFromExport; })
        .map(function (x) { return x.getBoundingRect(true, true); })
        .filter(function (r) { return r.width < sz.w * 0.95 || r.height < sz.h * 0.95; });   // fon to'rtburchaklari hisobga olinmaydi
      var hit = function (l, t) { return rects.some(function (r) { return l < r.left + r.width + 8 && l + w + 8 > r.left && t < r.top + r.height + 8 && t + h + 8 > r.top; }); };
      var cx = Math.round((sz.w - w) / 2);
      // avval: mavjud matn/elementlarning ostiga (o'qish tartibida keyingi joy)
      var low = rects.reduce(function (m, r) { return Math.max(m, r.top + r.height); }, 0);
      if (rects.length && low + 16 + h <= sz.h - M && !hit(cx, low + 16)) return { left: cx, top: Math.round(low + 16) };
      for (var t = M; t + h <= sz.h - M; t += 12) {
        var xs = [cx, M, Math.round(sz.w - w - M)];
        for (var k = 0; k < xs.length; k++) if (!hit(xs[k], t)) return { left: xs[k], top: t };
      }
    } catch (e) {}
    return null;
  }
  (function wrapAdd() {
    var n = 0;
    var t = setInterval(function () {
      n++;
      if (typeof window.addTextBox === 'function') {
        clearInterval(t);
        if (window.addTextBox.__ssHug) return;
        var orig = window.addTextBox;
        var w = function () {
          var r = orig.apply(this, arguments);
          try {
            var o = canvas.getActiveObject();
            if (isTB(o)) {
              o._ssHug = true;
              hug(o);
              var p = freeSpot(o);
              if (p) { o.set(p); o.setCoords(); }
              canvas.requestRenderAll();
              if (typeof saveCurrentSlideState === 'function') saveCurrentSlideState();
              if (window.ssPhoneLift) window.ssPhoneLift();
            }
          } catch (e) { console.warn('text hug add:', e); }
          return r;
        };
        w.__ssHug = true;
        window.addTextBox = w;
      } else if (n > 100) clearInterval(t);
    }, 100);
  })();

  var tries = 0;
  var ti = setInterval(function () {
    tries++;
    var ok = false;
    try { ok = typeof canvas !== 'undefined' && canvas && typeof canvas.on === 'function' && typeof fabric !== 'undefined'; } catch (e) {}
    if (ok) { clearInterval(ti); try { init(); } catch (e) { console.warn('text hug init:', e); } }
    else if (tries > 100) clearInterval(ti);
  }, 100);
})();
