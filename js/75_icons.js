/* v104 — light vector icons (SVG) from the free Iconify API: no picture files, a few KB per icon.
 *
 *  - «Shakllar» menu: «Ikonkalar» search (lucide, tabler, phosphor, material…) — a tap adds the icon in the deck's
 *    accent colour;
 *  - AI: {"type":"icon","icon":"lucide:rocket","left":N,"top":N,"width":48,"height":48,"fill":"#hex"} — a wrong name
 *    falls back to the first search hit for its last part («rocket»);
 *  - an icon is a vector group (ssIcon = its name): it stays sharp at any size, takes any colour (SSIcons.recolor),
 *    and goes to PowerPoint as editable shapes.
 */
(function () {
  'use strict';
  if (window.SSIcons || typeof fabric === 'undefined') return;
  var API = 'https://api.iconify.design';
  var SETS = 'lucide,tabler,ph,fa6-solid,fa6-regular,fa6-brands,material-symbols,mdi';   // fa6 = Font Awesome Free (CC BY 4.0)
  var svgCache = {}, searchCache = {};
  var NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*:[a-z0-9]+(?:-[a-z0-9]+)*$/;

  function okColor(c) { return typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c) ? c : null; }
  function accent() {
    try {
      var objs = canvas.getObjects();
      for (var i = 0; i < objs.length; i++) {
        var o = objs[i];
        if (o.type === 'textbox' && (o.fontSize || 0) >= 28 && okColor(o.fill)) return o.fill;   // the title colour
      }
    } catch (e) {}
    return '#4f46e5';
  }
  function fetchText(url) {
    return fetch(url, { mode: 'cors', credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
  }
  function search(q, limit) {
    q = String(q || '').trim().toLowerCase().slice(0, 60);
    if (!q) return Promise.resolve([]);
    var key = q + '|' + (limit || 48);
    if (searchCache[key]) return Promise.resolve(searchCache[key]);
    return fetch(API + '/search?query=' + encodeURIComponent(q) + '&limit=' + (limit || 48) + '&prefixes=' + SETS, { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : { icons: [] }; })
      .then(function (j) { var l = (j && j.icons || []).filter(function (n) { return NAME_RE.test(n); }); searchCache[key] = l; return l; })
      .catch(function () { return []; });
  }
  function svgOf(name) {
    if (svgCache[name]) return Promise.resolve(svgCache[name]);
    var p = name.split(':');
    return fetchText(API + '/' + p[0] + '/' + p[1] + '.svg?height=96').then(function (t) {
      if (!/^\s*<svg[\s>]/i.test(t) || t.length > 60000) throw new Error('not an icon');
      svgCache[name] = t; return t;
    });
  }
  /** name ('lucide:rocket' or 'rocket') -> {name, svg}; a wrong name -> first search hit */
  function resolve(name) {
    name = String(name || '').trim().toLowerCase().replace(/\s+/g, '-');
    var tryName = NAME_RE.test(name) ? svgOf(name).then(function (s) { return { name: name, svg: s }; }) : Promise.reject(0);
    return tryName.catch(function () {
      var word = name.split(':').pop().replace(/-/g, ' ');
      return search(word, 1).then(function (l) {
        if (!l.length) throw new Error('icon not found: ' + name);
        return svgOf(l[0]).then(function (s) { return { name: l[0], svg: s }; });
      });
    });
  }
  function paint(o, color) {
    var parts = o.type === 'group' ? o.getObjects() : [o];
    parts.forEach(function (p) {
      if (p.fill && p.fill !== 'none' && p.fill !== 'transparent') p.set('fill', color);
      if (p.stroke && p.stroke !== 'none') p.set('stroke', color);
    });
    o.ssIconColor = color;
    o.dirty = true;
  }
  function toFabric(svg, name, opt) {
    return new Promise(function (res) {
      fabric.loadSVGFromString(svg.replace(/currentColor/g, '#000000'), function (objs, o) {
        if (!objs || !objs.length) return res(null);
        var g = fabric.util.groupSVGElements(objs, o);
        var w = opt.width || opt.size || 64, h = opt.height || w;
        var k = Math.min(w / (g.width || 1), h / (g.height || 1));
        g.set({ left: opt.left != null ? opt.left : 100, top: opt.top != null ? opt.top : 100, scaleX: k, scaleY: k,
          opacity: typeof opt.opacity === 'number' ? opt.opacity : 1, angle: opt.angle || 0 });
        g.ssIcon = name;
        paint(g, okColor(opt.fill || opt.color) || accent());
        try { if (typeof ensureObjectId === 'function') ensureObjectId(g); } catch (e) {}
        res(g);
      });
    });
  }
  function make(name, opt) {
    return resolve(name).then(function (r) { return toFabric(r.svg, r.name, opt || {}); });
  }
  /** add to the open slide (from the menu) */
  function add(name) {
    var c = window.canvas; if (!c) return;
    var W = c.getWidth() / (c.getZoom() || 1), H = c.getHeight() / (c.getZoom() || 1);
    return make(name, { left: W / 2 - 40, top: H / 2 - 40, width: 80 }).then(function (g) {
      if (!g) return;
      c.add(g); c.setActiveObject(g); c.requestRenderAll();
      try { saveCurrentSlideState(); recordGlobalState(); } catch (e) {}
      var m = document.getElementById('shapesMenu'); if (m) m.style.display = 'none';
    }).catch(function () { try { showToast('Ikonka yuklanmadi', 'error'); } catch (e) {} });
  }
  window.SSIcons = { search: search, make: make, add: add, recolor: function (o, c) { if (o && o.ssIcon && okColor(c)) { paint(o, c); } } };

  // keep the name and colour when saved
  (function () {
    var P = fabric.Object.prototype, to = P.toObject;
    if (P.__ssIcon) return; P.__ssIcon = true;
    P.toObject = function () {
      var out = to.apply(this, arguments);
      if (this.ssIcon) { out.ssIcon = this.ssIcon; out.ssIconColor = this.ssIconColor; }
      return out;
    };
  })();

  // AI element {"type":"icon"}
  var tries = 0;
  (function hook() {
    var prev = window.parseElementToFabric;
    if (typeof prev !== 'function') { if (++tries < 100) setTimeout(hook, 100); return; }
    if (prev.__ssIcon) return;
    var w = async function (el) {
      if (el && (el.type === 'icon' || el.type === 'svg_icon')) {
        try {
          // never hold the slide for long: a slow / blocked icon is skipped after 4 s
          var ic = await Promise.race([make(el.icon || el.name || el.query || '', el), new Promise(function (r) { setTimeout(function () { r(null); }, 4000); })]);
          if (ic && el.ssKit) ['ssKit', 'ssRole', 'ssKitItem', 'ssKitStyle'].forEach(function (k) { if (el[k]) ic[k] = el[k]; });   // v130: a card's own icon
          return ic;
        } catch (e) { console.warn('icon:', e && e.message); return null; }
      }
      return prev.apply(this, arguments);
    };
    w.__ssIcon = true;
    Object.keys(prev).forEach(function (k) { w[k] = prev[k]; });
    window.parseElementToFabric = w;
    try { parseElementToFabric = w; } catch (e) {}
  })();

  // v116: the AI sometimes puts a card's icon and its title at the SAME place (card.left+24, card.top+24) — the
  // title was drawn over the icon. A text that starts on an icon moves to the icon's right (its right edge stays);
  // when that leaves it too narrow, it goes under the icon.
  function bbox(o) {
    var w = (o.width || 0) * (o.scaleX || 1), h = (o.height || 0) * (o.scaleY || 1), l = o.left || 0, t = o.top || 0;
    if (o.originX === 'center') l -= w / 2;
    if (o.originY === 'center') t -= h / 2;
    return { l: l, t: t, r: l + w, b: t + h, w: w, h: h };
  }
  function fixIconOverlaps(c) {
    var moved = false;
    try {
      var objs = c.getObjects();
      var icons = objs.filter(function (o) { return o && o.ssIcon && o.visible !== false && !(Math.abs((o.angle || 0) % 360) > 0.5); });
      if (!icons.length) return false;
      objs.forEach(function (t) {
        if (!t || t.type !== 'textbox' || t.isEditing || !String(t.text || '').trim() || Math.abs((t.angle || 0) % 360) > 0.5) return;
        if (t.originX === 'center') return;
        icons.forEach(function (ic) {
          var a = bbox(ic), b = bbox(t);
          var ox = Math.min(a.r, b.r) - Math.max(a.l, b.l), oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
          if (ox <= 3 || oy <= 3) return;
          if (b.l < a.l - 12 || b.l >= a.r) return;          // only a text that STARTS on the icon (not a wide text box under it)
          if (b.h > a.h * 4 && b.t < a.t - 4) return;        // a big text block the icon sits inside on purpose
          var newL = Math.ceil(a.r + 14), newW = b.r - newL;
          if (newW >= 120) {
            t.set({ left: newL, width: newW / (t.scaleX || 1) });
          } else {
            t.set({ top: Math.ceil(a.b + 10) });
          }
          try { t.initDimensions(); } catch (e) {}
          t.setCoords(); moved = true;
        });
      });
    } catch (e) { console.warn('icon overlap:', e); }
    return moved;
  }
  window.SSIcons.fixOverlaps = fixIconOverlaps;
  function aiBusy() {
    try { return !!(window.isAiStreaming || window.isAiApplyingCommands || (typeof isAiStreaming !== 'undefined' && isAiStreaming) || (typeof isAiApplyingCommands !== 'undefined' && isAiApplyingCommands)); } catch (e) { return false; }
  }
  (function watchAdds() {
    var c = window.canvas; if (!c || !c.on) return setTimeout(watchAdds, 300);
    var tm = null;
    c.on('object:added', function (e) {
      var o = e && e.target;
      if (!o || !(o.ssIcon || o.type === 'textbox') || !aiBusy()) return;
      clearTimeout(tm);
      tm = setTimeout(function () {
        if (fixIconOverlaps(c)) {
          c.requestRenderAll();
          if (!aiBusy()) { try { saveCurrentSlideState(); } catch (e2) {} }
        }
      }, 120);
    });
  })();

  // a colour picked for a selected icon paints its strokes / fills
  function wrapColor() {
    var c = window.canvas; if (!c || !c.on) return setTimeout(wrapColor, 300);
    c.on('object:modified', function (e) {
      var o = e && e.target;
      if (o && o.ssIcon && okColor(o.fill) && o.fill !== o.ssIconColor && o.type === 'group') { paint(o, o.fill); c.requestRenderAll(); }
    });
  }
  wrapColor();

  /* ---------- «Shakllar» menu: icon search ---------- */
  var POPULAR = ['rocket', 'lightbulb', 'chart-bar', 'users', 'target', 'shield-check', 'globe', 'leaf', 'heart', 'star', 'book-open', 'graduation-cap',
    'briefcase', 'clock', 'calendar', 'map-pin', 'phone', 'mail', 'cpu', 'cloud', 'trending-up', 'dollar-sign', 'check-circle', 'award'];
  function cell(name) {
    var p = name.split(':');
    return '<button type="button" class="ss-ic" data-icon="' + name + '" title="' + name + '"><img loading="lazy" alt="" src="' + API + '/' + p[0] + '/' + p[1] + '.svg?height=28"></button>';
  }
  function fillMenu() {
    var menu = document.getElementById('shapesMenu');
    if (!menu || menu.querySelector('.ss-icons')) return;
    if (!document.getElementById('ssIconsCss')) {
      var st = document.createElement('style'); st.id = 'ssIconsCss';
      st.textContent = '.ss-icons{grid-column:1/-1;padding:6px 4px 8px;border-bottom:1px solid #e5e7eb;margin-bottom:6px}' +
        '.ss-icons .h{font:600 12px/1.3 inherit;color:#1f2937;margin-bottom:6px}' +
        '.ss-icons input{width:100%;box-sizing:border-box;height:34px;border:1px solid #d1d5db;border-radius:10px;padding:0 10px;font-size:14px}' +
        '.ss-icons .g{display:grid;grid-template-columns:repeat(auto-fill,minmax(40px,1fr));gap:4px;margin-top:8px;max-height:168px;overflow:auto}' +
        '.ss-icons .ss-ic{height:40px;border:1px solid #eef0f3;border-radius:10px;background:#fff;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer}' +
        '.ss-icons .ss-ic:hover{background:#eef2ff;border-color:#c7d2fe}.ss-icons .ss-ic img{width:24px;height:24px}';
      document.head.appendChild(st);
    }
    var box = document.createElement('div');
    box.className = 'ss-icons';
    box.innerHTML = '<div class="h">Ikonkalar (SVG — yengil, rangi o\'zgaradi)</div><input type="search" placeholder="Qidirish: rocket, school, money…">' +
      '<div class="g">' + POPULAR.map(function (n) { return cell('lucide:' + n); }).join('') + '</div>';
    menu.insertBefore(box, menu.firstChild);
    var inp = box.querySelector('input'), grid = box.querySelector('.g'), t = null;
    ['mousedown', 'click', 'touchstart'].forEach(function (ev) { box.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true }); });
    inp.addEventListener('input', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var q = inp.value.trim();
        if (!q) { grid.innerHTML = POPULAR.map(function (n) { return cell('lucide:' + n); }).join(''); return; }
        search(q, 48).then(function (l) { grid.innerHTML = l.length ? l.map(cell).join('') : '<div style="grid-column:1/-1;color:#6b7280;font-size:12px">Topilmadi</div>'; });
      }, 300);
    });
    grid.addEventListener('click', function (e) {
      var b = e.target.closest('[data-icon]'); if (!b) return;
      add(b.dataset.icon);
    });
  }
  var mt = 0;
  (function waitMenu() {
    var m = document.getElementById('shapesMenu');
    if (m && (m.dataset.v27 || mt > 50)) { fillMenu(); return; }
    if (++mt < 150) setTimeout(waitMenu, 100);
  })();
})();
