// v133: SIMPLE slides — «sodda bo'lsin», «qo'lda yasalgandek»: a white page, a big title in the middle, MUCH text in BIG letters:
// one text, or 2 / 4 tidy blocks, sometimes a plain picture or a table. No theme art, no cards, no icons, no coloured blocks.
(function () {
  'use strict';
  var KIT = window.SS_KIT, PH = window.SS_PHOTO;
  if (!KIT || !KIT.addItem) return;
  var T = KIT.parts.T, INK = '#111111', FONT = 'Arial', X = 40, W = 880, BOTTOM = 512;
  function line(e) {
    if (e && typeof e === 'object') { var a = String(e.title || '').trim(), b = String(e.text || '').trim(); return a && b ? a + ' — ' + b : a || b; }
    return String(e == null ? '' : e).trim();
  }
  function clean(s) { return s.replace(/^[•\-–*]\s+/, ''); }
  function textOf(o, max) {
    if (!Array.isArray(o.items)) return String(o.text || '').trim();
    return o.items.map(line).map(clean).filter(Boolean).slice(0, max || 9).map(function (t, i) { return (o.numbered ? (i + 1) + '. ' : '• ') + t; }).join('\n');
  }
  function title(o) { return T(o.title || 'Slayd sarlavhasi', X, 24, W, 92, 40, { fontFamily: FONT, fontWeight: 'bold', fill: INK, textAlign: 'center', lineHeight: 1.1, role: 'title', minFs: 26 }); }
  function under(t) { return Math.max(96, t.top + t.height + 16); }
  // the biggest letters that fit: the page is full, like a page a student writes
  function body(s, x, y, w, h, max) { return s ? T(s, x, y, w, h, max || 32, { fontFamily: FONT, fill: INK, lineHeight: 1.28, role: 'body', minFs: 14 }) : null; }

  KIT.addItem('simple_cover', 'cards', 'Sodda muqova', [960, 540], function (o) {
    var t = T(o.title || 'Mavzu', 80, 120, 800, 200, 60, { fontFamily: FONT, fontWeight: 'bold', fill: INK, textAlign: 'center', valign: 'middle', lineHeight: 1.12, role: 'title', minFs: 34 }), out = [t];
    if (o.text) out.push(T(o.text, 120, t.top + t.height + 20, 720, 70, 28, { fontFamily: FONT, fill: INK, textAlign: 'center', role: 'body', minFs: 18 }));
    if (o.author) out.push(T(o.author, 480, 430, 432, 76, 26, { fontFamily: FONT, fill: INK, textAlign: 'right', role: 'body', minFs: 16 }));
    return out;
  });
  KIT.addItem('simple_text', 'cards', 'Sodda matn', [960, 540], function (o) {
    var t = title(o), y = under(t), b = body(textOf(o), X, y, W, BOTTOM - y);
    return b ? [t, b] : [t];
  });
  // 2, 3 or 4 texts, each with its own heading: 2 = left / right, 3 = three columns, 4 = two rows. One letter size for all.
  KIT.addItem('simple_blocks', 'cards', 'Sodda matn: 2–4 joyda', [960, 540], function (o) {
    var t = title(o), y0 = under(t), gx = 36, gy = 18, out = [t];
    var a = (Array.isArray(o.items) ? o.items : []).map(function (e) { return e && typeof e === 'object' ? { title: String(e.title || '').trim(), text: textOf(e, 6) } : { title: '', text: String(e || '').trim() }; })
      .filter(function (e) { return e.title || e.text; }).slice(0, 4);
    if (!a.length) a = [{ title: 'Birinchi', text: 'Matn shu yerda.' }, { title: 'Ikkinchi', text: 'Matn shu yerda.' }];
    var cols = a.length === 4 ? 2 : a.length, rows = Math.ceil(a.length / cols), w = (W - gx * (cols - 1)) / cols, h = (BOTTOM - y0 - gy * (rows - 1)) / rows;
    function build(fs) {
      var heads = a.map(function (e) { return e.title ? T(e.title, 0, 0, w, h * 0.45, Math.min(fs + 3, 32), { fontFamily: FONT, fontWeight: 'bold', fill: INK, textAlign: 'center', lineHeight: 1.12, role: 'title', minFs: 14 }) : null; });
      var list = [], ok = true;
      a.forEach(function (e, i) {
        var r = Math.floor(i / cols), hh = Math.max.apply(null, heads.slice(r * cols, r * cols + cols).map(function (x) { return x ? x.height + 6 : 0; }));
        var x = X + (i % cols) * (w + gx), y = y0 + r * (h + gy);
        if (heads[i]) { heads[i].left = x; heads[i].top = y; list.push(heads[i]); }
        var b = body(e.text, x, y + hh, w, h - hh, fs);
        if (b) { if (b.fontSize < fs) ok = false; list.push(b); }
      });
      return { ok: ok, list: list };
    }
    var fs = 30, r = build(fs);
    while (!r.ok && fs > 14) r = build(--fs);
    return out.concat(r.list);
  });
  KIT.addItem('simple_photo', 'cards', 'Sodda matn va rasm', [960, 540], function (o) {
    var src = PH && PH.srcOf ? PH.srcOf(o) : null, t = title(o), y = under(t), h = BOTTOM - y, left = o.side === 'left', b;
    if (!src) { b = body(textOf(o), X, y, W, h); return b ? [t, b] : [t]; }
    var pic = { type: 'image', src: src, left: left ? X : 552, top: y + 4, width: 368, height: Math.min(380, h - 4), fit: PH.whole(o) ? 'contain' : 'cover', focus: o.focus, ssRole: 'image' };
    if (o.imageNumber) pic.imageNumber = +o.imageNumber;
    b = body(textOf(o), left ? 432 : X, y, 488, h);
    return b ? [t, b, pic] : [t, pic];
  });
})();
