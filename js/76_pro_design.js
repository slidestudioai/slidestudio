/* js/76_pro_design.js (v130) — «PRO» designs: background ART + matching cards, like a Canva deck.
 *
 *  - 16 themes. Each has one accent colour, a big title font and ONE vector artwork that fits a topic (neural network,
 *    circuit, leaves, molecules, globe, girih ornament ...). On the COVER the art is bright and stands on the right
 *    (no photo is needed there), on the other slides the same art is very faint and covers the background.
 *  - The art is drawn by the code below: no picture files, no licences, 1-9 KB per slide, sharp at any size, and it
 *    stays an editable shape in PowerPoint (custGeom).
 *  - Every theme is also a card style with the same id, so {"type":"kit","style":"neural"} cards match the theme.
 *  - New blocks: header, feature_card, timeline, pyramid, big_stat. The code computes their places, not the AI.
 */
(function () {
  'use strict';
  var TH = window.SS_THEMES, KIT = window.SS_KIT;
  if (!TH || !KIT || window.SS_PRO) return;
  var SW = 960, SH = 540;

  /* ---------------------------------------------------------------- 1) drawing helpers (absolute slide pixels) */
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function n(v) { return Math.round(v * 10) / 10; }
  function M(x, y) { return 'M ' + n(x) + ' ' + n(y); }
  function L(x, y) { return ' L ' + n(x) + ' ' + n(y); }
  function poly(p, close) { return p.map(function (q, i) { return i ? L(q[0], q[1]) : M(q[0], q[1]); }).join('') + (close ? ' Z' : ''); }
  var K = 0.5523;
  function ell(x, y, a, b) {
    b = b == null ? a : b;
    var c = function (x1, y1, x2, y2, x3, y3) { return ' C ' + [x1, y1, x2, y2, x3, y3].map(n).join(' '); };
    return M(x + a, y) + c(x + a, y + b * K, x + a * K, y + b, x, y + b) + c(x - a * K, y + b, x - a, y + b * K, x - a, y) +
      c(x - a, y - b * K, x - a * K, y - b, x, y - b) + c(x + a * K, y - b, x + a, y - b * K, x + a, y) + ' Z';
  }
  function smooth(p) {                                   // a soft curve through the points
    var d = M(p[0][0], p[0][1]);
    for (var i = 0; i < p.length - 1; i++) {
      var a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c;
      d += ' C ' + [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, c[0], c[1]].map(n).join(' ');
    }
    return d;
  }
  function regular(x, y, r, k, rot) {
    var p = [];
    for (var i = 0; i < k; i++) { var t = (rot || 0) + i * 2 * Math.PI / k; p.push([x + r * Math.cos(t), y + r * Math.sin(t)]); }
    return p;
  }
  // one layer: stroke (s) or fill (f), its strength on the cover (hi) and on the other slides (lo)
  function S(d, col, w, hi, lo) { return { d: d, stroke: col, sw: w, hi: hi, lo: lo }; }
  function F(d, col, hi, lo) { return { d: d, fill: col, hi: hi, lo: lo }; }

  /* ---------------------------------------------------------------- 2) the artworks: art(T, cover) -> layers */
  var ART = {
    network: ['Neyron tarmoq', function (T, cover) {
      var r = rng(11), P = [], i, j, cx = cover ? 745 : 700, cy = 270, R = cover ? 215 : 300;
      for (i = 0; i < 34; i++) { var a = i * 2.39996, q = R * Math.sqrt((i + 0.6) / 34); P.push([cx + q * Math.cos(a) + (r() - 0.5) * 34, cy + q * Math.sin(a) * 0.98 + (r() - 0.5) * 34]); }
      var thin = '', bold = '', dots = '', halo = '';
      for (i = 0; i < P.length; i++) for (j = i + 1; j < P.length; j++) {
        var d = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]);
        if (d < R * 0.38) { if ((i + j) % 4) thin += M(P[i][0], P[i][1]) + L(P[j][0], P[j][1]); else bold += M(P[i][0], P[i][1]) + L(P[j][0], P[j][1]); }
      }
      P.forEach(function (p, k) { dots += ell(p[0], p[1], k % 5 ? 4 : 7.5); if (k % 5 === 0) halo += ell(p[0], p[1], 17); });
      return [S(thin, T.a1, 1, 0.42, 0.1), S(bold, T.a1, 2, 0.6, 0.12), F(halo, T.a1, 0.16, 0.05), F(dots, T.a1, 0.95, 0.16)];
    }],
    circuit_board: ['Mikrochip', function (T, cover) {
      var x = cover ? 765 : 740, y = 270, d1 = '', d2 = '', dots = '', i, s = 74;
      for (i = -4; i <= 4; i++) {
        var o = i * 15, k = Math.abs(i), len = 58 + (4 - k) * 30, bend = i * 24;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (v, vi) {
          var h = v[0] !== 0, p0 = h ? [x + v[0] * s, y + o] : [x + o, y + v[1] * s];
          var p1 = h ? [p0[0] + v[0] * len * 0.5, p0[1]] : [p0[0], p0[1] + v[1] * len * 0.5];
          var p2 = h ? [p1[0] + v[0] * Math.abs(bend) * 0.8, p1[1] + bend] : [p1[0] + bend, p1[1] + v[1] * Math.abs(bend) * 0.5];
          var e = h ? [p2[0] + v[0] * (26 + (k % 3) * 22), p2[1]] : [p2[0], p2[1] + v[1] * (10 + (k % 3) * 14)];
          var str = poly([p0, p1, p2, e]);
          if ((i + vi) % 3) d1 += str; else d2 += str;
          dots += ell(e[0], e[1], 4.5);
        });
      }
      var chip = poly([[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]], true), core = poly([[x - 40, y - 40], [x + 40, y - 40], [x + 40, y + 40], [x - 40, y + 40]], true);
      return [S(d1, T.a1, 2, 0.6, 0.12), S(d2, T.a2, 2, 0.75, 0.14), F(dots, T.a2, 0.9, 0.16), F(chip, T.a1, 0.14, 0.03), S(chip, T.a1, 3, 0.95, 0.14), S(core, T.a2, 2, 0.8, 0.12), F(core, T.a2, 0.2, 0.03)];
    }],
    aurora: ['Mavjlar', function (T, cover) {
      var a = '', b = '', i, k;
      for (i = 0; i < 26; i++) {
        var p = [];
        for (k = 0; k <= 7; k++) { var u = k / 7; p.push([(cover ? 470 : -20) + u * (cover ? 520 : 1000), 300 + Math.sin(u * 5.2 + i * 0.075) * (46 + i * 6.5) + (i - 13) * 6 * (u + 0.25)]); }
        if (i % 2) a += smooth(p); else b += smooth(p);
      }
      return [S(a, T.a1, 1.4, 0.6, 0.1), S(b, T.a2, 1.4, 0.6, 0.1)];
    }],
    topo: ['Relyef', function (T, cover) {
      var d = ['', ''], k, i;
      [[cover ? 790 : 740, 230, cover ? 10 : 12, 0.4], [470, 560, 8, 2.1], [70, 40, 6, 4.2]].forEach(function (c, ci) {
        if (cover && ci) return;
        for (k = 1; k <= c[2]; k++) {
          var p = [];
          for (i = 0; i <= 14; i++) { var t = i / 14 * 2 * Math.PI, q = k * 25 * (1 + 0.17 * Math.sin(3 * t + c[3]) + 0.1 * Math.sin(2 * t + c[3] * 2 + k * 0.16)); p.push([c[0] + q * Math.cos(t) * 1.12, c[1] + q * Math.sin(t) * 0.86]); }
          d[k % 4 ? 0 : 1] += smooth(p) + ' Z';
        }
      });
      return [S(d[0], T.a1, 1.2, 0.5, 0.13), S(d[1], T.a1, 2.4, 0.75, 0.16)];
    }],
    globe: ['Yer shari', function (T, cover) {
      var x = 730, y = 270, R = cover ? 205 : 285, g = ell(x, y, R), i, arcs = '', dots = '';
      [0.26, 0.52, 0.78].forEach(function (f) { g += ell(x, y, R * f, R); });
      g += M(x, y - R) + L(x, y + R) + M(x - R, y) + L(x + R, y);
      [0.35, 0.68].forEach(function (f) { var w = R * Math.sqrt(1 - f * f); [1, -1].forEach(function (s) { g += M(x - w, y + s * f * R) + ' Q ' + [x, y + s * f * R * 1.22, x + w, y + s * f * R].map(n).join(' '); }); });
      var C = [[-0.55, -0.3], [0.1, -0.5], [0.6, -0.12], [0.28, 0.42], [-0.35, 0.36], [-0.05, 0.05]].map(function (c) { return [x + c[0] * R, y + c[1] * R]; });
      for (i = 0; i < C.length; i++) {
        var b = C[(i + 2) % C.length], a = C[i];
        arcs += M(a[0], a[1]) + ' Q ' + [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - R * 0.36, b[0], b[1]].map(n).join(' ');
        dots += ell(a[0], a[1], 5.5);
      }
      return [F(ell(x, y, R), T.a2, 0.1, 0.03), S(g, T.a2, 1.2, 0.55, 0.11), S(arcs, T.a1, 2, 0.85, 0.14), F(dots, T.a1, 1, 0.18)];
    }],
    leaves: ['Barglar', function (T, cover) {
      var a = '', b = '', v = '';
      function leaf(x, y, len, ang, w) {
        var c = Math.cos(ang), s = Math.sin(ang), at = function (u, o) { return [x + c * len * u - s * o, y + s * len * u + c * o]; };
        var e = at(1, 0), p1 = at(0.3, w), p2 = at(0.75, w * 0.85), p3 = at(0.75, -w * 0.85), p4 = at(0.3, -w);
        v += M(x, y) + L(at(0.86, 0)[0], at(0.86, 0)[1]);
        return M(x, y) + ' C ' + [p1[0], p1[1], p2[0], p2[1], e[0], e[1]].map(n).join(' ') + ' C ' + [p3[0], p3[1], p4[0], p4[1], x, y].map(n).join(' ') + ' Z';
      }
      function branch(x, y, len, ang, k, size) {
        var i, p = [];
        for (i = 0; i <= k; i++) { var u = i / k, t = ang + u * 0.55; x += Math.cos(t) * len / k; y += Math.sin(t) * len / k; p.push([x, y]); var z = size * (1 - u * 0.45); a += leaf(x, y, z, t - 0.95, z * 0.3); b += leaf(x, y, z, t + 0.95, z * 0.3); }
        v += smooth(p);
      }
      branch(960, 560, 470, -2.25, 7, 105); branch(985, 300, 300, -2.5, 5, 82);
      if (!cover) branch(-20, -10, 260, 0.5, 5, 70); else branch(700, 575, 260, -1.95, 5, 74);
      return [F(a, T.a1, 0.62, 0.09), F(b, T.a2, 0.6, 0.12), S(v, T.a1, 1.6, 0.7, 0.12)];
    }],
    molecule: ['Molekula', function (T, cover) {
      var R = 52, w = R * Math.sqrt(3), H = '', inner = '', dots = '';
      [[0, 0], [1, 0], [0.5, 1], [1.5, 1], [-0.5, 1], [1, 2], [0, 2], [2, 0]].forEach(function (c, i) {
        var x = 668 + c[0] * w, y = 150 + c[1] * R * 1.5, p = regular(x, y, R, 6, Math.PI / 6);
        H += poly(p, true);
        if (i % 2 === 0) inner += poly(regular(x, y, R * 0.7, 6, Math.PI / 6), true);
        dots += ell(p[i % 6][0], p[i % 6][1], i % 3 ? 7 : 11);
      });
      var tail = poly([[668 - w / 2, 150 - 26], [590, 88], [560, 118]]) + poly([[668 + w * 2.5, 176], [918, 214], [918, 262]]) + poly([[668 + w * 0.5, 358], [713, 420], [668, 462]]);
      dots += ell(560, 118, 12) + ell(918, 262, 12) + ell(668, 462, 12) + ell(590, 88, 6);
      if (!cover) { H += poly(regular(90, 470, 70, 6, Math.PI / 6), true) + poly(regular(211, 470, 70, 6, Math.PI / 6), true); }
      return [S(H + tail, T.a1, 3, 0.7, 0.13), S(inner, T.a2, 2, 0.7, 0.12), F(dots, T.a1, 0.9, 0.15)];
    }],
    market: ['O\'sish grafigi', function (T, cover) {
      var r = rng(5), bars = '', grid = '', p = [], dots = '', i, x0 = cover ? 520 : 40, w = cover ? 440 : 900, k = cover ? 9 : 16;
      for (i = 0; i < k; i++) {
        var h = 60 + 270 * Math.pow((i + 1) / k, 1.25) + (r() - 0.5) * 50, x = x0 + i * w / k;
        bars += poly([[x, 540], [x, 540 - h], [x + w / k * 0.62, 540 - h], [x + w / k * 0.62, 540]], true);
        p.push([x + w / k * 0.31, 540 - h - 58 - r() * 26]);
      }
      for (i = 0; i < 5; i++) grid += M(x0, 120 + i * 88) + L(960, 120 + i * 88);
      p.forEach(function (q) { dots += ell(q[0], q[1], 5.5); });
      return [S(grid, T.a1, 1, 0.16, 0.05), F(bars, T.a1, 0.26, 0.05), S(smooth(p), T.a2, 4, 0.95, 0.09), F(dots, T.a2, 1, 0.1)];
    }],
    sunrise: ['Tong', function (T, cover) {
      var a = '', x = cover ? 780 : 800, y = 540, i, rays = '', z = cover ? 0.72 : 1;
      for (i = 0; i < 5; i++) a += ell(x, y, (200 + i * 44) * z);
      for (i = 0; i <= 14; i++) { var t = Math.PI + i * Math.PI / 14; rays += M(x + 398 * z * Math.cos(t), y + 398 * z * Math.sin(t)) + L(x + (i % 2 ? 430 : 456) * z * Math.cos(t), y + (i % 2 ? 430 : 456) * z * Math.sin(t)); }
      return [F(ell(x, y, 332 * z), T.a2, 0.22, 0.07), F(ell(x, y, 244 * z), T.a2, 0.45, 0.09), F(ell(x, y, 160 * z), T.a1, 0.95, 0.12), S(a, T.a1, 1.4, 0.35, 0.08), S(rays, T.a1, 4, 0.8, 0.12)];
    }],
    deco: ['Art-deko', function (T, cover) {
      var d = '', e = '', i, j;
      for (j = 0; j < 7; j++) for (i = 0; i < 8; i++) {
        var x = (cover ? 520 : 0) + i * (cover ? 64 : 128) + (j % 2 ? (cover ? 32 : 64) : 0), y = j * (cover ? 92 : 92) + 40, R = cover ? 32 : 64;
        [1, 0.74, 0.48].forEach(function (f, k) { var q = R * f, s = M(x - q, y) + ' C ' + [x - q, y - q * K * 2.2, x - q * K, y - q * 1.7, x, y - q * 1.7, x + q * K, y - q * 1.7, x + q, y - q * K * 2.2, x + q, y].map(n).join(' ').replace(/(\S+ \S+ \S+ \S+ \S+ \S+) /, '$1 C '); if (k) e += s; else d += s; });
      }
      return [S(d, T.a1, 1.8, 0.7, 0.1), S(e, T.a1, 1, 0.45, 0.07)];
    }],
    blueprint: ['Chizma', function (T, cover) {
      var g = '', G = '', i, d = '', c = '';
      for (i = 0; i <= 32; i++) (i % 4 ? function (s) { g += s; } : function (s) { G += s; })(M(i * 30, 0) + L(i * 30, 540));
      for (i = 0; i <= 18; i++) (i % 4 ? function (s) { g += s; } : function (s) { G += s; })(M(0, i * 30) + L(960, i * 30));
      var x = 735, y = 270;
      d += ell(x, y, 150) + ell(x, y, 105) + ell(x, y, 38) + poly(regular(x, y, 150, 6, 0), true);
      for (i = 0; i < 6; i++) { var t = i * Math.PI / 3; d += ell(x + 105 * Math.cos(t), y + 105 * Math.sin(t), 15); }
      c += M(x - 200, y) + L(x + 200, y) + M(x, y - 200) + L(x, y + 200) + M(x - 150, y + 182) + L(x + 150, y + 182) + M(x - 150, y + 172) + L(x - 150, y + 192) + M(x + 150, y + 172) + L(x + 150, y + 192);
      return [S(g, T.title, 0.6, 0.13, 0.05), S(G, T.title, 1, 0.2, 0.07), S(d, T.title, 2.2, 0.85, 0.1), S(c, T.a1, 1.6, 0.95, 0.12)];
    }],
    girih: ['Milliy naqsh', function (T, cover) {
      var a = '', b = '', f = '', i, j, s = cover ? 118 : 160, R = s * 0.5;
      for (j = 0; j < (cover ? 5 : 4); j++) for (i = 0; i < (cover ? 4 : 6); i++) {
        var x = (cover ? 545 : 80) + i * s, y = (cover ? 34 : 30) + j * s, p = [], k;
        for (k = 0; k < 16; k++) { var t = k * Math.PI / 8, q = k % 2 ? R * 0.765 : R; p.push([x + q * Math.cos(t), y + q * Math.sin(t)]); }
        a += poly(p, true);
        b += poly(regular(x, y, R * 0.52, 8, Math.PI / 8), true);
        f += poly(regular(x, y, R * 0.26, 4, 0), true) + poly(regular(x, y, R * 0.26, 4, Math.PI / 4), true) + poly(regular(x + s / 2, y + s / 2, R * 0.3, 4, 0), true);
      }
      return [F(a, T.a1, 0.12, 0.035), S(a, T.a1, 2, 0.8, 0.09), S(b, T.a2, 1.6, 0.85, 0.08), F(f, T.a2, 0.85, 0.09)];
    }],
    orbit: ['Orbita', function (T, cover) {
      var r = rng(3), st = '', i, x = 740, y = 270, o = '', pl = '';
      for (i = 0; i < 60; i++) st += ell(r() * 960, r() * 540, 0.8 + r() * 1.4);
      [92, 138, 186, 236].forEach(function (R, k) { o += ell(x, y, R, R * 0.92); var t = [0.6, 2.5, 4.1, 5.4][k]; pl += ell(x + R * Math.cos(t), y + R * 0.92 * Math.sin(t), [7, 11, 16, 9][k]); });
      return [F(st, T.title, 0.7, 0.3), S(o, T.a1, 1.4, 0.5, 0.12), F(ell(x, y, 74), T.a1, 0.16, 0.04), F(ell(x, y, 46), T.a1, 0.95, 0.1), F(pl, T.a2, 1, 0.18)];
    }],
    books: ['Sahifalar', function (T, cover) {
      var a = '', b = '', i, x = 735, y = 385;
      for (i = 0; i < 9; i++) {
        var h = 40 + i * 22, w = 205 - i * 4;
        [1, -1].forEach(function (s) { var d = M(x, y) + ' C ' + [x + s * w * 0.25, y - h * 0.9, x + s * w * 0.7, y - h * 1.05, x + s * w, y - h * 0.72].map(n).join(' '); if (i % 3) a += d; else b += d; });
      }
      var cover2 = M(x, y + 26) + ' C ' + [x + 60, y - 4, x + 150, y - 4, x + 222, y + 10].map(n).join(' ') + L(x + 205, y - 29) + M(x, y + 26) + ' C ' + [x - 60, y - 4, x - 150, y - 4, x - 222, y + 10].map(n).join(' ') + L(x - 205, y - 29) + M(x, y) + L(x, y + 26);
      return [S(a, T.a1, 1.4, 0.6, 0.12), S(b, T.a2, 2.4, 0.8, 0.13), S(cover2, T.a1, 3, 0.85, 0.12)];
    }],
    skyline: ['Shahar', function (T, cover) {
      var r = rng(21), back = '', front = '', win = '', x = cover ? 470 : 0, i;
      for (i = x; i < 960; i += 46) { var h = 150 + r() * 210; back += poly([[i, 540], [i, 540 - h], [i + 40, 540 - h], [i + 40, 540]], true); }
      for (i = x + 18; i < 960; i += 74) {
        var H = 90 + r() * 190, w = 56, u, v2;
        front += poly([[i, 540], [i, 540 - H], [i + w, 540 - H], [i + w, 540]], true);
        for (u = 0; u < 3; u++) for (v2 = 0; v2 < Math.floor(H / 30) - 1; v2++) if (r() > 0.45) { var wx = i + 9 + u * 15, wy = 540 - H + 14 + v2 * 28; win += poly([[wx, wy], [wx + 8, wy], [wx + 8, wy + 12], [wx, wy + 12]], true); }
      }
      return [F(back, T.a1, 0.22, 0.05), F(front, T.a1, 0.5, 0.06), F(win, T.a2, 0.95, 0.12)];
    }],
    shapes: ['Geometriya', function (T, cover) {
      var a = '', b = '', c = '', u = 108, x0 = cover ? 528 : 636, i, j;
      for (j = 0; j < 5; j++) for (i = 0; i < (cover ? 4 : 3); i++) {
        var x = x0 + i * u, y = j * u, k = (i * 3 + j * 2) % 5, q = u;
        if (k === 0) a += M(x, y) + ' C ' + [x + q * K, y, x + q, y + q - q * K, x + q, y + q].map(n).join(' ') + L(x, y + q) + ' Z';
        else if (k === 1) b += ell(x + q / 2, y + q / 2, q / 2);
        else if (k === 2) c += poly([[x, y], [x + q, y], [x, y + q]], true);
        else if (k === 3) a += M(x + q, y) + ' C ' + [x + q - q * K, y, x, y + q - q * K, x, y + q].map(n).join(' ') + L(x + q, y + q) + ' Z';
        else b += poly([[x + q / 2, y], [x + q, y + q / 2], [x + q / 2, y + q], [x, y + q / 2]], true);
      }
      return [F(a, T.a1, 0.95, 0.06), F(b, T.a2, 0.95, 0.08), F(c, T.a3, 0.95, 0.08)];
    }]
  };
  function addArt(k, a) {
    ART[k] = a;
    TH.DECOR['art_' + k] = { label: ART[k][0], build: function (T, cover) {
      return ART[k][1](T, !!cover).map(function (y) { return { d: y.d, fill: y.fill || '', stroke: y.stroke || null, strokeWidth: y.sw || 0, opacity: cover ? y.hi : y.lo }; });
    } };
  }
  Object.keys(ART).forEach(function (k) { addArt(k, ART[k]); });

  /* ---------------------------------------------------------------- 3) themes: id, name, bg, title, body, a1, a2, a3, card, title font, body font, art */
  var PRO = [
    ['neural', 'Neyron', '#14181F', '#FFFFFF', '#B8C2D0', '#22E0C8', '#2B8CFF', '#A78BFA', '#101A2C', 'Montserrat', 'Inter', 'network'],
    ['chip', 'Mikrochip', '#0A1124', '#F4F8FF', '#B3C0DA', '#5B9BFF', '#35E0F0', '#FBBF24', '#132043', 'Space Grotesk', 'DM Sans', 'circuit_board'],
    ['aurora', 'Shimol yog\'dusi', '#150E28', '#FFFFFF', '#CFC5E6', '#C48BFF', '#FF7EB6', '#7DD3FC', '#221840', 'Poppins', 'Inter', 'aurora'],
    ['terrain', 'Relyef', '#0F2019', '#F3FAF5', '#B9CFC2', '#86DE8A', '#F4C95D', '#7CC6FE', '#183126', 'Montserrat', 'Inter', 'topo'],
    ['world', 'Dunyo', '#0B1D33', '#FFFFFF', '#B9C9DD', '#FFB547', '#6FB1FF', '#5EEAD4', '#132C4B', 'Montserrat', 'Inter', 'globe'],
    ['botanic', 'Botanika', '#F5F8F1', '#1D3A29', '#48604F', '#2F7A4A', '#8CBF7A', '#D98E3B', '#FFFFFF', 'Lora', 'Inter', 'leaves'],
    ['labor', 'Laboratoriya', '#F2F9FC', '#0A3047', '#3F6073', '#0B7FA3', '#3DBAC2', '#F08A4B', '#FFFFFF', 'Montserrat', 'Inter', 'molecule'],
    ['market', 'Moliya', '#F6F8FC', '#0B2145', '#475A78', '#1450C8', '#0FA37F', '#F59E0B', '#FFFFFF', 'Plus Jakarta Sans', 'Inter', 'market'],
    ['sunrise', 'Tong', '#FFF7EF', '#43200F', '#6E4A37', '#E4572E', '#FFB347', '#2A9D8F', '#FFFFFF', 'Poppins', 'DM Sans', 'sunrise'],
    ['deco', 'Art-deko', '#13110F', '#F8F2E4', '#D0C4AC', '#D4AF5A', '#A67C2D', '#E9D8A6', '#211D18', 'Playfair Display', 'Lora', 'deco'],
    ['blueprint', 'Chizma', '#0E3A70', '#FFFFFF', '#C7DAF2', '#FFD166', '#7CC4FF', '#FF9F80', '#154A8A', 'Montserrat', 'Inter', 'blueprint'],
    ['girih', 'Milliy naqsh', '#FBF7EF', '#12355B', '#4A5A6B', '#0F7C8C', '#C08A35', '#A63D40', '#FFFFFF', 'Playfair Display', 'Lora', 'girih'],
    ['orbit', 'Orbita', '#080B1A', '#FFFFFF', '#BDC6E6', '#8FA0FF', '#FF9E7A', '#7DF0D4', '#141A35', 'Montserrat', 'Inter', 'orbit'],
    ['library', 'Kutubxona', '#FAF5EC', '#2C1D14', '#5F4B3E', '#A8482A', '#C9962F', '#4F6D7A', '#FFFFFF', 'Playfair Display', 'Lora', 'books'],
    ['city', 'Shahar', '#101827', '#FFFFFF', '#BAC4D4', '#7C9CFF', '#FFCF5C', '#F472B6', '#1C2739', 'Plus Jakarta Sans', 'DM Sans', 'skyline'],
    ['bauhaus', 'Bauhaus', '#FBF6EA', '#1B1B1E', '#4A4A50', '#D7382E', '#1F5FAE', '#F2B21B', '#FFFFFF', 'Poppins', 'DM Sans', 'shapes']
  ];
  function lum(h) { var c = [1, 3, 5].map(function (i) { var v = parseInt(String(h).slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  function mix(a, b, t) { return '#' + [1, 3, 5].map(function (i) { var x = parseInt(a.slice(i, i + 2), 16), y = parseInt(b.slice(i, i + 2), 16); return ('0' + Math.round(x + (y - x) * t).toString(16)).slice(-2); }).join('').toUpperCase(); }
  var ids = [];
  /** tpl = 0..2 : a plain PowerPoint-like template (js/79), not one of the Pro designs; the number is the look of its heading */
  function addTheme(r, i, a, tpl) {
    var simple = tpl != null;
    if (!simple && PRO.indexOf(r) < 0) PRO.push(r);
    var dark = lum(r[2]) < 0.2;
    var T = { id: r[0], label: r[1], bg: r[2], title: r[3], body: r[4], a1: r[5], a2: r[6], a3: r[7], card: r[8], fontTitle: r[9], fontBody: r[10], decor: 'art_' + r[11], kit: r[0], pro: !simple };
    if (simple) T.tpl = tpl;
    TH.THEMES[T.id] = T; TH.ORDER.splice(ids.length, 0, T.id); if (!simple) ids.push(T.id);
    KIT.STYLES[T.id] = {
      label: T.label, hint: simple ? 'Shablon' : 'Pro', bg: T.bg, bgs: [T.bg, T.card, mix(T.bg, T.a1, 0.12), mix(T.bg, T.a2, 0.12)],
      card: T.card, ink: T.title, muted: T.body, onAccent: lum(T.a1) > 0.32 ? '#101418' : '#FFFFFF',
      accent: T.a1, accent2: T.a2, accent3: T.a3, bar: mix(T.card, T.a1, 0.16), highlight: mix(T.card, T.a1, 0.14), tag: mix(T.card, T.a1, 0.18),
      border: mix(T.card, T.title, dark ? 0.12 : 0.1), borderW: 1, radius: 10, pad: 22,
      shadow: dark ? null : { color: 'rgba(20,30,50,0.10)', blur: 18, offsetX: 0, offsetY: 6 }, stickerShadow: null,
      dots: [T.a1, T.a2, T.a3], dotStroke: null, fontTitle: T.fontTitle, fontBody: T.fontBody, stickerStroke: false
    };
  }
  PRO.slice().forEach(addTheme);

  /* ---------------------------------------------------------------- 4) new blocks */
  var p = KIT.parts, T = p.T, R = p.R, C = p.C;
  function list(o, def) {
    var a = Array.isArray(o.items) ? o.items : Array.isArray(o.levels) ? o.levels : Array.isArray(o.steps) ? o.steps : null;
    return a && a.length ? a : def;
  }
  function str(v) { return v == null ? '' : String(v); }

  // v131: every theme has its own «look» of the head and of the list — two decks never share one skeleton only because
  // they use the same blocks. «look»:0..3 on an element overrides it.
  function lookOf(o, n) {
    if (o.look != null && isFinite(+o.look)) return Math.abs(Math.round(+o.look)) % n;
    var i = ids.indexOf(KIT.styleKey(o.style) || KIT.style);
    return i < 0 ? 0 : i % n;
  }
  // small accent word + big title + page number: the same head on every content slide
  KIT.addItem('header', 'cards', 'Slayd sarlavhasi', [864, 96], function (o, S) {
    var out = [], y = o.top, right = o.number != null && o.number !== '' ? 60 : 0, look = lookOf(o, 4);
    if (look === 3 && !right) look = 1;
    if (look === 2) {                                    // the title first, a short thick stroke under it
      var h2 = o.height - (o.text || o.subtitle ? 40 : 16), t2 = T(o.title || 'Slayd sarlavhasi', o.left, y, o.width - right, h2, 36, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, lineHeight: 1.08, role: 'title', minFs: 22 });
      out.push(t2);
      if (o.text || o.subtitle) out.push(T(o.text || o.subtitle, o.left, t2.top + t2.height + 2, o.width - right, 24, 17, { fontFamily: S.fontBody, fill: S.muted, role: 'body', minFs: 13 }));
      out.push(R(o.left, Math.min(o.top + o.height - 5, t2.top + t2.height + (o.text || o.subtitle ? 30 : 8)), 64, 5, { fill: S.accent, rx: 2, role: 'accent' }));
      if (right) out.push(T(('0' + str(o.number)).slice(-2), o.left + o.width - 50, o.top, 50, 20, 13, { fontFamily: S.fontBody, fill: S.muted, textAlign: 'right', role: 'page' }));
      return out;
    }
    if (look === 1) { out.push(R(o.left, y + 2, 6, o.height - 12, { fill: S.accent, rx: 3, role: 'accent' })); o = Object.assign({}, o, { left: o.left + 24, width: o.width - 24 }); }
    if (look === 3) {                                    // the page number is a coloured square in front of the title
      out.push(R(o.left, y + 4, 60, 60, { fill: S.accent, rx: S.radius, role: 'accent' }));
      out.push(T(('0' + str(o.number)).slice(-2), o.left + 4, y + 4, 52, 60, 26, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.onAccent, textAlign: 'center', valign: 'middle', role: 'page' }));
      o = Object.assign({}, o, { left: o.left + 80, width: o.width - 80, number: null }); right = 0;
    }
    if (o.eyebrow || o.tag) { var e = T(str(o.eyebrow || o.tag).toUpperCase(), o.left, y, o.width - right, 20, 13, { fontFamily: S.fontBody, fontWeight: 'bold', fill: S.accent, role: 'eyebrow' }); e.charSpacing = 180; out.push(e); y += 24; }
    if (right) out.push(T(('0' + str(o.number)).slice(-2), o.left + o.width - 50, o.top, 50, 20, 13, { fontFamily: S.fontBody, fill: S.muted, textAlign: 'right', role: 'page' }));
    var h = o.top + o.height - y, sub = o.text || o.subtitle;
    out.push(T(o.title || 'Slayd sarlavhasi', o.left, y, o.width - right, sub ? h - 28 : h, 34, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, lineHeight: 1.08, role: 'title', minFs: 22 }));
    if (sub) out.push(T(sub, o.left, o.top + o.height - 25, o.width - right, 25, 18, { fontFamily: S.fontBody, fill: S.muted, role: 'body', minFs: 13 }));
    return out;
  });
  // v132: short text in a big card left half of it empty. The cards of one row get ONE bigger text size (all the same) and,
  // when they are the only thing on the slide, a height that fits the longest text.
  function cardNeed(o, S, fb) {
    var w = o.width - 2 * S.pad, t = T(o.title || '', 0, 0, w, 900, fb + 3, { fontFamily: S.fontTitle, fontWeight: 'bold', minFs: 8 }), b = T(o.text || '', 0, 0, w, 900, fb, { fontFamily: S.fontBody, lineHeight: 1.3, minFs: 8 });
    return { ok: t.fontSize === fb + 3 && b.fontSize === fb && t.height <= (fb + 3) * 1.36 * 2.1, h: S.pad * 2 + 14 + (o.icon ? 50 : 0) + t.height + b.height };
  }
  function fitCards(list) {
    if (!Array.isArray(list)) return list;
    var isC = function (e) { return e && e.type === 'kit' && e.item === 'feature_card' && e.title && e.text; }, rows = {}, n = 0;
    list.forEach(function (e) { if (isC(e)) { var k = [Math.round(+e.top || 0), Math.round(+e.height || 0), Math.round(+e.width || 0), e.style].join('|'); (rows[k] = rows[k] || []).push(e); n++; } });
    var ks = Object.keys(rows).filter(function (k) { return rows[k].length > 1 && +rows[k][0].height >= 160; });
    if (!ks.length) return list;
    var alone = ks.length === 1 && list.every(function (e) { return isC(e) ? rows[ks[0]].indexOf(e) >= 0 : e && e.type === 'kit' && e.item === 'header'; }), map = new Map();
    ks.forEach(function (k) {
      var r = rows[k], S = KIT.STYLES[KIT.styleKey(r[0].style) || KIT.style], H = +r[0].height, pick = 0, need = 0;
      for (var fb = 27; fb >= 18 && !pick; fb--) {
        var m = r.map(function (e) { return cardNeed(e, S, fb); });
        need = Math.max.apply(null, m.map(function (x) { return x.h; }));
        if (need <= H && m.every(function (x) { return x.ok; })) pick = fb;
      }
      if (!pick) return;
      var h = alone ? Math.min(H, Math.max(160, Math.ceil(need + 12))) : H;
      r.forEach(function (e) { map.set(e, Object.assign({}, e, { bodySize: pick, height: h, top: (+e.top || 0) + Math.round((H - h) / 3) })); });
    });
    return list.map(function (e) { return map.get(e) || e; });
  }
  KIT.addItem('feature_card', 'cards', 'Afzallik', [278, 220], function (o, S) {
    var q = S.pad, out = [R(o.left, o.top, o.width, o.height, { fill: S.card, rx: S.radius, stroke: S.border, strokeWidth: S.borderW, shadow: S.shadow, role: 'frame' }),
      R(o.left, o.top, o.width, 5, { fill: S.accent, rx: 2, role: 'accent' })], y = o.top + q + 4;
    if (o.icon) { out.push({ type: 'icon', icon: o.icon, left: o.left + q, top: y, width: 38, height: 38, fill: S.accent, ssRole: 'icon' }); y += 50; }
    var fb = +o.bodySize || 20, th = o.bodySize ? (fb + 3) * 2.9 : Math.min(58, (o.top + o.height - y - q) * 0.42);
    var t = T(o.title || 'Sarlavha', o.left + q, y, o.width - 2 * q, th, fb + 3, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, role: 'title', minFs: 15 });
    out.push(t); y = t.top + t.height + 10;
    out.push(T(o.text || 'Bir-ikki jumlalik aniq izoh.', o.left + q, y, o.width - 2 * q, o.top + o.height - q - y, fb, { fontFamily: S.fontBody, fill: S.muted, lineHeight: 1.3, role: 'body' }));
    return out;
  });
  KIT.addItem('timeline', 'cards', 'Vaqt chizig\'i', [864, 250], function (o, S) {
    var it = list(o, [{ year: '1991', text: 'Birinchi voqea' }, { year: '2005', text: 'Ikkinchi voqea' }, { year: '2016', text: 'Uchinchi voqea' }, { year: '2025', text: 'Bugungi holat' }]).slice(0, 6);
    var k = it.length, gap = 22, w = (o.width - gap * (k - 1)) / k, yh = 46, ly = o.top + yh + 20, out = [];
    out.push(R(o.left, ly - 1.5, o.width, 3, { fill: S.border, role: 'bar' }));
    it.forEach(function (e, i) {
      e = typeof e === 'object' && e ? e : { text: e };
      var x = o.left + i * (w + gap), y = ly + 24;
      out.push(T(str(e.year || e.date || e.number || i + 1), x, o.top, w, yh, 30, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.accent, valign: 'middle', role: 'number', minFs: 14 }));
      out.push(C(x, ly - 7, 14, { fill: S.accent, role: 'dot' }));
      if (e.title) { var t = T(e.title, x, y, w, 50, 20, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, role: 'title', minFs: 13 }); out.push(t); y = t.top + t.height + 8; }
      if (e.text) out.push(T(e.text, x, y, w, o.top + o.height - y, 18, { fontFamily: S.fontBody, fill: S.muted, lineHeight: 1.28, role: 'body' }));
    });
    return out;
  });
  KIT.addItem('pyramid', 'cards', 'Piramida', [600, 340], function (o, S) {
    var it = list(o, ['Cho\'qqi', 'Uchinchi daraja', 'Ikkinchi daraja', 'Asos']).slice(0, 6), k = it.length, gap = 8, h = (o.height - gap * (k - 1)) / k, out = [];
    it.forEach(function (e, i) {
      var t = typeof e === 'object' && e ? str(e.title || e.text) + (e.title && e.text ? ' — ' + e.text : '') : str(e);
      var w = o.width * (k === 1 ? 1 : 0.4 + 0.6 * i / (k - 1)), x = o.left + (o.width - w) / 2, y = o.top + i * (h + gap);
      var col = i ? mix(S.accent, S.card, Math.min(0.86, 0.45 + 0.45 * i / Math.max(1, k - 1))) : S.accent;
      out.push(R(x, y, w, h, { fill: col, rx: Math.min(S.radius, 10), role: 'level' + i }));
      out.push(T(t, x + 16, y + 6, w - 32, h - 12, 21, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: i ? (lum(col) > 0.32 ? '#101418' : '#FFFFFF') : S.onAccent, textAlign: 'center', valign: 'middle', role: 'title' }));
    });
    return out;
  });
  KIT.addItem('big_stat', 'cards', 'Katta raqam', [400, 250], function (o, S) {
    var h = o.height * 0.54, out = [T(str(o.number || o.value || '88%'), o.left, o.top, o.width, h, 104, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.accent, lineHeight: 1, valign: 'middle', role: 'number', minFs: 34 })];
    var l = T(o.label || o.title || 'Raqam nimani bildiradi', o.left, o.top + h + 6, o.width, o.height * 0.24, 21, { fontFamily: S.fontBody, fontWeight: 'bold', fill: S.ink, role: 'title', minFs: 14 });
    out.push(l);
    if (o.text) out.push(T(o.text, o.left, l.top + l.height + 8, o.width, o.top + o.height - l.top - l.height - 8, 17, { fontFamily: S.fontBody, fill: S.muted, role: 'body' }));
    return out;
  });
  // steps with arrows between them; more than 4 steps go to a second row
  KIT.addItem('flow', 'cards', 'Jarayon sxemasi', [864, 300], function (o, S) {
    var it = list(o, ['Reja', 'Loyiha', 'Sinov', 'Natija']).slice(0, 8), k = it.length, rows = k > 4 ? 2 : 1, per = Math.ceil(k / rows), out = [];
    var ga = 40, gy = 26, w = (o.width - ga * (per - 1)) / per, h = (o.height - gy * (rows - 1)) / rows;
    var need = 0, ft = 20, fx = 16;                       // the biggest text that fits (the same in all boxes), then boxes as high as the longest text
    for (var f = 24; f >= 16; f--) {
      var good = true; need = 0;
      it.forEach(function (e) {
        var t = typeof e === 'object' && e ? e : { title: e }, iw = w - 2 * Math.min(18, w * 0.1), both = t.title && t.text;
        var a = T(t.title || t.text || '', 0, 0, iw, 900, f + 4, { fontFamily: S.fontTitle, fontWeight: 'bold', minFs: 8 }), b = both ? T(t.text, 0, 0, iw, 900, f, { fontFamily: S.fontBody, lineHeight: 1.25, minFs: 8 }) : null;
        if (a.fontSize < f + 4 || (b && b.fontSize < f) || a.height > (f + 4) * 1.36 * 2.1) good = false;
        need = Math.max(need, 40 + a.height + (b ? 6 + b.height : 0) + 22);
      });
      ft = f + 4; fx = f;
      if (good && need <= h) break;
    }
    if (need < h) { var h0 = h; h = Math.min(h0, Math.max(120, need)); o = Object.assign({}, o, { top: o.top + (h0 - h) * rows / 2 }); }
    it.forEach(function (e, i) {
      var t = typeof e === 'object' && e ? e : { title: e }, row = Math.floor(i / per), col = i % per, x = o.left + col * (w + ga), y = o.top + row * (h + gy), q = Math.min(18, w * 0.1);
      out.push(R(x, y, w, h, { fill: S.card, rx: S.radius, stroke: S.accent, strokeWidth: 1.5, role: 'node' }));
      out.push(T(str(t.number || i + 1), x + q, y + 12, w - 2 * q, 24, 17, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.accent, role: 'number' }));
      var a = T(t.title || t.text || '', x + q, y + 40, w - 2 * q, t.title && t.text ? (h - 52) * 0.6 : h - 52, ft, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, role: 'title', minFs: 12 });
      out.push(a);
      if (t.title && t.text) out.push(T(t.text, x + q, a.top + a.height + 6, w - 2 * q, y + h - 12 - a.top - a.height - 6, fx, { fontFamily: S.fontBody, fill: S.muted, lineHeight: 1.25, role: 'body' }));
      if (col < per - 1 && i < k - 1) out.push({ type: 'arrow', left: x + w + 7, top: y + h / 2 - 10, width: 26, height: 20, fill: S.accent, ssRole: 'dot' });
    });
    return out;
  });
  // the main idea in the middle, 3-6 branches around it
  KIT.addItem('mindmap', 'cards', 'Fikrlar xaritasi', [864, 350], function (o, S) {
    var it = list(o, ['Birinchi', 'Ikkinchi', 'Uchinchi', 'To\'rtinchi']).slice(0, 6), k = it.length, nl = Math.ceil(k / 2), out = [], nodes = [], cols = [S.accent, S.accent2, S.accent3];
    var cw = o.width * 0.26, ch = Math.min(110, o.height * 0.36), cx = o.left + o.width / 2, cy = o.top + o.height / 2, bw = o.width * 0.29;
    it.forEach(function (e, i) {
      var t = typeof e === 'object' && e ? e : { title: e }, L0 = i < nl, m = L0 ? nl : k - nl, j = L0 ? i : i - nl, h = Math.min(120, (o.height - 16 * (m - 1)) / m);
      var x = L0 ? o.left : o.left + o.width - bw, y = o.top + (o.height / m) * (j + 0.5) - h / 2, col = cols[i % 3];
      out.push({ type: 'line', left: 0, top: 0, x1: L0 ? x + bw : cx + cw / 2, y1: L0 ? y + h / 2 : cy, x2: L0 ? cx - cw / 2 : x, y2: L0 ? cy : y + h / 2, fill: col, ssRole: 'link' });
      nodes.push(R(x, y, bw, h, { fill: S.card, rx: S.radius, stroke: col, strokeWidth: 2, role: 'node' }));
      var a = T(t.title || t.text || '', x + 14, y + 10, bw - 28, t.title && t.text ? (h - 20) * 0.42 : h - 20, 19, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, valign: t.title && t.text ? 'top' : 'middle', role: 'title', minFs: 12 });
      nodes.push(a);
      if (t.title && t.text) nodes.push(T(t.text, x + 14, a.top + a.height + 4, bw - 28, y + h - 10 - a.top - a.height - 4, 15, { fontFamily: S.fontBody, fill: S.muted, role: 'body' }));
    });
    out = out.map(function (l) {                         // a link = a thin sloping bar: the same in the editor and in PowerPoint
      var dx = l.x2 - l.x1, dy = l.y2 - l.y1, len = Math.hypot(dx, dy) || 1, nx = -dy / len * 1.4, ny = dx / len * 1.4;
      return { type: 'pathd', d: poly([[l.x1 + nx, l.y1 + ny], [l.x2 + nx, l.y2 + ny], [l.x2 - nx, l.y2 - ny], [l.x1 - nx, l.y1 - ny]], true), fill: l.fill, ssRole: 'link' };
    });
    nodes.push(R(cx - cw / 2, cy - ch / 2, cw, ch, { fill: S.accent, rx: Math.min(ch / 2, 40), role: 'accent' }));
    nodes.push(T(o.title || o.text || 'Asosiy g\'oya', cx - cw / 2 + 16, cy - ch / 2 + 8, cw - 32, ch - 16, 23, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.onAccent, textAlign: 'center', valign: 'middle', role: 'title', minFs: 13 }));
    return out.concat(nodes);
  });
  /* --- blocks WITHOUT a box: the text stands on the background, the form comes from colour, size and lines --- */
  function pathEl(d, col, role) { return { type: 'pathd', d: d, fill: col, ssRole: role || 'accent' }; }
  function obj(e) { return typeof e === 'object' && e ? e : { title: str(e) }; }
  function row2(out, e, x, y, w, h, S, big) {            // title + text under it, both open
    var t = T(e.title || e.text || '', x, y, w, e.title && e.text ? h * 0.48 : h, big || 22, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, valign: e.title && e.text ? 'top' : 'middle', role: 'title', minFs: 13 });
    out.push(t);
    if (e.title && e.text) out.push(T(e.text, x, t.top + t.height + 5, w, y + h - t.top - t.height - 5, w > 560 && h > 80 ? 20 : 18, { fontFamily: S.fontBody, fill: S.muted, lineHeight: 1.25, role: 'body' }));
  }
  // numbered / icon rows with thin lines between them; more than 4 rows -> two columns
  KIT.addItem('open_list', 'cards', 'Ochiq ro\'yxat', [864, 330], function (o, S) {
    var it = list(o, ['Birinchi mavzu', 'Ikkinchi mavzu', 'Uchinchi mavzu', 'To\'rtinchi mavzu']).slice(0, 8).map(obj), k = it.length, look = lookOf(o, 4), cols = (k > 4 || (look === 3 && k === 4)) && o.width > 560 ? 2 : 1, per = Math.ceil(k / cols);
    var gx = 48, w = (o.width - gx * (cols - 1)) / cols, h = Math.min(120, o.height / per), out = [];
    it.forEach(function (e, i) {
      var x = o.left + Math.floor(i / per) * (w + gx), y = o.top + (i % per) * h, nw = 66;
      if (look === 1 && !e.icon) {                       // the number in a coloured circle, no lines
        var d = Math.min(46, h - 14);
        out.push(C(x, y + (h - d) / 2, d, { fill: S.accent, role: 'dot' }));
        out.push(T(str(e.number || i + 1), x, y + (h - d) / 2, d, d, 20, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.onAccent, textAlign: 'center', valign: 'middle', role: 'number', minFs: 11 }));
        row2(out, e, x + nw, y + 9, w - nw, h - 18, S); return;
      }
      if (look === 2 && !e.icon) {                       // a thick stroke at the left of every row
        out.push(R(x, y + 8, 5, h - 20, { fill: i % 2 ? S.accent2 : S.accent, rx: 2, role: 'accent' }));
        row2(out, e, x + 24, y + 7, w - 24, h - 16, S, 24); return;
      }
      if (i % per) out.push(R(x, y, w, 1.5, { fill: S.border, role: 'bar' }));
      if (e.icon) out.push({ type: 'icon', icon: e.icon, left: x + 4, top: y + h / 2 - 20, width: 40, height: 40, fill: S.accent, ssRole: 'icon' });
      else out.push(T(('0' + str(e.number || i + 1)).slice(-2), x, y + 6, nw - 8, h - 12, 36, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.accent, valign: 'middle', role: 'number', minFs: 18 }));
      row2(out, e, x + nw, y + 9, w - nw, h - 18, S);
    });
    return out;
  });
  // 2-4 columns: an icon or a big number, a short accent stroke, text — no cards
  KIT.addItem('open_columns', 'cards', 'Ochiq ustunlar', [864, 290], function (o, S) {
    var it = list(o, [{ number: '01', title: 'Birinchi', text: 'Qisqa izoh yozing.' }, { number: '02', title: 'Ikkinchi', text: 'Qisqa izoh yozing.' }, { number: '03', title: 'Uchinchi', text: 'Qisqa izoh yozing.' }]).slice(0, 4).map(obj);
    var k = it.length, g = 44, w = (o.width - g * (k - 1)) / k, out = [], cols = [S.accent, S.accent2, S.accent3];
    it.forEach(function (e, i) {
      var x = o.left + i * (w + g), y = o.top, col = cols[i % 3];
      if (i) out.push(R(x - g / 2, o.top + 6, 1.5, o.height - 12, { fill: S.border, role: 'bar' }));
      if (e.icon) out.push({ type: 'icon', icon: e.icon, left: x, top: y + 6, width: 54, height: 54, fill: col, ssRole: 'icon' });
      else out.push(T(str(e.number || i + 1), x, y, w, 68, 56, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: col, valign: 'middle', lineHeight: 1, role: 'number', minFs: 22 }));
      out.push(R(x, y + 80, 44, 4, { fill: col, rx: 2, role: 'accent' }));
      row2(out, e, x, y + 98, w, o.height - 98, S, 23);
    });
    return out;
  });
  // half of the slide is one strong colour with the main thought, the other half is open text
  KIT.addItem('split_panel', 'cards', 'Rangli yarim', [960, 540], function (o, S) {
    var pw = o.width * 0.42, x = o.left, y = o.top, h = o.height, out = [], cut = Math.min(70, pw * 0.2), m = 48;
    out.push(pathEl(poly([[x, y], [x + pw + cut, y], [x + pw - 10, y + h], [x, y + h]], true), S.accent));
    if (o.eyebrow) { var e0 = T(str(o.eyebrow).toUpperCase(), x + m, y + h * 0.2, pw - m - 40, 22, 13, { fontFamily: S.fontBody, fontWeight: 'bold', fill: S.onAccent, role: 'eyebrow' }); e0.charSpacing = 180; out.push(e0); }
    out.push(T(o.title || 'Asosiy fikr bitta jumlada', x + m, y + h * 0.27, pw - m - 24, h * 0.5, 36, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.onAccent, lineHeight: 1.1, role: 'title', minFs: 20 }));
    var it = list(o, [{ title: 'Birinchi fikr', text: 'Qisqa izoh yozing.' }, { title: 'Ikkinchi fikr', text: 'Qisqa izoh yozing.' }, { title: 'Uchinchi fikr', text: 'Qisqa izoh yozing.' }]).slice(0, 5).map(obj);
    var L0 = x + pw + cut + 34, w = x + o.width - m - L0, rh = Math.min(140, (h - 110) / it.length), t0 = y + (h - rh * it.length) / 2;
    it.forEach(function (e, i) {
      out.push(C(L0, t0 + i * rh + 14, 14, { fill: S.accent, role: 'dot' }));
      row2(out, e, L0 + 34, t0 + i * rh + 6, w - 34, rh - 14, S);
    });
    return out;
  });
  // steps that go up
  KIT.addItem('stairs', 'cards', 'Zinapoya', [864, 330], function (o, S) {
    var it = list(o, ['Boshlash', 'Mashq', 'Tajriba', 'Mahorat']).slice(0, 6).map(obj), k = it.length, w = o.width / k, out = [], th = 96, rise = (o.height - th - 26) / Math.max(1, k - 1);
    it.forEach(function (e, i) {
      var x = o.left + i * w, top = o.top + o.height - 26 - i * rise, col = mix(S.accent, S.card, 0.72 - 0.72 * i / Math.max(1, k - 1));
      out.push(R(x, top, w - 4, o.top + o.height - top, { fill: col, rx: 0, role: 'level' + i }));
      out.push(T(str(e.number || i + 1), x + 12, top + 1, w - 28, 24, 16, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: lum(col) > 0.32 ? '#101418' : '#FFFFFF', valign: 'middle', role: 'number' }));
      row2(out, e, x + 4, top - th, w - 18, th - 8, S, 20);
    });
    return out;
  });
  // a percent as a ring
  KIT.addItem('ring_stat', 'cards', 'Foiz halqasi', [270, 320], function (o, S) {
    var raw = str(o.number || o.value || '75%'), v = Math.max(0, Math.min(1, (parseFloat(raw.replace(',', '.')) || 0) / 100)), D = Math.min(o.width, o.height * 0.68), r = D / 2, cx = o.left + o.width / 2, cy = o.top + r, q = r * 0.78;
    function ring(a0, a1) {
      var p1 = [], p2 = [], n0 = Math.max(6, Math.ceil((a1 - a0) / 0.07));
      for (var i = 0; i <= n0; i++) { var a = a0 + (a1 - a0) * i / n0 - Math.PI / 2; p1.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); p2.unshift([cx + q * Math.cos(a), cy + q * Math.sin(a)]); }
      return poly(p1.concat(p2), true);
    }
    var out = [];
    if (v < 1) out.push(pathEl(ring(v * 2 * Math.PI, 2 * Math.PI), S.border, 'bar'));
    if (v > 0) out.push(pathEl(ring(0, v * 2 * Math.PI), S.accent));
    out.push(T(raw, cx - q * 0.85, cy - r * 0.35, q * 1.7, r * 0.7, Math.round(r * 0.5), { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, textAlign: 'center', valign: 'middle', role: 'title', minFs: 16 }));
    out.push(T(o.label || o.title || o.text || 'Raqam nimani bildiradi', o.left, o.top + D + 12, o.width, o.height - D - 12, 19, { fontFamily: S.fontBody, fill: S.muted, textAlign: 'center', role: 'body' }));
    return out;
  });
  // a huge quotation mark, big letters, no frame
  KIT.addItem('big_quote', 'cards', 'Katta iqtibos', [800, 320], function (o, S) {
    var q = 'M 0 40 C 0 16 14 2 36 0 L 40 10 C 28 14 22 22 22 32 L 40 32 L 40 70 L 0 70 Z', k = Math.min(1.3, o.height / 260), out = [];
    [0, 52].forEach(function (dx) { out.push(pathEl(q.replace(/(-?\d+) (-?\d+)/g, function (_, a, b) { return n(o.left + (+a + dx) * k) + ' ' + n(o.top + b * k); }), S.accent)); });
    var y = o.top + 70 * k + 20;
    out.push(T(str(o.text || 'Kuchli va qisqa iqtibosni shu yerga yozing.').replace(/^["“«]|["”»]$/g, ''), o.left, y, o.width, o.top + o.height - 44 - y, 36, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, lineHeight: 1.2, role: 'title', minFs: 18 }));
    out.push(R(o.left, o.top + o.height - 20, 44, 4, { fill: S.accent, rx: 2, role: 'accent' }));
    out.push(T(o.author || 'Muallif', o.left + 58, o.top + o.height - 32, o.width - 58, 28, 18, { fontFamily: S.fontBody, fill: S.muted, valign: 'middle', role: 'body' }));
    return out;
  });
  // two sides in two colours, «VS» between
  KIT.addItem('versus', 'cards', 'Ikki tomon', [960, 400], function (o, S) {
    var half = o.width / 2, it = list(o, [{ title: 'Birinchi', items: ['Kuchli tomoni', 'Zaif tomoni', 'Qachon kerak'] }, { title: 'Ikkinchi', items: ['Kuchli tomoni', 'Zaif tomoni', 'Qachon kerak'] }]).slice(0, 2).map(obj), out = [];
    it.forEach(function (e, i) {
      var bg = i ? mix(S.bg, S.accent2, 0.2) : S.accent, ink = i ? S.ink : S.onAccent, x = o.left + i * half, m = i ? 62 : 48, w = half - 48 - 62;
      out.push(R(x, o.top, half, o.height, { fill: bg, rx: 0, role: i ? 'side' : 'accent' }));
      out.push(T(e.title || '', x + m, o.top + 32, w, 48, 30, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: ink, role: 'title', minFs: 18 }));
      var rows = (Array.isArray(e.items) ? e.items : str(e.text).split(/\n+/)).slice(0, 6), h = Math.min(64, (o.height - 124) / Math.max(1, rows.length));
      var made = rows.map(function (t) { return T(str(t && t.text || t), x + m, 0, w, h - 8, 20, { fontFamily: S.fontBody, fill: ink, role: 'body', minFs: 13 }); });
      var free = o.height - 124 - made.reduce(function (a, q) { return a + q.height; }, 0), gap = Math.max(6, Math.min(26, free / Math.max(1, made.length))), ry = o.top + 96;
      made.forEach(function (q) { q.top = n(ry); ry += q.height + gap; out.push(q); });       // equal gaps, also under a two-line row
    });
    out.push(C(o.left + half - 34, o.top + o.height / 2 - 34, 68, { fill: S.bg, role: 'badge' }));
    out.push(T(o.badge || 'VS', o.left + half - 30, o.top + o.height / 2 - 20, 60, 40, 22, { fontFamily: S.fontTitle, fontWeight: 'bold', fill: S.ink, textAlign: 'center', valign: 'middle', role: 'title' }));
    return out;
  });
  (function hook() {                                     // {"type":"pathd"}: a path in slide pixels (links of the mind map)
    var prev = window.parseElementToFabric;
    var w = async function (el) {
      if (el && el.type === 'pathd') {
        var q = new fabric.Path(el.d, { fill: el.fill, stroke: null, strokeWidth: 0 });
        ['ssKit', 'ssRole', 'ssKitItem', 'ssKitStyle'].forEach(function (k) { if (el[k]) q[k] = el[k]; });
        try { if (typeof ensureObjectId === 'function') ensureObjectId(q); } catch (e) {}
        return q;
      }
      // a chart / table with "style":"<theme id>" takes its colours from the theme (else a white table on a dark deck)
      var St = el && (el.type === 'chart' || el.type === 'table') && KIT.STYLES[KIT.styleKey(el.style)];
      if (St && TH.THEMES[KIT.styleKey(el.style)]) {
        el = Object.assign(el.type === 'chart' ? { colors: [St.accent, St.accent2, St.accent3, St.muted], textColor: St.ink } :
          { headerFill: St.accent, headerColor: St.onAccent, bodyFill: St.card, stripeColor: St.bar, bodyColor: St.ink, borderColor: St.border, roomy: TH.THEMES[KIT.styleKey(el.style)].tpl != null }, el);
        return prev.call(this, el);
      }
      return prev.apply(this, arguments);
    };
    Object.keys(prev).forEach(function (k) { w[k] = prev[k]; });
    window.parseElementToFabric = w;
    try { parseElementToFabric = w; } catch (e) {}
  })();
  // the fonts of the Pro themes come early (a text measured in a wrong font does not fit its card), but not on «save data»
  setTimeout(function () {
    var con = navigator.connection || {}, seen = {};
    if (con.saveData || !document.fonts || !document.fonts.load) return;
    PRO.forEach(function (r) { [r[9], r[10]].forEach(function (f) {
      if (seen[f]) return; seen[f] = 1;
      ['400', '700'].forEach(function (w) { try { document.fonts.load(w + ' 16px "' + f + '"').catch(function () {}); } catch (e) {} });
    }); });
  }, 4000);
  /* ---------------------------------------------------------------- 5) ready slides: one tap = one finished slide */
  function hd(tag, title) { return { item: 'header', left: 48, top: 36, width: 864, height: 92, eyebrow: tag, title: title }; }
  function box(item, l, t, w, h, more) { return Object.assign({ item: item, left: l, top: t, width: w, height: h }, more || {}); }
  function fc(l, t, w, h, title, text) { return box('feature_card', l, t, w, h, { title: title, text: text }); }
  var TX = "Bu yerga ikki-uch qatorli aniq izoh yozing: nima, nega va qanday natija beradi.";
  var LAYOUTS = [
    ['plan', 'Reja', [hd('Reja', 'Bugun nimalarni ko\'ramiz'), box('open_list', 48, 150, 864, 330, { items: ['Mavzuga kirish', 'Tarixi va rivojlanishi', 'Asosiy turlari', 'Amaliy misollar', 'Xulosa'] })]],
    ['split', 'Rangli yarim', [box('split_panel', 0, 0, 960, 540, { eyebrow: 'Muhim' })]],
    ['columns', 'Ochiq ustunlar', [hd('Turlari', 'Uch asosiy yo\'nalish'), box('open_columns', 48, 175, 864, 290, {})]],
    ['stairs', 'Zinapoya', [hd('O\'sish', 'Har qadam yuqoriga'), box('stairs', 48, 145, 864, 350, {})]],
    ['rings', 'Foiz halqalari', [hd('Natijalar', 'Asosiy ko\'rsatkichlar')].concat([75, 50, 25].map(function (v, i) { return box('ring_stat', 60 + i * 296, 160, 248, 310, { number: v + '%', label: (i + 1) + '-ko\'rsatkich nomi' }); }))],
    ['versus', 'Ikki tomon', [hd('Taqqoslash', 'Ikki yondashuv farqi'), box('versus', 0, 140, 960, 400, {})]],
    ['three', '3 ta kartochka', [hd('Turlari', 'Uch asosiy yo\'nalish')].concat([0, 1, 2].map(function (i) { return fc(48 + i * 296, 155, 272, 310, ['Birinchi', 'Ikkinchi', 'Uchinchi'][i] + ' yo\'nalish', TX); }))],
    ['four', '4 ta kartochka', [hd('Afzallik', 'To\'rtta muhim jihat')].concat([0, 1, 2, 3].map(function (i) { return fc(48 + (i % 2) * 444, 148 + (i > 1 ? 178 : 0), 420, 160, (i + 1) + '-jihat', TX); }))],
    ['two', 'Solishtirish', [hd('Taqqoslash', 'Ikki yondashuv farqi'), box('list_card', 48, 150, 420, 330, { title: 'Birinchi', items: ['Kuchli tomoni', 'Zaif tomoni', 'Qachon kerak'] }), box('list_card', 492, 150, 420, 330, { title: 'Ikkinchi', items: ['Kuchli tomoni', 'Zaif tomoni', 'Qachon kerak'] })]],
    ['timeline4', 'Vaqt chizig\'i', [hd('Tarix', 'Asosiy sanalar'), box('timeline', 48, 175, 864, 280, {})]],
    ['timeline5', '5 bosqich', [hd('Bosqichlar', 'Beshta qadamda natija'), box('timeline', 48, 175, 864, 280, { items: [1, 2, 3, 4, 5].map(function (i) { return { year: '0' + i, title: i + '-bosqich', text: 'Bu bosqichda nima qilinadi.' }; }) })]],
    ['flow4', 'Jarayon', [hd('Jarayon', 'Ish qanday bajariladi'), box('flow', 48, 190, 864, 220, { items: ['Reja', 'Loyiha', 'Sinov', 'Natija'].map(function (t) { return { title: t, text: 'Qisqa izoh yozing.' }; }) })]],
    ['flow6', 'Katta sxema', [hd('Algoritm', 'Olti qadamli sxema'), box('flow', 48, 150, 864, 330, { items: [1, 2, 3, 4, 5, 6].map(function (i) { return { title: i + '-qadam', text: 'Qisqa izoh yozing.' }; }) })]],
    ['mind4', 'Fikrlar xaritasi', [hd('Tuzilishi', 'Mavzuning to\'rt qismi'), box('mindmap', 48, 145, 864, 345, { title: 'Asosiy g\'oya', items: [1, 2, 3, 4].map(function (i) { return { title: i + '-qism', text: 'Qisqa izoh yozing.' }; }) })]],
    ['mind6', 'Katta xarita', [hd('Sohalar', 'Olti yo\'nalish'), box('mindmap', 48, 145, 864, 345, { title: 'Asosiy g\'oya', items: [1, 2, 3, 4, 5, 6].map(function (i) { return { title: i + '-soha', text: 'Qisqa izoh yozing.' }; }) })]],
    ['pyramid', 'Piramida', [hd('Darajalar', 'Asosdan cho\'qqigacha'), box('pyramid', 180, 145, 600, 345, {})]],
    ['stat', 'Katta raqam', [hd('Raqamlar', 'Bitta raqam hammasini aytadi'), box('big_stat', 48, 155, 400, 310, { number: '00%', label: 'Raqam nimani bildiradi', text: 'Manbasini ham yozing.' }), box('list_card', 480, 155, 432, 310, { title: 'Bu nimani anglatadi', items: ['Birinchi xulosa', 'Ikkinchi xulosa', 'Uchinchi xulosa'] })]],
    ['stats3', '3 ta raqam', [hd('Natijalar', 'Asosiy ko\'rsatkichlar')].concat([0, 1, 2].map(function (i) { return box('stat_card', 48 + i * 296, 185, 272, 230, { number: '00', label: (i + 1) + '-ko\'rsatkich nomi' }); }))],
    ['chart', 'Diagramma', [hd('Tahlil', 'O\'sish yildan yilga'), { type: 'chart', chart: 'bar', left: 48, top: 150, width: 540, height: 330, labels: ['2021', '2022', '2023', '2024'], values: [20, 35, 50, 80] }, box('list_card', 612, 150, 300, 330, { title: 'Xulosa', items: ['Birinchi fikr', 'Ikkinchi fikr'] })]],
    ['table', 'Jadval', [hd('Ma\'lumot', 'Jadvalda solishtiramiz'), { type: 'table', left: 48, top: 150, width: 864, height: 320, rows: [['Ko\'rsatkich', 'Birinchi', 'Ikkinchi'], ['Narxi', '—', '—'], ['Tezligi', '—', '—'], ['Sifati', '—', '—'], ['Qulayligi', '—', '—']], header: true, stripe: true, fontSize: 18 }]],
    ['photo', 'Rasm va matn', [hd('Misol', 'Rasmda ko\'ramiz'), box('photo_frame', 48, 150, 440, 330, {}), box('card', 512, 150, 400, 330, { title: 'Bu nima?', text: TX + ' ' + TX })]],
    ['quote', 'Iqtibos', [box('big_quote', 80, 110, 800, 320, { text: 'Kuchli va qisqa iqtibosni shu yerga yozing.', author: 'Muallif' })]],
    ['idea', 'Asosiy fikr', [hd('Muhim', 'Eslab qoladigan bitta fikr'), box('highlight_box', 48, 155, 864, 150, { text: 'Butun mavzuning eng asosiy fikri shu yerda turadi.' }), fc(48, 325, 420, 155, 'Nega muhim', TX), fc(492, 325, 420, 155, 'Nima qilish kerak', TX)]],
    ['task', 'Topshiriq', [hd('Amaliyot', 'O\'zingiz sinab ko\'ring')].concat([0, 1, 2].map(function (i) { return box('step_card', 48 + i * 296, 165, 272, 280, { number: i + 1, title: (i + 1) + '-topshiriq', text: 'Vazifani aniq yozing: nima qilinadi va natija qanday bo\'ladi.' }); }))],
    ['final', 'Xulosa', [hd('Xulosa', 'Nimalarni bilib oldik'), box('list_card', 48, 150, 520, 330, { title: 'Asosiy fikrlar', items: ['Birinchi xulosa', 'Ikkinchi xulosa', 'Uchinchi xulosa'] }), box('card', 592, 150, 320, 330, { title: 'Savollar?', text: 'E\'tiboringiz uchun rahmat!' })]]
  ];
  function deckTheme() {                                 // the open slide's theme, else the chosen Pro style, else the first one
    var t = TH.currentThemeOf && TH.currentThemeOf();
    return TH.THEMES[t] || (KIT.STYLES[KIT.style] && TH.THEMES[KIT.style]) || TH.THEMES[ids[0]];
  }
  function layoutParts(id, T) {
    var L0 = LAYOUTS.filter(function (l) { return l[0] === id; })[0], tr = window.SSI18n && SSI18n.t ? SSI18n.t : function (s) { return s; };
    var loc = function (v) { return typeof v === 'string' ? tr(v) : Array.isArray(v) ? v.map(loc) : v && typeof v === 'object' ? Object.keys(v).reduce(function (a, k) { a[k] = /^(item|type|chart)$/.test(k) ? v[k] : loc(v[k]); return a; }, {}) : v; };
    var out = [];
    (L0 ? L0[2] : []).forEach(function (e) {
      e = loc(e);
      if (e.type) out.push(Object.assign({ style: T.kit }, e));
      else out = out.concat(KIT.expand(Object.assign({ type: 'kit', style: T.kit }, e)).map(function (q) { if (q.type === 'text') q.text = tr(q.text); return q; }));   // the blocks' own sample text too
    });
    return out;
  }
  async function toFabric(parts) {
    var a = [];
    for (var i = 0; i < parts.length; i++) { try { var o = await window.parseElementToFabric(parts[i]); if (o) a.push(o); } catch (e) { console.warn('[pro] slide', e); } }
    return a;
  }
  var inserting = false;
  async function insertSlide(id) {
    if (inserting) return false;
    if (window.isAiStreaming || (typeof isAiStreaming !== 'undefined' && isAiStreaming)) { try { showToast('AI slayd yasayapti — tugagach qo\'shing', 'error'); } catch (e) {} return false; }
    inserting = true;
    try {
      var T = deckTheme(), objs = await toFabric(layoutParts(id, T));
      window.addSlide('blank');
      var idx = activeIndex, c = window.canvas || canvas;
      await new Promise(function (r) { setTimeout(r, 60); });
      if (activeIndex !== idx) return false;
      objs.forEach(function (o) { c.add(o); });
      await TH.applyToCanvas(c, T, idx);
      c.requestRenderAll();
      try { saveCurrentSlideState(); } catch (e) {}
      try { recordGlobalState(); } catch (e) {}
      try { refreshSlideThumb(idx); } catch (e) {}
      return true;
    } finally { inserting = false; }
  }
  var pcache = {};
  async function preview(id, T) {
    var key = T.id + '|' + id;
    if (pcache[key]) return pcache[key];
    var el = document.createElement('canvas'); el.width = 240; el.height = 135;
    var sc = new fabric.StaticCanvas(el, { width: 240, height: 135, enableRetinaScaling: false, renderOnAddRemove: false, backgroundColor: T.bg });
    sc.setZoom(0.25);
    (await toFabric(layoutParts(id, T))).forEach(function (o) { sc.add(o); });
    sc.renderAll();
    var u = ''; try { u = el.toDataURL('image/png'); } catch (e) {}
    try { sc.dispose(); } catch (e) {}
    return (pcache[key] = u);
  }
  // one tap = the AI rebuilds ONLY the open slide (cheap and safe: the other slides are not touched)
  var MORPH = [
    ['cards', 'Kartochkalarga bo\'l', 'dashboard', "{n}-slaydning matnini kartochkalarga bo'lib qayta joylashtir (feature_card yoki open_columns). Ma'no va faktlar o'zgarmasin, yangi rasm qo'shma. Faqat shu slaydni o'zgartir."],
    ['table', 'Jadvalga aylantir', 'table', "{n}-slaydning ma'lumotini jadvalga aylantir. Ma'no va faktlar o'zgarmasin, yangi rasm qo'shma. Faqat shu slaydni o'zgartir."],
    ['flow', 'Sxemaga aylantir', 'account_tree', "{n}-slaydning matnini sxemaga aylantir (flow, mindmap yoki timeline — mazmuniga mosini tanla). Yangi rasm qo'shma. Faqat shu slaydni o'zgartir."],
    ['short', 'Qisqartir', 'compress', "{n}-slaydning matnini ikki barobar qisqartir, asosiy fikr va raqamlar qolsin, dizayn o'zgarmasin. Faqat shu slaydni o'zgartir."],
    ['photo', 'Rasm qo\'sh', 'add_photo_alternate', "{n}-slaydga mavzusiga aniq mos bitta katta yangi rasm qo'sh va matnni uning yoniga joylashtir. Faqat shu slaydni o'zgartir."]
  ];
  async function morph(id) {
    var m = MORPH.filter(function (x) { return x[0] === id; })[0], inp = document.getElementById('aiSidebarInput');
    if (!m || !inp || typeof sendSidebarAiPrompt !== 'function') return false;
    if (typeof isAiStreaming !== 'undefined' && isAiStreaming) { try { showToast("AI hali javob bermoqda. Tugaguncha kuting yoki To'xtatishni bosing.", 'error'); } catch (e) {} return false; }
    var draft = inp.value;                               // what the user was typing is kept
    toggleAISidebar(true);
    inp.value = m[3].replace('{n}', activeIndex + 1);
    try { await sendSidebarAiPrompt(); } finally { if (draft && !inp.value) inp.value = draft; else if (inp.value === m[3].replace('{n}', activeIndex + 1)) inp.value = draft; }
    return true;
  }
  function html() {
    return '<div class="kcap kpro">Shu slaydni o\'zgartirish (AI)</div><div class="kmorph">' + MORPH.map(function (m) {
      return '<button type="button" data-morph="' + m[0] + '"><span class="material-symbols-outlined" aria-hidden="true">' + m[2] + '</span><span>' + m[1] + '</span></button>';
    }).join('') + '</div>' + (window.SS_PRO.layoutGroups || [['Tayyor slaydlar', LAYOUTS.map(function (l) { return l[0]; })]]).map(function (g) {
      return '<div class="kcap kpro">' + g[0] + '</div><div class="kgrid kthemes">' + LAYOUTS.filter(function (l) { return g[1].indexOf(l[0]) >= 0; }).sort(function (a, b) { return g[1].indexOf(a[0]) - g[1].indexOf(b[0]); }).map(card).join('') + '</div>';
    }).join('');
    function card(l) {
      return '<button type="button" class="kit" data-layout="' + l[0] + '" title="' + l[1].replace(/"/g, '&quot;') + '"><img alt="" data-lay="' + l[0] + '"><span>' + l[1] + '</span></button>';
    }
  }
  async function bind(m) {
    var T = deckTheme(), im = m.querySelectorAll('img[data-lay]');
    for (var i = 0; i < im.length; i++) { if (!im[i].isConnected) return; var u = await preview(im[i].getAttribute('data-lay'), T); if (u) im[i].src = u; }
  }
  window.SS_PRO = { addArt: addArt, addTheme: addTheme, draw: { rng: rng, n: n, M: M, L: L, poly: poly, ell: ell, smooth: smooth, regular: regular, S: S, F: F }, u: { str: str, obj: obj, list: list, row2: row2, pathEl: pathEl, poly: poly, mix: mix, lum: lum, lookOf: lookOf, fitCards: fitCards }, ids: ids, ART: ART, LAYOUTS: LAYOUTS, morph: morph, html: html, bind: bind, insertSlide: insertSlide, layoutParts: layoutParts };
})();
