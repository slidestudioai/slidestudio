// v131: photo slides — the picture is a part of the design, not a rectangle that lies beside a list.
//  * 6 compositions + the cover: photo_side, photo_full, photo_top, photo_card, photo_circle, photo_panel, cover
//  * one look for every photo of a deck: the same corner radius, the edge that faces the text fades into a dark background, on a light one it is clean
//  * the fade is a separate gradient sheet (never baked into the photo): the photo stays the original, it can be replaced,
//    it never fades twice, and PowerPoint gets a real gradient
//  * a diagram / map / scan («kind») is never cropped, tinted or faded
(function () {
  'use strict';
  var KIT = window.SS_KIT, PRO = window.SS_PRO, TH = window.SS_THEMES;
  if (!KIT || !PRO || !PRO.u) return;
  var U = PRO.u, p = KIT.parts, T = p.T, R = p.R, C = p.C, RAD = 16;
  var PHOTO = ['photo_side', 'photo_full', 'photo_top', 'photo_card', 'photo_circle', 'photo_panel'];

  function rgba(hex, a) { var v = [1, 3, 5].map(function (i) { return parseInt(String(hex).slice(i, i + 2), 16) || 0; }); return 'rgba(' + v.join(',') + ',' + a + ')'; }
  /** dir: where the sheet gets transparent (left | right | up | down). stops: [[offset, alpha], …] from the solid side */
  function fade(l, t, w, h, col, dir, stops) {
    return { type: 'rect', left: l, top: t, width: w, height: h, fill: col, rx: 0, ry: 0, ssRole: 'fade', ssFade: { dir: dir, stops: stops || [[0, 1], [0.35, 0.72], [1, 0]] } };
  }
  // v133: a light veil over a dark photo is a grey fog (the portrait of W. Harvey). On a light theme the edge is clean instead:
  // beside / above the text there is no veil at all, a photo under the whole slide gets a solid sheet behind the text.
  var SOFT = { photo_side: [[0, 1], [0.35, 0.72], [1, 0]], photo_full: [[0, 0.97], [0.42, 0.9], [0.72, 0.36], [1, 0.08]], cover: [[0, 0.96], [0.45, 0.84], [0.75, 0.28], [1, 0.05]] };
  SOFT.photo_top = SOFT.photo_side;
  function light(col) { var v = [1, 3, 5].map(function (i) { return parseInt(String(col).slice(i, i + 2), 16) || 0; }); return 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] > 140; }
  function stopsFor(col, st) { return !light(col) ? st : st[st.length - 1][1] === 0 ? [[0, 0], [1, 0]] : [[0, 1], [0.54, 1], [0.545, 0], [1, 0]]; }
  function gradient(col, f) {
    var c = { right: [0, 0, 1, 0], left: [1, 0, 0, 0], down: [0, 0, 0, 1], up: [0, 1, 0, 0] }[f.dir] || [0, 0, 1, 0];
    return new fabric.Gradient({ type: 'linear', gradientUnits: 'percentage', coords: { x1: c[0], y1: c[1], x2: c[2], y2: c[3] },
      colorStops: stopsFor(col, f.stops).map(function (s) { return { offset: s[0], color: rgba(col, s[1]) }; }) });
  }
  function whole(o) { return /diagram|map|scan|chart|scheme|logo|xarita|sxema/i.test(String(o.kind || o.image_kind || '')); }
  function srcOf(o) {
    var s = typeof o.image === 'object' && o.image ? o.image.src || o.image.url : o.image || o.src || o.photo;
    if (s && /^(https?:|data:image)/i.test(String(s))) return String(s);
    var n = +(o.imageNumber || o.image_number || 0), hit = null;          // an uploaded picture has no address, only its number
    if (n) (typeof slides !== 'undefined' ? slides : []).some(function (sl) {
      try { (JSON.parse(sl.json || '{}').objects || []).some(function (q) { if (q && q.type === 'image' && +q.imageNumber === n && q.src) { hit = q.ssSrcUrl || q.src; return true; } return false; }); } catch (e) {}
      return !!hit;
    });
    return hit;
  }
  function pic(o, l, t, w, h, more) {
    var e = { type: 'image', src: srcOf(o), left: l, top: t, width: w, height: h, focus: o.focus, ssRole: 'photo' };
    if (o.imageNumber) e.imageNumber = +o.imageNumber;
    if (whole(o)) e.fit = 'contain';
    return Object.assign(e, more || {});
  }
  function rows(o) {
    var a = U.list(o, null);
    if (!a) a = o.text ? String(o.text).split(/\n+/).filter(Boolean).slice(0, 3).map(function (t) { return { text: t }; }) : [];
    return a.slice(0, 4).map(U.obj);
  }
  function head(out, o, S, x, y, w, h, fs) {              // eyebrow + title, returns the bottom
    if (o.eyebrow) { var e = T(U.str(o.eyebrow).toUpperCase(), x, y, w, 20, 13, { fontFamily: S.fontBody, fontWeight: 'bold', fill: S.accent, role: 'eyebrow' }); e.charSpacing = 180; out.push(e); y += 26; }
    var t = T(o.title || 'Slayd sarlavhasi', x, y, w, h, fs || 34, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, lineHeight: 1.1, role: 'title', minFs: 20 });
    out.push(t);
    return t.top + t.height;
  }
  function body(out, it, S, x, y, w, bottom, mark) {      // open rows, spread over the free height
    if (!it.length) return;
    var h = Math.min(112, (bottom - y) / it.length);
    it.forEach(function (e, i) {
      var y0 = y + i * h, dx = 0;
      if (e.icon) { out.push({ type: 'icon', icon: e.icon, left: x, top: y0 + 6, width: 30, height: 30, fill: S.accent, ssRole: 'icon' }); dx = 46; }
      else if (it.length > 1 && mark !== false) { out.push(R(x, y0 + 6, 4, Math.min(h - 18, 60), { fill: S.accent, rx: 2, role: 'accent' })); dx = 20; }
      if (e.title) U.row2(out, e, x + dx, y0 + 3, w - dx, h - 12, S, 21);
      else out.push(T(e.text || '', x + dx, y0 + 3, w - dx, h - 12, 20, { fontFamily: S.fontBody, fill: S.muted, lineHeight: 1.35, role: 'body', minFs: 13 }));
    });
  }
  function page(out, o, S, x) { if (o.number != null && o.number !== '') out.push(T(('0' + U.str(o.number)).slice(-2), x, 36, 50, 20, 13, { fontFamily: S.fontBody, fill: S.muted, textAlign: 'right', role: 'page' })); }
  /** no picture / a diagram: the same content without a hole or without cropping */
  function instead(key, o, S) {
    if (!srcOf(o)) return KIT.ITEMS.split_panel.build(Object.assign({}, o, { left: 0, top: 0, width: 960, height: 540, items: rows(o) }), S);
    if (whole(o) && key !== 'photo_card') return KIT.ITEMS.photo_card.build(Object.assign({}, o, { left: 0, top: 0, width: 960, height: 540 }), S);
    return null;
  }
  function add(key, label, build) { KIT.addItem(key, 'cards', label, [960, 540], function (o, S) { return instead(key, o, S) || build(o, S, []); }); }

  // the photo fills one side of the slide, its inner edge melts into the background
  add('photo_side', 'Yon rasm', function (o, S, out) {
    var L = String(o.side || 'right') === 'left', pw = 450, x = L ? 512 : 48, w = 400;
    out.push(pic(o, L ? 0 : 960 - pw, 0, pw, 540), fade(L ? pw - 189 : 960 - pw - 1, 0, 190, 540, S.bg, L ? 'left' : 'right'));
    var it = rows(o), y = head(out, o, S, x, 62, w, 130, 36);
    body(out, it, S, x, y + 26, w, 500);
    return out;
  });
  // the photo is the whole slide, the text stands on its calm, coloured side
  add('photo_full', 'To\'liq ekran rasm', function (o, S, out) {
    var rt = String(o.side || 'left') === 'right', x = rt ? 492 : 48, w = 420;
    // light theme: the photo stands only on the free side, so its subject is not hidden under the sheet
    out.push(light(S.bg) ? pic(o, rt ? 0 : 516, 0, 444, 540) : pic(o, 0, 0, 960, 540), fade(0, 0, 960, 540, S.bg, rt ? 'left' : 'right', SOFT.photo_full));
    var it = rows(o), y = head(out, o, S, x, it.length > 2 ? 60 : 110, w, 170, 40);
    out.push(R(x, y + 14, 64, 5, { fill: S.accent, rx: 2, role: 'accent' }));
    body(out, it, S, x, y + 40, w, 500, false);
    return out;
  });
  // a wide photo above, the title and 2-4 columns under it
  add('photo_top', 'Tepada keng rasm', function (o, S, out) {
    // the title starts under the veil: a text that begins on a sheet is squeezed into it by the card fitter (it became 14 px)
    var ph = light(S.bg) ? 250 : 262;
    out.push(pic(o, 0, 0, 960, ph), fade(0, ph - 120, 960, 121, S.bg, 'up'));
    var y = head(out, o, S, 48, 268, 864, 76, 32), it = rows(o), k = it.length || 1, g = 36, w = (864 - g * (k - 1)) / k;
    it.forEach(function (e, i) {
      var x = 48 + i * (w + g);
      out.push(R(x, y + 20, 40, 4, { fill: S.accent, rx: 2, role: 'accent' }));
      if (e.title) U.row2(out, e, x, y + 34, w, 506 - y - 34, S, 22);
      else out.push(T(e.text || '', x, y + 34, w, 500 - y - 34, 19, { fontFamily: S.fontBody, fill: S.muted, lineHeight: 1.35, role: 'body', minFs: 13 }));
    });
    return out;
  });
  // head above, a rounded photo beside open rows (also the form for diagrams, maps and scans: whole, on a sheet)
  add('photo_card', 'Rasm va matn yonma-yon', function (o, S, out) {
    var L = String(o.side || 'left') !== 'right', pw = whole(o) ? 540 : 450, x = L ? 48 : 912 - pw, tx = L ? 48 + pw + 36 : 48, tw = 864 - pw - 36;
    out = out.concat(KIT.ITEMS.header.build({ left: 48, top: 36, width: 864, height: 92, eyebrow: o.eyebrow, title: o.title, number: o.number, style: o.style, look: o.look }, S));
    if (whole(o)) out.push(R(x, 150, pw, 340, { fill: '#FFFFFF', rx: RAD, stroke: S.border, strokeWidth: 1, role: 'photo_sheet' }), pic(o, x + 12, 162, pw - 24, 316));
    else out.push(pic(o, x, 150, pw, 340, { ssRadius: RAD }));
    body(out, rows(o), S, tx, 156, tw, 496);
    return out;
  });
  // a round photo with a ring — for a person, an animal, one thing
  add('photo_circle', 'Doira rasm', function (o, S, out) {
    var L = String(o.side || 'right') === 'left', d = 372, cx = L ? 236 : 724, x = L ? 480 : 48, w = 432;
    out.push(C(cx - d / 2 - 18, 270 - d / 2 - 18, d + 36, { fill: U.mix(S.bg, S.accent, 0.28), role: 'ring' }), pic(o, cx - d / 2, 270 - d / 2, d, d, { mRadius: 50 }));
    var it = rows(o), y = head(out, o, S, x, it.length > 2 ? 62 : 104, w - (L ? 0 : 20), 130, 36);
    body(out, it, S, x, y + 26, w - (L ? 0 : 20), 500);
    return out;
  });
  // the photo and a strong coloured half with the text on it
  add('photo_panel', 'Rasm va rangli panel', function (o, S, out) {
    var L = String(o.side || 'left') === 'left', x0 = L ? 500 : 0, A = Object.assign({}, S, { ink: S.onAccent, muted: S.onAccent, accent: S.onAccent });
    out.push(pic(o, L ? 0 : 460, 0, 500, 540), R(x0, 0, 460, 540, { fill: S.accent, rx: 0, role: 'accent' }));
    var it = rows(o), y = head(out, o, A, x0 + 44, 62, 372, 140, 34);
    body(out, it, A, x0 + 44, y + 28, 372, 500);
    return out;
  });
  // the first slide: big title at the left, the right half stays free for the theme's own art (or takes a photo)
  KIT.addItem('cover', 'cards', 'Muqova', [960, 540], function (o, S) {
    var out = [], look = U.lookOf(o, 3), has = srcOf(o) && !whole(o), w = 440, sub = o.text || o.subtitle;
    if (has) out.push(light(S.bg) ? pic(o, 516, 0, 444, 540) : pic(o, 0, 0, 960, 540), fade(0, 0, 960, 540, S.bg, 'right', SOFT.cover));
    var y = look === 1 ? 250 : 150, th = look === 1 ? 170 : 200;
    if (o.eyebrow) { var e = T(U.str(o.eyebrow).toUpperCase(), 56, y - 34, w, 22, 14, { fontFamily: S.fontBody, fontWeight: 'bold', fill: S.accent, role: 'eyebrow' }); e.charSpacing = 200; out.push(e); }
    if (look === 2) out.push(R(56, y + 4, 7, 190, { fill: S.accent, rx: 3, role: 'accent' }));
    var x = look === 2 ? 84 : 56, t = T(o.title || 'Taqdimot nomi', x, y, w - (x - 56), th, 52, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, lineHeight: 1.08, role: 'title', minFs: 30 });
    out.push(t);
    y = t.top + t.height + 16;
    if (look !== 2) { out.push(R(x, y, 72, 6, { fill: S.accent, rx: 3, role: 'accent' })); y += 24; }
    if (sub) { var s = T(sub, x, y, w - (x - 56), Math.max(40, Math.min(90, 500 - y)), 21, { fontFamily: S.fontBody, fill: S.muted, lineHeight: 1.3, role: 'body', minFs: 14 }); out.push(s); y = s.top + s.height + 14; }
    if (o.author && y < 480) out.push(T(o.author, x, y, w - (x - 56), 26, 16, { fontFamily: S.fontBody, fontWeight: 'bold', fill: S.ink, role: 'body', minFs: 12 }));
    return out;
  });

  /* ---- the AI put a loose photo beside a finished block: one composition is made of them (nothing overlaps) ---- */
  var turn = Math.floor(Math.random() * 97);
  function isKit(e, k) { return e && e.type === 'kit' && String(e.item || '') === k; }
  function placedAs(url) {                               // the same photo already stands on a slide: an edit keeps its form
    var f = null;
    (typeof slides !== 'undefined' ? slides : []).some(function (s) {
      if (!s || !s.json || s.json.indexOf(JSON.stringify(url).slice(1, -1)) < 0) return false;
      try { (JSON.parse(s.json).objects || []).some(function (q) { if (q && (q.ssSrcUrl === url || q.src === url || String(q.ssSlotEl || '').indexOf(url) >= 0)) { f = q.ssKitItem || 'loose'; return true; } return false; }); } catch (e) {}
      return !!f;
    });
    return f;
  }
  function compose(list) {
    if (!Array.isArray(list)) return list;
    var im = list.filter(function (e) { return e && e.type === 'image' && !e.isGif && /^https?:/i.test(String(e.src || '')) && !/\.gif(\?|$)/i.test(e.src); });
    if (im.length !== 1) return list;
    var m = im[0], rest = list.filter(function (e) { return e !== m; }), hd = rest.filter(function (e) { return isKit(e, 'header'); })[0], sp = rest.filter(function (e) { return isKit(e, 'split_panel'); })[0];
    var bl = rest.filter(function (e) { return e !== hd; }), old = placedAs(m.src), out = { type: 'kit', image: m.src, focus: m.focus, kind: m.kind || (m.fit === 'contain' ? 'diagram' : undefined) };
    if (m.imageNumber) out.imageNumber = m.imageNumber;
    if (sp && rest.length === 1) return [Object.assign({}, sp, out, { item: 'photo_panel', left: 0, top: 0, width: 960, height: 540 })];
    if (!hd || bl.length !== 1 || !PRO.ids.length || PRO.ids.indexOf(KIT.styleKey(hd.style)) < 0) return list;
    var b = bl[0], it = Array.isArray(b.items) ? b.items : (b.text ? [{ title: b.title, text: b.text }] : null);
    if (!it || it.length > 4 || !/^(open_list|open_columns|list_card|card|feature_card)$/.test(String(b.type === 'kit' ? b.item : ''))) return list;
    if (old === 'loose') return list;
    var k = PHOTO.indexOf(old) >= 0 ? old : (function (a) { return a[turn++ % a.length]; })(it.length > 3 ? ['photo_side', 'photo_card', 'photo_top'] : PHOTO);
    return [Object.assign(out, { item: k, style: hd.style, eyebrow: hd.eyebrow || hd.tag, title: hd.title, number: hd.number, items: it, side: ((+m.left || 0) + (+m.width || 0) / 2) < 480 ? 'left' : 'right' })];
  }

  (function hook() {
    var prev = window.parseElementToFabric;
    if (typeof prev === 'function') {
      var w = async function (el) {
        var ob = await prev.apply(this, arguments);
        if (!ob || !el) return ob;
        try {
          if (el.ssFade) ob.set({ fill: gradient(/^#[0-9a-f]{6}$/i.test(el.fill) ? el.fill : '#FFFFFF', el.ssFade), strokeWidth: 0 });
          if (el.ssRadius && ob.type === 'image') {      // the same corner in slide pixels on every photo of the deck
            ob.ssRadius = el.ssRadius;
            ob.clipPath = new fabric.Rect({ originX: 'center', originY: 'center', left: 0, top: 0, width: ob.width, height: ob.height, rx: el.ssRadius / (ob.scaleX || 1), ry: el.ssRadius / (ob.scaleY || 1) });
            ob.dirty = true;
          }
          if (el.ssRole === 'photo' && el.mRadius === 50 && ob.type === 'image') ob.ssRadius = 'round';
        } catch (e) { console.warn('[photo] look', e); }
        return ob;
      };
      Object.keys(prev).forEach(function (k) { w[k] = prev[k]; });
      window.parseElementToFabric = w;
      try { parseElementToFabric = w; } catch (e) {}
    }
    var fix = window.ssFixCardLayout;
    if (typeof fix === 'function') {
      var g = function (list) { var a = list; try { a = compose(list); } catch (e) { console.warn('[photo] compose', e); } try { a = U.fitCards(a); } catch (e) { console.warn('[cards] fit', e); } return fix(a); };
      Object.keys(fix).forEach(function (k) { g[k] = fix[k]; });
      window.ssFixCardLayout = g;
      try { ssFixCardLayout = g; } catch (e) {}
    }
    try { if (typeof SERIALIZE_PROPS !== 'undefined' && SERIALIZE_PROPS.indexOf('ssRadius') < 0) SERIALIZE_PROPS.push('ssRadius'); } catch (e) {}
  })();
  /** a new theme: the fade takes the new background colour (object or JSON) */
  function recolorFade(o, col) {
    var f = o && o.fill;
    if (!f || !Array.isArray(f.colorStops)) return;
    var known = SOFT[o.ssKitItem], st = known ? stopsFor(col, known).map(function (s) { return { offset: s[0], color: rgba(col, s[1]) }; }) : f.colorStops.map(function (s) { var m = /rgba?\(([^)]+)\)/.exec(s.color || ''), a = m && m[1].split(',')[3]; return { offset: s.offset, color: rgba(col, a == null ? (s.opacity == null ? 1 : s.opacity) : +a), opacity: undefined }; });
    if (o.set) { o.set('fill', new fabric.Gradient({ type: f.type, gradientUnits: f.gradientUnits, coords: f.coords, colorStops: st })); o.dirty = true; }
    else o.fill = Object.assign({}, f, { colorStops: st });
  }
  window.SS_PHOTO = { items: PHOTO, srcOf: srcOf, whole: whole, compose: compose, fade: fade, gradient: gradient, recolorFade: recolorFade };
})();
