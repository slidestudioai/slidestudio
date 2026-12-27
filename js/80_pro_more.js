/* js/80_pro_more.js (v135) — 16 more Pro designs, sections in the menu, 5 calm blocks.
 *  - the art is drawn by code like in js/76: no picture files, sharp at any size, editable in PowerPoint
 *  - blocks: compare, bento, metrics, roadmap, cycle — no half page in one strong colour
 */
(function () {
  'use strict';
  var PRO = window.SS_PRO, KIT = window.SS_KIT;
  if (!PRO || !PRO.addTheme || !KIT || PRO.groups) return;
  var D = PRO.draw, M = D.M, L = D.L, poly = D.poly, ell = D.ell, smooth = D.smooth, regular = D.regular, S = D.S, F = D.F, rng = D.rng, n = D.n;
  function rect(x, y, w, h) { return poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true); }
  function arc(x, y, r, a0, a1, k) { var p = []; for (var i = 0; i <= (k || 12); i++) { var t = a0 + (a1 - a0) * i / (k || 12); p.push([x + r * Math.cos(t), y + r * Math.sin(t)]); } return p; }
  function band(x, y, r0, r1, a0, a1, k) { return poly(arc(x, y, r1, a0, a1, k).concat(arc(x, y, r0, a1, a0, k)), true); }
  var PI = Math.PI;

  /* ---------------------------------------------------------------- 1) artworks */
  var ART = {
    pulse: ['Yurak urishi', function (T, c) {
      var x0 = c ? 500 : -10, x1 = 970, y = c ? 300 : 330, u = c ? 230 : 320, p = [], x, g = '';
      for (x = x0; x < x1; x += u) p.push([x, y], [x + u * 0.3, y], [x + u * 0.36, y - 24], [x + u * 0.42, y], [x + u * 0.48, y + 22], [x + u * 0.55, y - 150], [x + u * 0.63, y + 84], [x + u * 0.69, y], [x + u * 0.8, y - 34], [x + u * 0.9, y]);
      for (x = Math.ceil((c ? 510 : 0) / 30) * 30; x <= 960; x += 30) g += M(x, 0) + L(x, 540);
      for (x = 0; x <= 540; x += 30) g += M(c ? 510 : 0, x) + L(960, x);
      var plus = function (a, b, s) { return poly([[a - s, b - s * 3], [a + s, b - s * 3], [a + s, b - s], [a + s * 3, b - s], [a + s * 3, b + s], [a + s, b + s], [a + s, b + s * 3], [a - s, b + s * 3], [a - s, b + s], [a - s * 3, b + s], [a - s * 3, b - s], [a - s, b - s]], true); };
      return [S(g, T.a1, 0.8, 0.13, 0.05), F(plus(845, 110, 20) + plus(610, 470, 13), T.a2, 0.75, 0.12), F(plus(720, 80, 8) + plus(910, 440, 9), T.a3, 0.7, 0.12), S(poly(p), T.a1, 5, 0.95, 0.11)];
    }],
    functions: ['Funksiya', function (T, c) {
      var g = '', i, x, a = [], b = [], x0 = c ? 510 : 0, cx = 735, cy = 290;
      for (i = Math.ceil(x0 / 45); i * 45 <= 960; i++) g += M(i * 45, 0) + L(i * 45, 540);
      for (i = 0; i <= 12; i++) g += M(x0, i * 45) + L(960, i * 45);
      for (x = x0; x <= 965; x += 18) a.push([x, cy - 118 * Math.sin((x - cx) / 52)]);
      for (x = -190; x <= 190; x += 19) b.push([cx + x, cy + 190 - x * x / 78]);
      var ax = M(x0, cy) + L(948, cy) + M(cx, 530) + L(cx, 22), head = poly([[948, cy - 8], [960, cy], [948, cy + 8]], true) + poly([[cx - 8, 26], [cx, 12], [cx + 8, 26]], true), d = '';
      (c ? [-1, 1] : [-3, -1, 1]).forEach(function (k) { d += ell(cx + k * PI * 26, cy + (k === -1 ? 118 : -118), 8); });
      return [S(g, T.a1, 0.8, 0.16, 0.06), S(ax, T.title, 2, 0.6, 0.09), F(head, T.title, 0.6, 0.09), S(smooth(b), T.a2, 4, 0.9, 0.12), S(smooth(a), T.a1, 5, 0.95, 0.12), F(d, T.a3, 1, 0.14)];
    }],
    atom: ['Atom', function (T, c) {
      var x = 740, y = 270, A = c ? 205 : 280, o = ['', '', ''], e = '', i, k, dots = '', r = rng(8);
      for (k = 0; k < 3; k++) {
        var p = [], t = k * PI / 3 + 0.3;
        for (i = 0; i <= 26; i++) { var q = i / 26 * 2 * PI, u = A * Math.cos(q), v = A * 0.36 * Math.sin(q); p.push([x + u * Math.cos(t) - v * Math.sin(t), y + u * Math.sin(t) + v * Math.cos(t)]); }
        o[k] = smooth(p) + ' Z'; e += ell(p[4 + k * 7][0], p[4 + k * 7][1], 11);
      }
      for (i = 0; i < 26; i++) dots += ell((c ? 520 : 20) + r() * (c ? 430 : 920), r() * 540, 1.5 + r() * 2);
      return [F(dots, T.a2, 0.5, 0.16), F(ell(x, y, 74), T.a1, 0.14, 0.04), S(o[0] + o[1], T.a2, 2.2, 0.75, 0.13), S(o[2], T.a1, 2.2, 0.8, 0.13), F(ell(x - 14, y + 8, 20) + ell(x + 12, y + 14, 18), T.a3, 0.95, 0.11), F(ell(x + 6, y - 14, 21), T.a1, 1, 0.13), F(e, T.a1, 1, 0.18)];
    }],
    waves: ['To\'lqinlar', function (T, c) {
      var out = [], cols = [T.a1, T.a2, T.a1, T.a1, T.a1], i, hi = [0.2, 0.75, 0.32, 0.5, 0.8], lo = [0.04, 0.06, 0.05, 0.05, 0.07];
      for (i = 0; i < 5; i++) {
        var p = [], k, y = 180 + i * 78, x0 = c ? 500 - (i % 2) * 14 : -20;
        for (k = 0; k <= 10; k++) p.push([x0 + k * (980 - x0) / 10, y + Math.sin(k * (c ? 1.15 : 1.5) + i * 1.3) * (26 - i * 2) - (c ? k * 9 : 0) + (c && k < 4 ? (560 - y) * Math.pow(1 - k / 4, 1.6) : 0)]);
        out.push(F(smooth(p) + L(980, 560) + L(x0, 560) + ' Z', i === 1 ? T.a3 : cols[i], i === 1 ? 0.55 : hi[i], lo[i]));
      }
      var b = ell(850, 92, 34), f = '';
      [[610, 96, 9], [648, 60, 5], [580, 50, 6], [700, 118, 6]].forEach(function (q) { f += ell(q[0], q[1], q[2]); });
      return [F(b, T.a2, 0.95, 0.1), S(f, T.a1, 2, 0.8, 0.14)].concat(out);
    }],
    peaks: ['Tog\'lar', function (T, c) {
      var x0 = c ? 480 : -10, w = 970 - x0, r = rng(17), out = [F(ell(c ? 835 : 800, 130, c ? 58 : 74), T.a2, 0.95, 0.1)], i;
      [[0.42, 0.24, 0.05], [0.6, 0.45, 0.06], [0.8, 0.85, 0.07]].forEach(function (q, j) {
        var p = [[x0, 545]], k = 6 + j, snow = '';
        for (i = 0; i <= k; i++) { var top = i % 2, y = 540 * q[0] - (top ? 120 - j * 24 + r() * 50 : -20 + r() * 24) + (i === 0 && c ? 540 * (1 - q[0]) : 0), x = x0 + w * i / k; p.push([x, y]); if (top && j < 2) snow += poly([[x, y], [x + 24, y + 38], [x + 7, y + 29], [x - 5, y + 42], [x - 20, y + 32]], true); }
        p.push([970, 545]);
        out.push(F(poly(p, true), j === 1 ? T.a3 : T.a1, q[1], q[2]));
        if (snow) out.push(F(snow, T.card, 0.95, 0.1));
      });
      return out;
    }],
    vinyl: ['Plastinka', function (T, c) {
      var x = c ? 775 : 760, y = 235, R = c ? 185 : 245, g = '', i, b = '', r = rng(4), x0 = c ? 520 : 10, k = c ? 20 : 42;
      for (i = 0; i < 7; i++) g += ell(x, y, R * (0.46 + i * 0.08));
      for (i = 0; i < k; i++) { var h = 26 + Math.abs(Math.sin(i * 0.62)) * 96 + r() * 40; b += rect(x0 + i * 22, 540 - h, 13, h); }
      return [F(ell(x, y, R), T.a1, 0.2, 0.04), S(g, T.a1, 1.5, 0.6, 0.1), S(ell(x, y, R), T.a1, 4, 0.9, 0.12), F(ell(x, y, R * 0.34), T.a2, 0.95, 0.1), F(ell(x, y, R * 0.06), T.bg, 1, 0.3), F(b, T.a3, 0.85, 0.09)];
    }],
    track: ['Yugurish yo\'lagi', function (T, c) {
      var d = '', i, x = c ? 960 : 980, y = c ? 560 : 570, num = '', st = c ? 190 : 260, step = c ? 38 : 58;
      for (i = 0; i <= 6; i++) d += poly(arc(x, y, st + i * step, PI, PI * 1.5, 14));
      for (i = 0; i < 6; i++) { var a = PI * (1.16 + i * 0.035), q = st + (i + 0.5) * step; num += band(x, y, q - step * 0.16, q + step * 0.16, a, a + 0.16, 4); }
      return [F(band(x, y, st, st + step * 6, PI, PI * 1.5, 14), T.a1, 0.15, 0.03), F(band(x, y, st + step * 2, st + step * 3, PI, PI * 1.5, 14), T.a1, 0.85, 0.06), S(d, T.a1, 2.4, 0.75, 0.1), F(num, T.a2, 0.95, 0.13), F(ell(c ? 620 : 120, 90, 15) + ell(c ? 662 : 162, 90, 15) + ell(c ? 704 : 204, 90, 15), T.a3, 0.9, 0.1)];
    }],
    citrus: ['Sitrus', function (T, c) {
      var skin = '', flesh = '', seg = '', leaf = '';
      function slice(x, y, R, rot) {
        skin += ell(x, y, R); flesh += ell(x, y, R * 0.88);
        for (var i = 0; i < 9; i++) { var a = rot + i * 2 * PI / 9 + 0.07, b = a + 2 * PI / 9 - 0.14; seg += poly([[x + R * 0.1 * Math.cos((a + b) / 2), y + R * 0.1 * Math.sin((a + b) / 2)]].concat(arc(x, y, R * 0.8, a, b, 5)), true); }
      }
      if (c) { slice(790, 190, 150, 0.2); slice(620, 420, 88, 0.7); slice(895, 455, 104, 0.4); } else { slice(820, 150, 190, 0.2); slice(90, 480, 130, 0.6); slice(640, 520, 90, 0.1); }
      [[660, 235, 2.5], [742, 420, 0.6], [560, 285, 3.6]].forEach(function (q) { var s = c ? 1 : 1.3, C = Math.cos(q[2]), D0 = Math.sin(q[2]), at = function (u, o) { return [q[0] + s * (C * u - D0 * o), q[1] + s * (D0 * u + C * o)]; }; leaf += smooth([at(0, 0), at(26, 15), at(62, 0)]) + smooth([at(62, 0), at(26, -15), at(0, 0)]).replace(/^M/, ' L'); });
      return [F(skin, T.a1, 0.95, 0.06), F(flesh, T.bg, 1, 0.3), F(seg, T.a2, 0.95, 0.12), F(leaf, T.a3, 0.9, 0.12)];
    }],
    ikat: ['Atlas', function (T, c) {
      var a = '', b = '', d = '', i, j, w = c ? 118 : 160, h = 196, x0 = c ? 552 : 50;
      function drop(x, y, rx, ry, m) {                      // a lozenge with the feathered (stepped) edge of ikat silk
        var R = [], Z = [], k;
        for (k = 0; k <= m; k++) { var u = k / m, v = Math.sin(u * PI), q = rx * v * (k % 2 ? 0.8 : 1.08), yy = y - ry + 2 * ry * u; R.push([x + q, yy - 7], [x + q, yy + 7]); Z.unshift([x - q, yy + 7], [x - q, yy - 7]); }
        return poly(R.concat(Z), true);
      }
      for (i = 0; i < (c ? 4 : 6); i++) for (j = -1; j < 4; j++) {
        var x = x0 + i * w, y = j * h + (i % 2 ? h / 2 : 0) + 20;
        if (y > 540 || y + h < 0) continue;              // outside the slide: it would only make the file heavier
        a += drop(x, y + h / 2, w * 0.44, h * 0.46, 10); b += drop(x, y + h / 2, w * 0.27, h * 0.3, 6); d += drop(x, y + h / 2, w * 0.12, h * 0.15, 4);
      }
      return [F(a, T.a1, 0.92, 0.06), F(b, T.a2, 0.98, 0.08), F(d, T.a3, 1, 0.1)];
    }],
    swiss: ['Shveytsariya', function (T, c) {
      var x = 960, y = 540, u = c ? 1 : 1.12, l = '', i;
      for (i = 0; i < 9; i++) l += rect(c ? 560 : 30, 60 + i * 15, (c ? 130 : 180) - i * 8, 3);
      return [F(band(x, y, 0.1, 150 * u, PI, PI * 1.5, 14), T.a1, 1, 0.07), F(band(x, y, 205 * u, 285 * u, PI, PI * 1.5, 18), T.a2, 0.95, 0.05), F(band(x, y, 340 * u, 372 * u, PI, PI * 1.5, 18), T.a1, 0.95, 0.06), F(l, T.a2, 0.85, 0.07), F(ell(880, 88, 32), T.a1, 1, 0.07)];
    }],
    bubbles: ['Shisha', function (T, c) {
      var k = c ? 1 : 1.2;
      return [F(ell(850, 190, 170 * k), T.a1, 0.32, 0.05), F(ell(690, 330, 135 * k), T.a2, 0.42, 0.06), F(ell(900, 430, 110 * k), T.a3, 0.45, 0.06), F(ell(640, 130, 58 * k), T.a3, 0.4, 0.06), F(ell(760, 480, 46 * k), T.a1, 0.75, 0.07), F(ell(560, 470, 26 * k), T.a2, 0.85, 0.08), S(ell(850, 190, 170 * k) + ell(690, 330, 135 * k), T.card, 2.5, 0.9, 0.12)];
    }],
    halftone: ['Nuqtalar', function (T, c) {
      var a = '', b = '', x, y, s = c ? 25 : 36;
      for (x = c ? 515 : 15; x < 965; x += s) for (y = 12; y < 540; y += s) {
        var v = (Math.sin(x / 92) + Math.sin(y / 74 + x / 140) + 2) / 4, r = Math.max(0, (v - 0.22) * s * 0.62);
        if (c) r *= Math.min(1, (x - 490) / 150);
        if (r > 1.2) { if (v > 0.8) b += regular2(x, y, r); else a += regular2(x, y, r); }
      }
      function regular2(q, w, r) { return poly(regular(q, w, r, 6, 0.3), true); }
      return [F(a, T.a1, 0.8, 0.09), F(b, T.a2, 1, 0.11)];
    }],
    temple: ['Ustunlar', function (T, c) {
      var x0 = c ? 545 : 470, w = c ? 370 : 450, p = '', f = '', i, k = 5, cw = w * 0.1;
      var base = rect(x0 - 22, 462, w + 44, 20) + rect(x0 - 40, 486, w + 80, 54), roof = poly([[x0 - 30, 178], [x0 + w / 2, 72], [x0 + w + 30, 178]], true), beam = rect(x0 - 14, 188, w + 28, 26);
      for (i = 0; i < k; i++) { var x = x0 + i * (w - cw) / (k - 1); p += rect(x, 232, cw, 214); f += rect(x - 7, 218, cw + 14, 13) + rect(x - 7, 447, cw + 14, 13); [0.3, 0.6].forEach(function (u) { f += rect(x + cw * u, 240, 2.5, 198); }); }
      return [F(roof, T.a2, 0.92, 0.07), F(ell(x0 + w / 2, 142, 18), T.a1, 1, 0.1), F(beam + base, T.a1, 0.85, 0.07), F(p, T.a1, 0.36, 0.05), F(f, T.a1, 0.8, 0.07)];
    }],
    origami: ['Origami', function (T, c) {
      var r = rng(23), x0 = c ? 520 : 0, nx = c ? 5 : 9, ny = 5, P = [], i, j, g = ['', '', '', ''];
      for (j = 0; j <= ny; j++) { P[j] = []; for (i = 0; i <= nx; i++) P[j][i] = [x0 + i * (960 - x0) / nx + (i && i < nx ? (r() - 0.5) * 52 : 0) + (c && !i ? 40 - (j % 2) * 60 : 0), j * 540 / ny + (j && j < ny ? (r() - 0.5) * 52 : 0)]; }
      for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) { g[Math.floor(r() * 4)] += poly([P[j][i], P[j][i + 1], P[j + 1][i]], true); g[Math.floor(r() * 4)] += poly([P[j][i + 1], P[j + 1][i + 1], P[j + 1][i]], true); }
      return [F(g[0], T.a1, 0.85, 0.07), F(g[1], T.a2, 0.85, 0.07), F(g[2], T.a3, 0.8, 0.06), F(g[3], T.a1, 0.4, 0.03)];
    }],
    turbines: ['Shamol', function (T, c) {
      var pole = '', blade = '', hub = '';
      function mill(x, y, s, a) {
        pole += poly([[x - 3.5 * s, y], [x + 3.5 * s, y], [x + 8 * s, 545], [x - 8 * s, 545]], true); hub += ell(x, y, 9 * s);
        for (var i = 0; i < 3; i++) { var t = a + i * 2 * PI / 3, C = Math.cos(t), D0 = Math.sin(t), at = function (u, o) { return [x + s * (C * u - D0 * o), y + s * (D0 * u + C * o)]; }; blade += poly([at(4, -4), at(30, -12), at(122, -2), at(122, 2), at(4, 5)], true); }
      }
      if (c) { mill(740, 205, 1.15, 0.35); mill(885, 300, 0.8, 1.1); mill(600, 330, 0.62, 0.8); } else { mill(800, 190, 1.4, 0.35); mill(130, 330, 0.9, 1.1); mill(560, 350, 0.75, 0.8); }
      var x0 = c ? 490 : -10, hill = function (y, k, q) { var p = []; for (var i = 0; i <= 6; i++) p.push([x0 + i * (980 - x0) / 6, y + Math.sin(i * 1.1 + q) * k + (c && i < 2 ? (560 - y) * (i ? 0.35 : 1) : 0)]); return smooth(p) + L(980, 560) + L(x0, 560) + ' Z'; };
      return [F(ell(870, 105, c ? 62 : 80), T.a2, 0.9, 0.1), F(pole, T.a1, 0.75, 0.08), F(blade, T.a1, 0.95, 0.1), F(hub, T.a2, 1, 0.12), F(hill(430, 22, 0), T.a3, 0.4, 0.05), F(hill(478, 18, 2), T.a1, 0.75, 0.06)];
    }],
    arches: ['Ravoqlar', function (T, c) {
      var out = [];
      function arch(x, w, top, col, hi, lo) { var r = w / 2; return F(poly([[x, 545]].concat(arc(x + r, top + r, r, PI, 2 * PI, 14)).concat([[x + w, 545]]), true), col, hi, lo); }
      var k = c ? 0 : -40;
      out.push(F(ell(c ? 585 : 90, 120, 44), T.a2, 0.95, 0.1));
      out.push(arch(700 + k, 250, 70, T.a1, 0.9, 0.06), arch(738 + k, 174, 118, T.a2, 0.95, 0.06), arch(774 + k, 102, 166, T.bg, 1, 0.25));
      out.push(arch(545 + k, 190, 270, T.a3, 0.9, 0.07), arch(580 + k, 120, 312, T.bg, 0.9, 0.2));
      out.push(arch(604 + k, 72, 350, T.a1, 0.85, 0.07));
      return out;
    }]
  };
  Object.keys(ART).forEach(function (k) { PRO.addArt(k, ART[k]); });

  /* ---------------------------------------------------------------- 2) themes (same columns as in js/76) */
  var MORE = [
    ['medic', 'Tibbiyot', '#FFF8F8', '#4A1020', '#6E4048', '#CF2E46', '#F2A1A8', '#2A8C9C', '#FFFFFF', 'Montserrat', 'Inter', 'pulse'],
    ['algebra', 'Matematika', '#F7F7FC', '#1E1B4B', '#4B4A6B', '#5B4BD6', '#E58A2B', '#16A394', '#FFFFFF', 'Space Grotesk', 'DM Sans', 'functions'],
    ['atom', 'Atom', '#0C1A1F', '#FFFFFF', '#B5CBD1', '#FFC24B', '#3FD0E0', '#FF7A66', '#142A31', 'Space Grotesk', 'DM Sans', 'atom'],
    ['reef', 'Dengiz', '#06283A', '#F2FBFF', '#B2D2DE', '#4FD8E8', '#FF9B82', '#FFE08A', '#0D3A52', 'Poppins', 'Inter', 'waves'],
    ['summit', 'Cho\'qqi', '#F3F6FA', '#1B2C44', '#4C5D74', '#3E6FA8', '#F0925A', '#6BA58A', '#FFFFFF', 'Montserrat', 'Inter', 'peaks'],
    ['vinyl', 'Musiqa', '#17111C', '#FFF6EC', '#D3C4D0', '#FF8A5C', '#FFD166', '#7AD7C8', '#261B2E', 'Poppins', 'DM Sans', 'vinyl'],
    ['arena', 'Stadion', '#101A12', '#FFFFFF', '#BCC9BE', '#C6F24E', '#4FD1C5', '#FF8B5C', '#1B2A1E', 'Montserrat', 'Inter', 'track'],
    ['citrus', 'Sitrus', '#FFFBEE', '#3F2E0B', '#6B5A35', '#C2620C', '#F4B02A', '#5E9A3C', '#FFFFFF', 'Poppins', 'DM Sans', 'citrus'],
    ['atlas', 'Atlas', '#FDF6F3', '#3C0F2C', '#684457', '#B3205E', '#E9A21F', '#1F7F8C', '#FFFFFF', 'Playfair Display', 'Lora', 'ikat'],
    ['swiss', 'Minimal pro', '#FFFFFF', '#0B0B0C', '#45464A', '#E5261F', '#0B0B0C', '#8A8D93', '#F4F4F5', 'Inter', 'Inter', 'swiss'],
    ['glass', 'Shisha', '#F4F6FF', '#1C1F4A', '#51557A', '#5661F2', '#E86BC0', '#29BFD6', '#FFFFFF', 'Plus Jakarta Sans', 'Inter', 'bubbles'],
    ['matrix', 'Matritsa', '#0D1210', '#F3FFF7', '#B4C7BB', '#5BE38B', '#D7F25C', '#57C7FF', '#17201B', 'Space Grotesk', 'DM Sans', 'halftone'],
    ['justice', 'Adolat', '#F8F6F1', '#22252E', '#555A66', '#8A6A2F', '#3B4A6B', '#A14A3B', '#FFFFFF', 'Playfair Display', 'Lora', 'temple'],
    ['origami', 'Origami', '#FFF8F5', '#3A2353', '#645074', '#7A4FC9', '#FF8F70', '#37B6A5', '#FFFFFF', 'Poppins', 'DM Sans', 'origami'],
    ['energy', 'Energiya', '#F2FAF7', '#0D3B36', '#42655F', '#0E8C7F', '#F5B82E', '#4F86E8', '#FFFFFF', 'Montserrat', 'Inter', 'turbines'],
    ['arch', 'Ravoq', '#FAF3EC', '#4A2A20', '#73574B', '#B8573A', '#E3A587', '#6F8466', '#FFFFFF', 'Lora', 'Inter', 'arches']
  ];
  MORE.forEach(PRO.addTheme);
  // the sections of the menu: a design may stand in two of them
  PRO.groups = [
    ['edu', 'Ta\'lim', ['sunrise', 'library', 'algebra', 'atom', 'bauhaus', 'origami', 'summit']],
    ['science', 'Fan va tibbiyot', ['medic', 'labor', 'atom', 'algebra', 'orbit', 'botanic']],
    ['tech', 'Texnologiya', ['neural', 'chip', 'matrix', 'glass', 'blueprint', 'energy']],
    ['biz', 'Biznes', ['market', 'swiss', 'glass', 'world', 'city', 'justice']],
    ['nature', 'Tabiat', ['botanic', 'terrain', 'reef', 'summit', 'energy', 'citrus']],
    ['art', 'Ijod va sport', ['aurora', 'vinyl', 'arena', 'bauhaus', 'origami', 'arch']],
    ['culture', 'Madaniyat', ['girih', 'atlas', 'library', 'deco', 'justice', 'arch']]
  ];

  /* ---------------------------------------------------------------- 3) calm blocks */
  var P = KIT.parts, T = P.T, R = P.R, C = P.C, U = PRO.u, str = U.str, obj = U.obj, row2 = U.row2, mix = U.mix;
  function lines(e) { return (Array.isArray(e.items) ? e.items : str(e.text).split(/\n+/)).map(function (t) { return str(t && (t.text || t.title) || t).trim(); }).filter(Boolean).slice(0, 6); }
  // two sides next to each other on the page colour: a thin line between them, no coloured halves
  KIT.addItem('compare', 'cards', 'Tinch taqqoslash', [864, 330], function (o, S0) {
    var it = U.list(o, [{ title: 'Birinchi', items: ['Kuchli tomoni', 'Zaif tomoni', 'Qachon kerak'] }, { title: 'Ikkinchi', items: ['Kuchli tomoni', 'Zaif tomoni', 'Qachon kerak'] }]).slice(0, 2).map(obj), g = 64, w = (o.width - g) / 2, out = [], fs = 23, made;
    var LS = it.map(lines), y0 = o.top + 78, room = o.height - 78;
    for (; fs >= 14; fs--) {                              // one letter size for both sides
      made = LS.map(function (a) { return a.map(function (t) { return T(t, 0, 0, w - 30, 400, fs, { fontFamily: S0.fontBody, fill: S0.ink, lineHeight: 1.25, role: 'body', minFs: 8 }); }); });
      if (made.every(function (a) { return a.reduce(function (s, q) { return s + q.height + 12; }, 0) <= room; })) break;
    }
    out.push(R(o.left + o.width / 2 - 0.75, o.top + 4, 1.5, o.height - 8, { fill: S0.border, role: 'bar' }));
    it.forEach(function (e, i) {
      var x = o.left + i * (w + g), col = i ? S0.accent2 : S0.accent, y = y0, free = room - made[i].reduce(function (s, q) { return s + q.height; }, 0), gap = Math.max(10, Math.min(24, free / Math.max(1, made[i].length)));
      out.push(R(x, o.top + 6, 40, 5, { fill: col, rx: 2, role: 'accent' }));
      out.push(T(e.title || '', x, o.top + 20, w, 46, 28, { fontFamily: S0.fontTitle, fontWeight: 'bold', fill: S0.ink, role: 'title', minFs: 16 }));
      made[i].forEach(function (q) { q.left = n(x + 30); q.top = n(y); out.push(C(x + 2, y + fs * 0.45, 10, { fill: col, role: 'dot' })); out.push(q); y += q.height + gap; });
    });
    return out;
  });
  // tiles of different size (3-5): the first one is the important one
  KIT.addItem('bento', 'cards', 'Bento', [864, 340], function (o, S0) {
    var it = U.list(o, ['Asosiy fikr', 'Ikkinchi', 'Uchinchi', 'To\'rtinchi'].map(function (t) { return { title: t, text: 'Qisqa izoh yozing.' }; })).slice(0, 5).map(obj), g = 16, W = o.width, H = o.height, h2 = (H - g) / 2, a = W * 0.44, b = W - a - g, B;
    if (it.length <= 1) B = [[0, 0, W, H]];
    else if (it.length === 2) B = [[0, 0, W * 0.58, H], [W * 0.58 + g, 0, W * 0.42 - g, H]];
    else if (it.length === 3) B = [[0, 0, a, H], [a + g, 0, b, h2], [a + g, h2 + g, b, h2]];
    else if (it.length === 4) B = [[0, 0, a, H], [a + g, 0, b, h2], [a + g, h2 + g, (b - g) / 2, h2], [a + g + (b + g) / 2, h2 + g, (b - g) / 2, h2]];
    else { var c3 = (W - 2 * g) / 3; B = [[0, 0, c3 * 2 + g, h2], [2 * (c3 + g), 0, c3, h2], [0, h2 + g, c3, h2], [c3 + g, h2 + g, c3, h2], [2 * (c3 + g), h2 + g, c3, h2]]; }
    var out = [];
    it.forEach(function (e, i) {
      var q = B[i], x = o.left + q[0], y = o.top + q[1], w = q[2], h = q[3], p = 20, big = h > 250, y1 = y + p, num = str(e.number), full = e.title && e.text;
      out.push(R(x, y, w, h, { fill: i ? S0.card : S0.highlight, rx: Math.max(12, S0.radius), stroke: i ? S0.border : S0.accent, strokeWidth: i ? S0.borderW : 1.5, shadow: S0.shadow, role: 'frame' }));
      if (num) { var N = T(num, x + p, y1, w - 2 * p, big ? 96 : 48, big ? 72 : 38, { fontFamily: S0.fontTitle, fontWeight: 'bold', fill: S0.accent, lineHeight: 1, role: 'number', minFs: 18 }); out.push(N); y1 += N.height + 6; }
      else if (e.icon && (big || h > 150)) { var d = big ? 52 : 30; out.push({ type: 'icon', icon: e.icon, left: x + p, top: y1, width: d, height: d, fill: S0.accent, ssRole: 'icon' }); y1 += d + (big ? 16 : 8); }
      var t = T(e.title || e.text || '', x + p, y1, w - 2 * p, (y + h - p - y1) * (full ? 0.5 : 1), big ? 32 : 23, { fontFamily: S0.fontTitle, fontWeight: 'bold', fill: S0.ink, lineHeight: 1.14, role: 'title', minFs: 13 });
      out.push(t); y1 = t.top + t.height + 8;
      if (full) out.push(T(e.text, x + p, y1, w - 2 * p, y + h - p + 6 - y1, big ? 25 : 20, { fontFamily: S0.fontBody, fill: S0.muted, lineHeight: 1.28, role: 'body' }));
    });
    return out;
  });
  // 2-4 key numbers in one row, open, one letter size
  KIT.addItem('metrics', 'cards', 'Raqamlar qatori', [864, 260], function (o, S0) {
    var it = U.list(o, [1, 2, 3].map(function (i) { return { number: '00%', title: i + '-ko\'rsatkich nomi' }; })).slice(0, 4).map(obj), k = it.length, g = 36, w = (o.width - g * (k - 1)) / k, cols = [S0.accent, S0.accent2, S0.accent3], out = [], fs = 84;
    it.forEach(function (e) { fs = Math.min(fs, T(str(e.number || e.value || '—'), 0, 0, w, 100, 84, { fontFamily: S0.fontTitle, fontWeight: 'bold', lineHeight: 1, minFs: 22 }).fontSize); });
    it.forEach(function (e, i) {
      var x = o.left + i * (w + g), y = o.top;
      out.push(R(x, y, w, 3, { fill: cols[i % 3], rx: 1, role: 'accent' }));
      out.push(T(str(e.number || e.value || '—'), x, y + 18, w, 104, fs, { fontFamily: S0.fontTitle, fontWeight: 'bold', fill: S0.ink, lineHeight: 1, valign: 'middle', role: 'number', minFs: 22 }));
      row2(out, { title: e.title || e.label, text: e.title || e.label ? e.text : '' }, x, y + 132, w, o.height - 132, S0, 24);
    });
    return out;
  });
  // a winding road with 3-6 stops, the texts stand above and below it in turn
  KIT.addItem('roadmap', 'cards', 'Yo\'l xaritasi', [864, 340], function (o, S0) {
    var it = U.list(o, [1, 2, 3, 4].map(function (i) { return { title: i + '-bosqich', text: 'Qisqa izoh yozing.' }; })).slice(0, 6).map(obj), k = it.length, sw = o.width / k, cy = o.top + o.height / 2, A = 26, up = [], dn = [], i, out = [], m = 40;
    function yAt(x) { return cy - A * Math.cos((x - o.left - sw / 2) / sw * PI); }
    for (i = 0; i <= m; i++) { var x = o.left + o.width * i / m, y = yAt(x); up.push([x, y - 7]); dn.unshift([x, y + 7]); }
    out.push(U.pathEl(poly(up.concat(dn), true), mix(S0.accent, S0.bg, 0.55), 'link'));
    it.forEach(function (e, j) {
      var cx = o.left + sw * (j + 0.5), y1 = yAt(cx), above = j % 2 === 0, d = 46, w = Math.min(o.width, k > 3 ? sw * 1.5 : sw) - 24, tx = Math.max(o.left, Math.min(o.left + o.width - w, cx - w / 2)), h = above ? y1 - d / 2 - 12 - o.top : o.top + o.height - (y1 + d / 2 + 12);
      out.push(C(cx - d / 2, y1 - d / 2, d, { fill: S0.accent, stroke: S0.bg, strokeWidth: 4, role: 'dot' }));
      out.push(T(str(e.number || e.year || j + 1), cx - d / 2, y1 - d / 2, d, d, 19, { fontFamily: S0.fontTitle, fontWeight: 'bold', fill: S0.onAccent, textAlign: 'center', valign: 'middle', role: 'number', minFs: 9 }));
      var a = T(e.title || e.text || '', tx, 0, w, h * (e.title && e.text ? 0.5 : 1), 21, { fontFamily: S0.fontTitle, fontWeight: 'bold', fill: S0.ink, textAlign: 'center', lineHeight: 1.15, role: 'title', minFs: 13 });
      var b = e.title && e.text ? T(e.text, tx, 0, w, h - a.height - 5, 17, { fontFamily: S0.fontBody, fill: S0.muted, textAlign: 'center', lineHeight: 1.25, role: 'body' }) : null, H = a.height + (b ? 5 + b.height : 0);
      a.top = n(above ? o.top + h - H : o.top + o.height - h); out.push(a);
      if (b) { b.top = n(a.top + a.height + 5); out.push(b); }
    });
    return out;
  });
  // something that comes back to its start: a ring with arrows at the left, the numbered steps at the right
  KIT.addItem('cycle', 'cards', 'Sikl', [864, 340], function (o, S0) {
    var it = U.list(o, [1, 2, 3, 4].map(function (i) { return { title: i + '-bosqich', text: 'Qisqa izoh yozing.' }; })).slice(0, 6).map(obj), k = it.length, d = 52, D0 = Math.min(o.height, o.width * 0.42), r = D0 / 2 - d / 2, cx = o.left + D0 / 2, cy = o.top + o.height / 2, out = [], cols = [S0.accent, S0.accent2, S0.accent3], step = 2 * PI / k, pad = (d / 2 + 9) / r;
    it.forEach(function (e, i) {                          // the arrows between the stops
      var a0 = -PI / 2 + i * step + pad, a1 = a0 + step - 2 * pad - 0.1, q = arc(cx, cy, r, a1, a1, 1)[0], tip = [cx + r * Math.cos(a1 + 0.13), cy + r * Math.sin(a1 + 0.13)];
      out.push(U.pathEl(band(cx, cy, r - 2.5, r + 2.5, a0, a1, 10) + poly([[q[0] + 10 * Math.cos(a1), q[1] + 10 * Math.sin(a1)], tip, [q[0] - 10 * Math.cos(a1), q[1] - 10 * Math.sin(a1)]], true), mix(S0.ink, S0.bg, 0.55), 'link'));
    });
    it.forEach(function (e, i) {
      var a = -PI / 2 + i * step, x = cx + r * Math.cos(a), y = cy + r * Math.sin(a), f = cols[i % 3];
      out.push(C(x - d / 2, y - d / 2, d, { fill: f, role: 'dot' }));
      out.push(T(str(i + 1), x - d / 2, y - d / 2, d, d, 23, { fontFamily: S0.fontTitle, fontWeight: 'bold', fill: U.lum(f) > 0.32 ? '#101418' : '#FFFFFF', textAlign: 'center', valign: 'middle', role: 'number' }));
    });
    if (o.title) out.push(T(o.title, cx - r * 0.62, cy - r * 0.45, r * 1.24, r * 0.9, 24, { fontFamily: S0.fontTitle, fontWeight: 'bold', fill: S0.ink, textAlign: 'center', valign: 'middle', role: 'title', minFs: 13 }));
    var lx = o.left + D0 + 44, h = Math.min(96, o.height / k), t0 = o.top + (o.height - h * k) / 2;
    it.forEach(function (e, i) {
      out.push(T(('0' + (i + 1)).slice(-2), lx, t0 + i * h + 4, 44, 32, 22, { fontFamily: S0.fontTitle, fontWeight: 'bold', fill: S0.accent, role: 'number', minFs: 13 }));
      row2(out, e, lx + 50, t0 + i * h + 4, o.left + o.width - lx - 50, h - 10, S0, 21);
    });
    return out;
  });

  /* ---------------------------------------------------------------- 4) ready slides and their sections */
  function hd(tag, title) { return { item: 'header', left: 48, top: 36, width: 864, height: 92, eyebrow: tag, title: title }; }
  function bx(item, top, h, more) { return Object.assign({ item: item, left: 48, top: top, width: 864, height: h }, more || {}); }
  function its(k, w) { var a = []; for (var i = 1; i <= k; i++) a.push({ title: i + '-' + w, text: 'Qisqa izoh yozing.' }); return a; }
  PRO.LAYOUTS.push(
    ['compare', 'Tinch taqqoslash', [hd('Taqqoslash', 'Ikki yondashuv farqi'), bx('compare', 155, 330)]],
    ['bento3', 'Bento: 3 qism', [hd('Muhim', 'Asosiy fikr va ikki dalil'), bx('bento', 148, 344, { items: its(3, 'qism') })]],
    ['bento4', 'Bento: 4 qism', [hd('Tuzilishi', 'Mavzuning to\'rt qismi'), bx('bento', 148, 344, { items: its(4, 'qism') })]],
    ['bento5', 'Bento: 5 qism', [hd('Tuzilishi', 'Mavzuning besh qismi'), bx('bento', 148, 344, { items: its(5, 'qism') })]],
    ['metrics3', 'Raqamlar qatori', [hd('Natijalar', 'Asosiy ko\'rsatkichlar'), bx('metrics', 190, 250)]],
    ['roadmap4', 'Yo\'l xaritasi', [hd('Reja', 'Maqsadga olib boradigan yo\'l'), bx('roadmap', 145, 350, { items: its(4, 'bosqich') })]],
    ['roadmap5', 'Uzun yo\'l', [hd('Reja', 'Maqsadga olib boradigan yo\'l'), bx('roadmap', 145, 350, { items: its(5, 'bosqich') })]],
    ['cycle4', 'Sikl', [hd('Jarayon', 'Bosqichlar qayta-qayta takrorlanadi'), bx('cycle', 145, 350, { items: its(4, 'bosqich') })]],
    ['cycle5', 'Katta sikl', [hd('Jarayon', 'Bosqichlar qayta-qayta takrorlanadi'), bx('cycle', 145, 350, { items: its(5, 'bosqich') })]]
  );
  PRO.layoutGroups = [
    ['Boshlash va xulosa', ['plan', 'idea', 'task', 'final', 'quote']],
    ['Fikrlar', ['columns', 'bento3', 'bento4', 'bento5', 'three', 'four', 'mind4', 'mind6', 'split']],
    ['Taqqoslash', ['compare', 'two', 'table', 'versus']],
    ['Jarayon va vaqt', ['roadmap4', 'roadmap5', 'cycle4', 'cycle5', 'flow4', 'flow6', 'timeline4', 'timeline5', 'stairs', 'pyramid']],
    ['Raqamlar', ['metrics3', 'stat', 'stats3', 'rings', 'chart']],
    ['Rasm bilan', ['photo']]
  ];
})();
