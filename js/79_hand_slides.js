// v133: HANDMADE slides — «qo'lda yasalgandek»: one heading, MUCH text in big letters: one text, or 2 / 4 tidy blocks, a picture, a table.
// v136: a person also takes a ready PowerPoint template and colours. So these slides have 10 plain templates (a strip, a corner, a frame)
// and a coloured heading; the blocks have a coloured top. "plain":true («dizaynsiz», «oq fon») = the white page with black letters.
(function () {
  'use strict';
  var KIT = window.SS_KIT, PH = window.SS_PHOTO, PRO = window.SS_PRO, TH = window.SS_THEMES;
  if (!KIT || !KIT.addItem) return;
  var T = KIT.parts.T, R = KIT.parts.R, C = KIT.parts.C, INK = '#111111', X = 44, W = 872, BOTTOM = 508;

  /* ---------------------------------------------------------------- 1) the templates: calm shapes on the edges only (c = the title slide) */
  if (PRO && PRO.addTheme && TH) {
    var D = PRO.draw, mix = PRO.u.mix;
    var P = function (pts, col) { return D.F(D.poly(pts, true), col, 1, 1); };
    var B = function (l, t, w, h, col) { return P([[l, t], [l + w, t], [l + w, t + h], [l, t + h]], col); };
    var O = function (x, y, r, col) { return D.F(D.ell(x, y, r), col, 1, 1); };
    var wave = function (y, a, ph, col) { var p = [], i; for (i = 0; i <= 8; i++) p.push([i * 120, y + Math.sin(i * 0.95 + ph) * a]); return D.F(D.smooth(p) + ' L 960 540 L 0 540 Z', col, 1, 1); };
    var ART = {
      t_strips: function (t, c) { return c ? [B(0, 0, 960, 22, t.a1), B(0, 488, 960, 52, t.a1), B(0, 478, 960, 6, t.a2)] : [B(0, 526, 960, 14, t.a1), B(0, 520, 960, 4, t.a2)]; },
      t_hills: function (t, c) { return c ? [wave(462, 16, 0, mix(t.bg, t.a2, 0.55)), wave(488, 14, 1.6, t.a2), wave(512, 10, 3, t.a1)] : [wave(516, 5, 0, mix(t.bg, t.a2, 0.6)), wave(526, 5, 1.8, t.a1)]; },
      t_corner: function (t, c) { var k = c ? 3.4 : 1; return [P([[960 - 104 * k, 0], [960, 0], [960, 104 * k]], mix(t.bg, t.a2, 0.7)), P([[960 - 66 * k, 0], [960, 0], [960, 66 * k]], t.a1)].concat(c ? [P([[960, 330], [960, 540], [750, 540]], t.a2)] : [B(0, 530, 960, 10, t.a1)]); },
      t_side: function (t, c) { return c ? [B(0, 0, 64, 540, t.a1), B(64, 0, 10, 540, t.a2)] : [B(0, 0, 20, 540, t.a1), B(20, 0, 5, 540, t.a2)]; },
      t_circles: function (t, c) { var k = c ? 2.6 : 1, l = mix(t.bg, t.a2, 0.6); return [O(0, 0, 84 * k, l), O(0, 0, 52 * k, t.a1), O(960, 540, 58 * k, l), O(960, 540, 34 * k, t.a1)]; },
      t_slant: function (t, c) { var y = c ? 484 : 522, h = 540 - y, i, out = [B(0, y, 960, h, t.a1)]; for (i = 0; i < 4; i++) out.push(P([[700 + i * 62, y], [730 + i * 62, y], [730 + i * 62 - h * 0.6, 540], [700 + i * 62 - h * 0.6, 540]], i % 2 ? t.a3 : t.a2)); return out; },
      t_frame: function (t, c) { var m = c ? 22 : 12, s = c ? 34 : 18, out = [D.S(D.poly([[m, m], [960 - m, m], [960 - m, 540 - m], [m, 540 - m]], true), t.a1, c ? 4 : 2.5, 1, 1)]; [[m, m], [960 - m - s, m], [m, 540 - m - s], [960 - m - s, 540 - m - s]].forEach(function (q) { out.push(B(q[0], q[1], s, s, c ? t.a2 : t.a1)); }); return out; },
      t_rules: function (t, c) { return c ? [B(0, 0, 44, 540, t.a1), B(52, 0, 5, 540, t.a2), B(100, 500, 816, 3, t.a2)] : [B(0, 0, 960, 9, t.a1), B(0, 13, 960, 3, t.a2), B(44, 524, 872, 2, t.a2)]; },
      t_dots: function (t, c) { var d = '', i, j, n = c ? 9 : 4; for (i = 0; i < n; i++) for (j = 0; j < (c ? 5 : 3); j++) d += D.ell(942 - i * 20, 20 + j * 20, 3.4); return [D.F(d, t.a2, 1, 1), B(0, c ? 510 : 528, 960, c ? 30 : 12, t.a1)]; },
      t_tabs: function (t, c) { var y = c ? 490 : 526, h = 540 - y; return [B(0, y, 480, h, t.a1), B(480, y, 288, h, t.a2), B(768, y, 192, h, t.a3)]; }
    };
    Object.keys(ART).forEach(function (k) { PRO.addArt(k, [k, ART[k]]); });
    // [id, name, bg, title, body, a1, a2, a3, card, title font, body font, art], look of the heading: 0 middle + line, 1 coloured band, 2 left + bar
    [[['tidy_blue', 'Ko\'k shablon', '#FFFFFF', '#17365D', '#1F2937', '#2F5597', '#9DC3E6', '#F4B183', '#EAF1FA', 'Arial', 'Arial', 't_strips'], 1],
      [['tidy_green', 'Yashil shablon', '#FBFEF8', '#23491D', '#26331F', '#3F7D32', '#A9D18E', '#FFD966', '#EAF4E2', 'Trebuchet MS', 'Arial', 't_hills'], 0],
      [['tidy_red', 'Qizil shablon', '#FFFFFF', '#6B1414', '#2B2323', '#B3261E', '#F2A29B', '#7F7F7F', '#FBECEA', 'Arial', 'Arial', 't_corner'], 2],
      [['tidy_teal', 'Feruza shablon', '#F6FCFC', '#0B4A50', '#1D3437', '#137C84', '#8FD0D3', '#F2B84B', '#E0F2F2', 'Trebuchet MS', 'Arial', 't_side'], 0],
      [['tidy_violet', 'Binafsha shablon', '#FDFBFF', '#40206B', '#2C2438', '#6B3FA0', '#C9B3E6', '#F2B84B', '#F0E9F9', 'Trebuchet MS', 'Arial', 't_circles'], 0],
      [['tidy_orange', 'Sariq shablon', '#FFFDF7', '#5F3205', '#332A1E', '#B45309', '#F6C466', '#FBE3B0', '#FDF1DC', 'Arial', 'Arial', 't_slant'], 1],
      [['tidy_navy', 'Rasmiy shablon', '#FFFFFF', '#14213D', '#222B3A', '#1F3A68', '#C9A24B', '#8A9BB8', '#EDF1F7', 'Georgia', 'Georgia', 't_frame'], 0],
      [['tidy_brown', 'Tarix shabloni', '#FBF5EA', '#4A2C17', '#3B2A1E', '#8A4B24', '#D2A679', '#6B7F5E', '#F3E6D2', 'Georgia', 'Georgia', 't_rules'], 2],
      [['tidy_dark', 'To\'q shablon', '#1F2A3A', '#FFFFFF', '#E5EAF1', '#F2B84B', '#6FA8DC', '#8FD19E', '#2C3A4F', 'Arial', 'Arial', 't_dots'], 0],
      [['tidy_pink', 'Pushti shablon', '#FFFBFD', '#6A1540', '#35242D', '#B0316B', '#F3A6C6', '#8CC7D0', '#FBE8F0', 'Trebuchet MS', 'Arial', 't_tabs'], 1]
    ].slice().reverse().forEach(function (q) { PRO.addTheme(q[0], 0, null, q[1]); });
  }

  /* ---------------------------------------------------------------- 2) the slides */
  function line(e) {
    if (e && typeof e === 'object') { var a = String(e.title || '').trim(), b = String(e.text || '').trim(); return a && b ? a + ' — ' + b : a || b; }
    return String(e == null ? '' : e).trim();
  }
  function clean(s) { return s.replace(/^(?:[•\-–*]|\d{1,2}[.)])\s+/, ''); }
  function rowsOf(o, max) { return (Array.isArray(o.items) ? o.items : []).map(line).map(clean).filter(Boolean).slice(0, max || 9); }
  function textOf(o, max) {
    if (!Array.isArray(o.items)) return String(o.text || '').trim();
    return rowsOf(o, max).map(function (t, i) { return (o.numbered ? (i + 1) + '. ' : '• ') + t; }).join('\n');
  }
  /** colours, fonts, look. A plain page has the roles title / body, a coloured one hand_title / hand_body (js/51 readable()) */
  function lookOf(o, S0) {
    if (o.plain) return { plain: true, look: -1, ink: INK, body: INK, ft: 'Arial', fb: 'Arial', rt: 'title', rb: 'body' };
    var id = KIT.styleKey(o.style) || KIT.style, t = TH && TH.THEMES[id];
    return { look: t && t.tpl != null ? t.tpl : 0, ink: S0.ink, body: S0.muted || S0.ink, ft: S0.fontTitle, fb: S0.fontBody, rt: 'hand_title', rb: 'hand_body', S: S0 };
  }
  // the heading: {out: parts, y: where the content starts}
  function head(o, L) {
    var s = o.title || 'Slayd sarlavhasi', q = { fontFamily: L.ft, fontWeight: 'bold', fill: L.ink, textAlign: 'center', lineHeight: 1.1, role: L.rt, minFs: 24 }, t;
    if (L.look === 1) {
      t = T(s, X, 18, W, 84, 36, Object.assign(q, { fill: L.S.onAccent }));
      var h = Math.max(78, t.height + 34); t.top = (h - t.height) / 2;
      return { out: [R(0, 0, 960, h, { fill: L.S.accent, role: 'accent' }), t], y: h + 22 };
    }
    if (L.look === 2) {
      t = T(s, X + 24, 30, W - 100, 84, 36, Object.assign(q, { textAlign: 'left' }));
      return { out: [R(X, 28, 9, t.height + 4, { fill: L.S.accent, role: 'accent' }), t], y: 30 + t.height + 24 };
    }
    t = T(s, X, 24, W, 88, 38, q);
    if (L.plain) return { out: [t], y: Math.max(96, t.top + t.height + 16) };
    return { out: [t, R(430, t.top + t.height + 8, 100, 5, { fill: L.S.accent, role: 'accent' })], y: Math.max(98, t.top + t.height + 32) };
  }
  // the biggest letters that fit, but not giant ones: a page a person would write
  function body(s, x, y, w, h, max, L) { return s ? T(s, x, y, w, h, max, { fontFamily: L.fb, fill: L.body, lineHeight: 1.28, role: L.rb, minFs: 14 }) : null; }

  KIT.addItem('hand_cover', 'cards', 'Oddiy muqova', [960, 540], function (o, S0) {
    var L = lookOf(o, S0), out = [], left = L.look === 2, x = left ? 116 : 110, w = left ? 640 : 740, band = L.look === 1;
    var t = T(o.title || 'Mavzu', x, 120, w, 200, 56, { fontFamily: L.ft, fontWeight: 'bold', fill: band ? L.S.onAccent : L.ink, textAlign: left ? 'left' : 'center', valign: 'middle', lineHeight: 1.12, role: L.rt, minFs: 32 }), y = t.top + t.height;
    if (band) { out.push(R(0, t.top - 34, 960, t.height + 68, { fill: L.S.accent, role: 'accent' })); y += 34; }
    out.push(t);
    if (L.look === 0) { out.push(R(400, y + 14, 160, 6, { fill: L.S.accent, role: 'accent' })); y += 20; }
    if (left) { out.push(R(x, y + 14, 140, 6, { fill: L.S.accent, role: 'accent' })); y += 20; }
    if (o.text) out.push(T(o.text, x, y + 18, w, 62, 26, { fontFamily: L.fb, fill: L.body, textAlign: left ? 'left' : 'center', role: L.rb, minFs: 16 }));
    if (o.author) out.push(T(o.author, left ? x : 440, Math.max(406, y + 88), left ? 560 : 440, 62, 22, { fontFamily: L.fb, fill: L.body, textAlign: left ? 'left' : 'right', role: L.rb, minFs: 14 }));
    return out;
  });
  KIT.addItem('hand_text', 'cards', 'Oddiy matn', [960, 540], function (o, S0) {
    var L = lookOf(o, S0), H = head(o, L), y = H.y, b, rows = rowsOf(o, 8);
    if (o.numbered && !L.plain && rows.length > 1) {      // a plan or steps: a coloured circle with the number at each row
      var h = BOTTOM - y, rh = Math.min(72, h / rows.length), d = Math.min(42, rh - 8), fs = 28, made;
      for (; fs >= 14; fs--) { made = rows.map(function (s) { return T(s, 0, 0, W - d - 22, 400, fs, { fontFamily: L.fb, fill: L.body, lineHeight: 1.16, role: L.rb, minFs: fs }); }); if (made.every(function (m) { return m.height <= rh - 4; })) break; }
      var y0 = y + Math.max(0, Math.min(30, (h - rh * rows.length) / 2));
      made.forEach(function (m, i) {
        var cy = y0 + rh * (i + 0.5);
        H.out.push(C(X, cy - d / 2, d, { fill: S0.accent, role: 'dot' }));
        H.out.push(T(String(i + 1), X, cy - d / 2, d, d, 20, { fontFamily: L.ft, fontWeight: 'bold', fill: S0.onAccent, textAlign: 'center', valign: 'middle', role: 'number', minFs: 12 }));
        m.left = X + d + 20; m.top = cy - m.height / 2; H.out.push(m);
      });
      return H.out;
    }
    b = body(textOf(o), X, y, W, BOTTOM - y, L.plain ? 30 : 28, L);
    return b ? H.out.concat([b]) : H.out;
  });
  // 2, 3 or 4 texts, each with its own heading: 2 = left / right, 3 = three columns, 4 = two rows. One letter size for all.
  KIT.addItem('hand_blocks', 'cards', 'Oddiy matn: 2–4 joyda', [960, 540], function (o, S0) {
    var L = lookOf(o, S0), H = head(o, L), y0 = H.y, card = !L.plain, gx = card ? 24 : 36, gy = card ? 20 : 18, p = card ? 16 : 0;
    var a = (Array.isArray(o.items) ? o.items : []).map(function (e) { return e && typeof e === 'object' ? { title: String(e.title || '').trim(), text: textOf(e, 6) } : { title: '', text: String(e || '').trim() }; })
      .filter(function (e) { return e.title || e.text; }).slice(0, 4);
    if (!a.length) a = [{ title: 'Birinchi', text: 'Matn shu yerda.' }, { title: 'Ikkinchi', text: 'Matn shu yerda.' }];
    var cols = a.length === 4 ? 2 : a.length, rows = Math.ceil(a.length / cols), w = (W - gx * (cols - 1)) / cols, h = (BOTTOM - y0 - gy * (rows - 1)) / rows;
    var top = card && L.look !== 1, tint = card && !top;   // a coloured top, or (under a coloured title band) a coloured edge at the left
    function build(fs) {
      var heads = a.map(function (e) { return e.title ? T(e.title, 0, 0, w - 2 * p, h * 0.45, Math.min(fs + (card ? 1 : 3), 30), { fontFamily: L.ft, fontWeight: 'bold', fill: top ? S0.onAccent : tint ? S0.accent : L.ink, textAlign: tint ? 'left' : 'center', lineHeight: 1.12, role: L.rt, minFs: 14 }) : null; });
      var list = [], ok = true;
      a.forEach(function (e, i) {
        var r = Math.floor(i / cols), hh = Math.max.apply(null, heads.slice(r * cols, r * cols + cols).map(function (x) { return x ? x.height + (top ? 14 : card ? 10 : 6) : 0; }));
        var x = X + (i % cols) * (w + gx), y = y0 + r * (h + gy);
        if (card) {
          list.push(R(x, y, w, h, { fill: S0.card, stroke: S0.border, strokeWidth: 1, role: 'frame' }));
          if (top && hh) list.push(R(x, y, w, hh, { fill: S0.accent, role: 'accent' }));
          if (tint) { list.push(R(x, y, 7, h, { fill: S0.accent, role: 'accent' })); }
        }
        var ht = y + (top ? (hh - (heads[i] ? heads[i].height : 0)) / 2 : tint ? 12 : 0);
        if (heads[i]) { heads[i].left = x + p + (tint ? 6 : 0); heads[i].top = ht; heads[i].width -= tint ? 6 : 0; list.push(heads[i]); }
        var by = y + hh + (card ? 12 : 0), b = body(e.text, x + p + (tint ? 6 : 0), by, w - 2 * p - (tint ? 6 : 0), y + h - by - (card ? 16 : 0), fs, L);   // js/23 flowText keeps 14 free
        if (b) { if (b.fontSize < fs || b.height > y + h - by - (card ? 15 : 0)) ok = false; list.push(b); }
      });
      return { ok: ok, list: list };
    }
    var fs = card ? 26 : 28, r = build(fs);
    while (!r.ok && fs > 14) r = build(--fs);
    return H.out.concat(r.list);
  });
  KIT.addItem('hand_photo', 'cards', 'Oddiy matn va rasm', [960, 540], function (o, S0) {
    var src = PH && PH.srcOf ? PH.srcOf(o) : null, L = lookOf(o, S0), H = head(o, L), y = H.y, h = BOTTOM - y, left = o.side === 'left', max = L.plain ? 30 : 26, b;
    if (!src) { b = body(textOf(o), X, y, W, h, max, L); return b ? H.out.concat([b]) : H.out; }
    var pic = { type: 'image', src: src, left: left ? X : 552, top: y + 4, width: 364, height: Math.min(380, h - 4), fit: PH.whole(o) ? 'contain' : 'cover', focus: o.focus, ssRole: 'image' };
    if (o.imageNumber) pic.imageNumber = +o.imageNumber;
    b = body(textOf(o), left ? 432 : X, y, 484, h, max, L);
    return H.out.concat(b ? [b, pic] : [pic]);
  });
})();
