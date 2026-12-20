/* v104 — AI sees the deck's STRUCTURE, adds slides in the right place, pictures never cover text.
 *
 *  1) SSDeck.describe(objects, i, n) -> { title, role, layout } for every slide in the deck map sent to the AI
 *     (role: cover | agenda | body | conclusion; layout: hero | split_image | full_image | two_columns | cards_N |
 *     big_stat | quote | table | chart | process | text_list | empty). The server turns it into an outline block.
 *  2) SSDeck.insertPoint(after): an insert_slide that would go to the END of a deck whose last slide(s) are a
 *     closing slide (Xulosa / Rahmat / Savollar…) is put BEFORE them, unless the user asked for the end.
 *     The slide numbers the AI used in the same reply are re-mapped (SSDeck.remapCmd), so pictures for that slide
 *     still land on it.
 *  3) SSLayout.avoidText(objects, el): a picture placed by the AI over a text is moved into the biggest free area of
 *     the slide (grid search, 12 px cells), keeping its shape; if there is no room it stays where it was.
 */
(function () {
  'use strict';
  if (window.SSDeck) return;
  var SW = 960, SH = 540;

  function isText(o) { return !!o && (o.type === 'textbox' || o.type === 'i-text' || o.type === 'text'); }
  function isMedia(o) {
    return !!o && (o.type === 'image' || o.type === 'gifImage' || o.isGif || o.type === 'videoImage' || o.type === 'embedVideo' || o.isEmbed || o.isVideo);
  }
  function isButton(o) { return !!o && (o.isButton || o.type === 'slideButton'); }
  function box(o) {
    var w = (o.width || 0) * Math.abs(o.scaleX || 1), h = (o.height || 0) * Math.abs(o.scaleY || 1);
    var l = o.left || 0, t = o.top || 0;
    if (o.originX === 'center') l -= w / 2; else if (o.originX === 'right') l -= w;
    if (o.originY === 'center') t -= h / 2; else if (o.originY === 'bottom') t -= h;
    return { l: l, t: t, w: w, h: h, r: l + w, b: t + h };
  }
  function isDecor(o) {
    if (!o || o.visible === false) return true;
    if (o.ssRole === 'bgdecor' || o.isBackground || o._isBackground) return true;
    var b = box(o);
    return b.w >= SW * 0.95 && b.h >= SH * 0.95;
  }
  function textOf(o) { return String(isButton(o) ? (o.btnLabel || o.text || '') : (o.text || '')).trim(); }

  /* ------------------------------------------------------------------ 1) slide description */
  var RE_END = /xulosa|yakun|natijalar\b|conclusion|summary|takeaway|итог|заключени|вывод|rahmat|e['’ʻ]?tibor|thank|спасибо|благодар|savol|questions|q\s*&\s*a|вопрос/i;
  var RE_AGENDA = /\breja\b|mundarija|agenda|contents|outline|план\b|содержани|оглавлени/i;

  function title(objs) {
    var best = null, bs = -1;
    objs.forEach(function (o) {
      if (!isText(o) || isDecor(o)) return;
      var tx = textOf(o); if (!tx) return;
      var s = (o.fontSize || 16) * Math.abs(o.scaleY || 1) - box(o).t / 1000;   // bigger first, then higher
      if (s > bs) { bs = s; best = tx; }
    });
    return best ? best.split('\n')[0].slice(0, 90) : '';
  }
  function layout(objs) {
    var body = objs.filter(function (o) { return !isDecor(o); });
    var texts = body.filter(function (o) { return isText(o) && textOf(o); });
    var media = body.filter(isMedia);
    if (!texts.length && !media.length) return 'empty';
    var kit = body.map(function (o) { return String(o.ssKit || o.ssKitItem || ''); }).join(' ');
    if (/table/.test(kit) || body.some(function (o) { return o.type === 'group' && /table/i.test(o.ssKind || ''); })) return 'table';
    if (/chart/.test(kit)) return 'chart';
    if (/timeline|process|steps|chevron/.test(kit)) return 'process';
    for (var i = 0; i < media.length; i++) { var mb = box(media[i]); if (mb.w * mb.h >= SW * SH * 0.55) return 'full_image'; }
    if (texts.some(function (o) { var t = textOf(o); return (o.fontSize || 0) * Math.abs(o.scaleY || 1) >= 60 && t.length <= 10 && /\d/.test(t); })) return 'big_stat';
    if (texts.some(function (o) { return /^["“«„]/.test(textOf(o)) && textOf(o).length > 30; }) || /quote/.test(kit)) return 'quote';
    // cards: similar boxes side by side below the title
    var cards = body.filter(function (o) {
      if (isText(o) || isMedia(o) || isButton(o)) return false;
      var b = box(o); return b.w >= 110 && b.h >= 70 && b.t >= 90 && b.w <= SW * 0.9;
    });
    var rows = {};
    cards.forEach(function (o) { var b = box(o); var k = Math.round(b.t / 40); rows[k] = (rows[k] || 0) + 1; });
    var maxRow = 0; Object.keys(rows).forEach(function (k) { maxRow = Math.max(maxRow, rows[k]); });
    if (maxRow >= 3) return 'cards_' + maxRow;
    if (media.length && texts.length) return 'split_image';
    if (maxRow === 2) return 'two_columns';
    var chars = texts.reduce(function (s, o) { return s + textOf(o).length; }, 0);
    var big = texts.some(function (o) { return (o.fontSize || 0) * Math.abs(o.scaleY || 1) >= 44; });
    if (big && texts.length <= 3 && chars < 140) return 'hero';
    return 'text_list';
  }
  function describe(objs, i, n) {
    objs = Array.isArray(objs) ? objs : [];
    var t = title(objs), lay = layout(objs);
    var all = objs.filter(isText).map(textOf).join(' ').slice(0, 400);
    var role = 'body';
    if (i === 0) role = 'cover';
    else if (RE_AGENDA.test(t)) role = 'agenda';
    else if (i >= n - 2 && (RE_END.test(t) || (lay === 'hero' && RE_END.test(all)))) role = 'conclusion';
    return { title: t, role: role, layout: lay };
  }
  function slideObjs(s) { try { return (JSON.parse(s.json || '{}').objects) || []; } catch (e) { return []; } }

  /* ------------------------------------------------------------------ 2) where a new slide goes */
  var remap = { turn: -1, map: {} };
  function curMap() {
    var t = window._aiTurnId || 0;
    if (remap.turn !== t) remap = { turn: t, map: {} };
    return remap.map;
  }
  function userWantsEnd() {
    var p = String((window._ssLastAiPayload && window._ssLastAiPayload.prompt) || '');
    return /oxiri|oxirga|end of|at the end|в конец|в самый конец|после (итог|заключ|вывод)|xulosadan keyin|eng oxir/i.test(p);
  }
  /** after = "insert after slide #after" (0 = at the very start). Returns the corrected value. */
  function insertPoint(after) {
    var S = null;
    try { S = (typeof slides !== 'undefined') ? slides : window.slides; } catch (e) { S = window.slides; }   // a global let
    if (!Array.isArray(S)) return after;
    var orig = after, m = curMap();
    if (m[after] != null) after = m[after];                    // «after my new slide #11» -> where #11 really went
    var n = S.length;
    if (after >= n && n >= 3 && !userWantsEnd()) {
      var k = n, turn = window._aiTurnId || 0;
      while (k > 1) {
        var s = S[k - 1];
        if (s && s._aiTurn === turn) break;                    // a slide made in THIS reply (a new deck being built)
        if (describe(slideObjs(s), k - 1, n).role !== 'conclusion') break;
        k--;
      }
      if (k < n) after = k;                                     // after the last body slide = right before the closing slide(s)
    }
    if (after !== orig) m[orig + 1] = after + 1;              // the AI's #(orig+1) is really #(after+1)
    return after;
  }
  /** slide numbers the AI used later in the same reply follow the moved slide */
  function remapCmd(cmd) {
    if (!cmd || cmd.action === 'insert_slide') return cmd;
    var m = curMap();
    if (!Object.keys(m).length) return cmd;
    ['slide', 'target_slide'].forEach(function (k) {
      var v = parseInt(cmd[k], 10);
      if (!isNaN(v) && m[v] != null) cmd[k] = m[v];
    });
    return cmd;
  }

  window.SSDeck = { describe: describe, insertPoint: insertPoint, remapCmd: remapCmd, _layout: layout };

  /* ------------------------------------------------------------------ 3) pictures never cover a text */
  var CELL = 12, MARGIN = 16;
  function overlapArea(a, b) {
    var ox = Math.min(a.r, b.r) - Math.max(a.l, b.l), oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    return ox > 0 && oy > 0 ? ox * oy : 0;
  }
  /** biggest free rectangle (grid of CELL px) for a w×h picture; returns {l,t,w,h} of the placed picture or null */
  function freeSpot(blockers, w, h) {
    var cols = Math.floor(SW / CELL), rows = Math.floor(SH / CELL);
    var x0 = Math.ceil(MARGIN / CELL), y0 = Math.ceil(MARGIN / CELL), x1 = cols - x0, y1 = rows - y0;
    var busy = [];
    for (var y = 0; y < rows; y++) { busy.push(new Uint8Array(cols)); }
    blockers.forEach(function (b) {
      var pad = 10;
      var cx0 = Math.max(0, Math.floor((b.l - pad) / CELL)), cx1 = Math.min(cols - 1, Math.floor((b.r + pad) / CELL));
      var cy0 = Math.max(0, Math.floor((b.t - pad) / CELL)), cy1 = Math.min(rows - 1, Math.floor((b.b + pad) / CELL));
      for (var yy = cy0; yy <= cy1; yy++) for (var xx = cx0; xx <= cx1; xx++) busy[yy][xx] = 1;
    });
    // maximal rectangles (histogram method), scored by the size of the picture that fits inside, keeping its shape
    var hist = new Array(cols).fill(0), best = null, ar = w / h;
    for (var r = y0; r < y1; r++) {
      for (var c = x0; c < x1; c++) hist[c] = busy[r][c] ? 0 : hist[c] + 1;
      for (var c2 = x0; c2 < x1; c2++) {
        var minH = Infinity;
        for (var c3 = c2; c3 < x1 && hist[c3] > 0; c3++) {
          minH = Math.min(minH, hist[c3]);
          var rw = (c3 - c2 + 1) * CELL, rh = minH * CELL;
          var fw = Math.min(rw, rh * ar, w), fh = fw / ar;       // never bigger than asked
          var score = fw * fh;
          if (!best || score > best.score) {
            var top = (r - minH + 1) * CELL, left = c2 * CELL;
            best = { score: score, l: left + (rw - fw) / 2, t: top + (rh - fh) / 2, w: fw, h: fh };
          }
        }
      }
    }
    return best;
  }
  function textBlockers(objs, skip) {
    return objs.filter(function (o) { return o !== skip && !isDecor(o) && (isText(o) && textOf(o) || isButton(o)); }).map(box);
  }
  /** JSON objects of a slide + the picture element about to be added (also JSON). Moves/resizes el in place. */
  function avoidText(objs, el) {
    if (!el || !Array.isArray(objs) || el.angle) return false;
    var b = box(el);
    if (b.w < 8 || b.h < 8) return false;
    var texts = textBlockers(objs, el);
    var hit = texts.some(function (t) { return overlapArea(b, t) > Math.min(t.w * t.h, b.w * b.h) * 0.04; });
    if (!hit) return false;
    var others = objs.filter(function (o) { return o !== el && !isDecor(o) && isMedia(o); }).map(box);
    var spot = freeSpot(texts.concat(others), b.w, b.h);
    if (!spot || spot.w * spot.h < Math.max(120 * 80, b.w * b.h * 0.25)) return false;   // no real room: leave it
    var k = spot.w / b.w;
    el.scaleX = Math.abs(el.scaleX || 1) * k * ((el.scaleX || 1) < 0 ? -1 : 1);
    el.scaleY = Math.abs(el.scaleY || 1) * k * ((el.scaleY || 1) < 0 ? -1 : 1);
    var nl = spot.l, nt = spot.t;
    if (el.originX === 'center') nl += spot.w / 2; else if (el.originX === 'right') nl += spot.w;
    if (el.originY === 'center') nt += spot.h / 2; else if (el.originY === 'bottom') nt += spot.h;
    el.left = Math.round(nl); el.top = Math.round(nt);
    el._ssMovedOffText = true;
    return true;
  }
  /** the same for a fabric canvas (a slide just built from the AI's elements) */
  function fixCanvas(cv) {
    if (!cv || typeof cv.getObjects !== 'function') return;
    var objs = cv.getObjects();
    var json = objs.map(function (o) {
      var b = o.getBoundingRect(true, true);
      return { __o: o, type: o.type, isGif: o.isGif, isEmbed: o.isEmbed, isButton: o.isButton, btnLabel: o.btnLabel, text: o.text,
        ssRole: o.ssRole, visible: o.visible, left: b.left, top: b.top, width: b.width, height: b.height, angle: o.angle || 0 };
    });
    json.forEach(function (j) {
      if (!isMedia(j) || j.angle) return;
      if (!avoidText(json, j)) return;
      var o = j.__o, k = Math.abs(j.scaleX || 1);
      o.set({ scaleX: (o.scaleX || 1) * k, scaleY: (o.scaleY || 1) * k });
      o.setCoords();
      var b = o.getBoundingRect(true, true);
      o.set({ left: o.left + (j.left - b.left), top: o.top + (j.top - b.top) });
      o.setCoords();
      j.width = b.width; j.height = b.height; j.scaleX = 1; j.scaleY = 1;   // the next picture sees its new place
    });
  }
  window.SSLayout = { avoidText: avoidText, fixCanvas: fixCanvas, freeSpot: freeSpot };

  // run after CardFit on every slide the AI builds
  var tries = 0;
  (function hook() {
    if (window.CardFit && typeof window.CardFit.fit === 'function') {
      if (window.CardFit.fit.__ssLayout) return;
      var orig = window.CardFit.fit;
      var w = function (cv) { var r = orig.apply(this, arguments); try { fixCanvas(cv); } catch (e) { console.warn('SSLayout.fixCanvas', e); } return r; };
      w.__ssLayout = true;
      window.CardFit.fit = w;
    } else if (++tries < 100) setTimeout(hook, 100);
  })();
})();
