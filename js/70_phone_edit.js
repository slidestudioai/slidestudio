/* js/70_phone_edit.js (v102) — making slides BY HAND on a phone, as easy as on a computer.
 *
 * Before: touching a picture or a shape opened a big settings panel right over the slide, and a text had no quick
 * tools at all (the desktop ribbon had to be opened). Now, on a phone:
 *  - a selected object gets a toolbar at the bottom (in place of the page buttons): edit text, size, colour, bold,
 *    align, font, copy, layer order, delete, and «Sozlash» which opens the settings panel as a short bottom sheet;
 *  - the settings panel (MediaFx / ButtonFx) opens only from that toolbar;
 *  - the slide is lifted so the selected object stays visible above the toolbar / sheet.
 */
(function () {
  'use strict';
  if (window.__ssPhoneEdit) return;
  window.__ssPhoneEdit = true;

  var mq = window.matchMedia ? window.matchMedia('(max-width: 820px)') : null;
  function isPhone() {
    var touch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    return !!(mq && mq.matches && touch);
  }
  window.ssIsPhone = isPhone;

  var panelFor = null;          // the object whose settings panel the user opened from the toolbar
  var bar = null, sub = null, subKind = '';

  /** MediaFx / ButtonFx ask before opening: on a phone only when the user pressed «Sozlash» for THIS object. */
  window.ssPhoneHold = function (o) { return isPhone() && o !== panelFor; };
  window.ssPhonePanelClosed = function () { panelFor = null; setTimeout(sync, 0); };

  function cv() { return window.canvas; }
  function active() { try { return cv().getActiveObject(); } catch (e) { return null; } }
  function isText(o) { return !!o && (o.type === 'textbox' || o.type === 'i-text' || o.type === 'text') && !o.isButton && !o.isEmbed; }
  function isMediaObj(o) { try { return !!(window.MediaFx && MediaFx.isMedia(o)); } catch (e) { return false; } }
  function isButton(o) { return !!o && (o.isButton || (o.type === 'textbox' && o.linkUrl)); }
  function T(s) { try { return typeof window.t === 'function' ? window.t(s) : s; } catch (e) { return s; } }

  var COLORS = ['#111827', '#ffffff', '#6b7280', '#ef4444', '#f97316', '#f59e0b', '#22c55e', '#14b8a6', '#3b82f6', '#6366f1', '#a855f7', '#ec4899'];
  var FONTS = ['Roboto', 'Montserrat', 'Georgia', 'Pacifico', 'Caveat', 'Courier Prime', 'Impact', 'Arial'];

  function css() {
    if (document.getElementById('ssPhoneEditCss')) return;
    var st = document.createElement('style');
    st.id = 'ssPhoneEditCss';
    st.textContent =
      '#ssPhoneBar{position:fixed;left:0;right:0;bottom:0;z-index:9400;background:#fff;border-top:1px solid #e5e7eb;box-shadow:0 -6px 20px rgba(0,0,0,.08);' +
      'display:none;padding:6px 4px calc(6px + env(safe-area-inset-bottom,0px));font:12px/1.2 system-ui,sans-serif}' +
      '#ssPhoneBar.on{display:block}' +
      '#ssPhoneBar .pb-row{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}' +
      // v104: the primary row fits the screen — every main action is one thumb tap, no sideways scrolling
      '#ssPhoneBar .pb-row>button{flex:1 1 0;min-width:0;max-width:76px;padding:0 1px;font-size:10.5px;white-space:nowrap}' +
      '#ssPhoneBar .pb-row>button span:not(.material-symbols-outlined){overflow:hidden;text-overflow:ellipsis;max-width:100%}' +
      '#ssPhoneSub .tl{flex:0 0 auto;min-width:52px;height:46px;border:1px solid #e5e7eb;border-radius:12px;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:10.5px;padding:0 6px;color:#1f2937}' +
      '#ssPhoneSub .tl.on{background:#eef2ff;color:#4338ca;border-color:#c7d2fe}#ssPhoneSub .tl.danger{color:#dc2626}' +
      '#ssPhoneSub .tl .material-symbols-outlined{font-size:20px}' +
      '#ssPhoneSub .pb-size{flex:0 0 auto;min-width:40px;text-align:center;font-weight:600;align-self:center;font-size:15px}' +
      '#ssPhoneBar .pb-row::-webkit-scrollbar{display:none}' +
      '#ssPhoneBar button{flex:0 0 auto;min-width:54px;height:52px;border:0;background:transparent;border-radius:12px;color:#1f2937;' +
      'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font:inherit;padding:0 6px}' +
      '#ssPhoneBar button .material-symbols-outlined{font-size:22px}' +
      '#ssPhoneBar button:active,#ssPhoneBar button.on{background:#eef2ff;color:#4338ca}' +
      '#ssPhoneBar button.danger{color:#dc2626}#ssPhoneBar button.done{color:#4338ca;font-weight:600}' +
      '#ssPhoneBar .pb-size{flex:0 0 auto;min-width:34px;text-align:center;font-weight:600;align-self:center}' +
      '#ssPhoneSub{display:none;gap:8px;overflow-x:auto;padding:8px 8px 10px;border-bottom:1px solid #f1f5f9;scrollbar-width:none}' +
      '#ssPhoneSub.on{display:flex}#ssPhoneSub::-webkit-scrollbar{display:none}' +
      '#ssPhoneSub .sw{flex:0 0 auto;width:34px;height:34px;border-radius:50%;border:2px solid #e5e7eb;padding:0}' +
      '#ssPhoneSub .ft{flex:0 0 auto;height:36px;border:1px solid #e5e7eb;border-radius:18px;background:#fff;padding:0 14px;font-size:15px}' +
      '#ssPhoneSub .nd{flex:0 0 auto;width:40px;min-width:0;height:42px;padding:0;border:1px solid #e5e7eb;border-radius:12px;background:#fff;display:flex;align-items:center;justify-content:center;touch-action:none;-webkit-user-select:none;user-select:none}' +
      '#ssPhoneSub .nd:active{background:#eef2ff}' +
      '#ssPhoneSub .more{flex:0 0 auto;height:34px;border:1px solid #e5e7eb;border-radius:17px;background:#fff;padding:0 12px}' +
      'body.ss-phone-sel .bottom-controls-wrapper,body.ss-phone-sel .bottom-controls-wrapper *{visibility:hidden!important;pointer-events:none!important}' +
      '#canvasWrapper{transition:transform .18s ease}' +
      // the signed-in header (balance chip) was wider than a phone: «Izohlar» and «Do'st taklif» went off the screen
      '@media (max-width:430px){#ssLangBtn .material-symbols-outlined{display:none}}' +
      // v105: header buttons that do not fit are hidden by fitHeader() (by priority, from the real widths), and ONLY
      // those appear in the slide menu (☰) — before, «Do'st taklif» was in the header AND in the menu on most phones
      '#btnReferral.ss-hdr-off,#btnFeedback.ss-hdr-off,.header-actions>.ss-hdr-off,.ss-hdr-off{display:none!important}.ss-phone-menu{display:none}.ss-phone-menu.on{display:flex}' +
      // v105: on a phone the desktop ribbon (header «tune» button) only repeated the bottom toolbar (font, size, B/I/U,
      // align, layers…). It is gone; its few unique tools (shapes, table, chart, transition, background picture) are
      // in the tool row instead. The dark backdrop of the slide menu covers the WHOLE screen (header too).
      '@media (max-width:820px) and (pointer:coarse){.header-actions>.btn-ribbon-toggle,.btn-ribbon-toggle,#ribbonToolbar{display:none!important}' +
      '#mobileActionBar .ss-mab-dup{display:none!important}.sidebar-overlay{z-index:9990!important}}' +
      '@media (max-width:820px){.media-edit-bar{left:0!important;right:0!important;bottom:0!important;width:auto!important;max-height:46vh;overflow:auto;' +
      'border-radius:16px 16px 0 0!important;padding-bottom:calc(12px + env(safe-area-inset-bottom,0px))!important}}';
    document.head.appendChild(st);
  }

  function btn(icon, label, fn, cls) {
    return '<button type="button" class="' + (cls || '') + '" data-fn="' + fn + '"><span class="material-symbols-outlined">' + icon + '</span><span>' + label + '</span></button>';
  }
  // a tool inside the sub-row (secondary actions)
  function tool(icon, label, fn, cls) {
    return '<button type="button" class="tl ' + (cls || '') + '" data-fn="' + fn + '"><span class="material-symbols-outlined">' + icon + '</span>' + label + '</button>';
  }

  function ensureBar() {
    if (bar && bar.isConnected) return bar;
    css();
    bar = document.createElement('div');
    bar.id = 'ssPhoneBar';
    bar.innerHTML = '<div id="ssPhoneSub"></div><div class="pb-row"></div>';
    sub = bar.querySelector('#ssPhoneSub');
    // taps on the toolbar must not reach the canvas (it would drop the selection)
    ['mousedown', 'touchstart', 'pointerdown'].forEach(function (ev) { bar.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true }); });
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      e.preventDefault();
      if (b.dataset.nudge) return;            // (pointerdown da bajariladi — bosib turilsa takrorlanadi)
      if (b.dataset.fn) run(b.dataset.fn);
      else if (b.dataset.color) setColor(b.dataset.color);
      else if (b.dataset.font) setFont(b.dataset.font);
    });
    // aniq joylash: strelka / o'lcham tugmasi — bosib turilsa takrorlanadi
    var rep = null;
    var stopRep = function () { if (!rep) return; clearTimeout(rep.t); clearInterval(rep.i); rep = null; commit(); setTimeout(lift, 0); };
    bar.addEventListener('pointerdown', function (e) {
      var b = e.target.closest('[data-nudge]');
      if (!b) return;
      e.preventDefault();
      stopRep();
      var a = b.dataset.nudge, n = 0;
      nudge(a, 1);
      rep = { t: setTimeout(function () { rep.i = setInterval(function () { n++; nudge(a, n > 10 ? 5 : 1); }, 60); }, 350) };
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { bar.addEventListener(ev, stopRep); });
    document.body.appendChild(bar);
    return bar;
  }

  function commit() {
    var c = cv();
    try { c.requestRenderAll(); } catch (e) {}
    var i = window.activeIndex;
    var after = function () { try { refreshSlideThumb(i); } catch (e) {} };
    if (window.ssDeferSave) window.ssDeferSave(after);
    else { try { saveCurrentSlideState(); recordGlobalState(); } catch (e) {} after(); }
  }

  function openSub(kind) {
    ensureBar();
    if (subKind === kind) { closeSub(); return; }
    subKind = kind;
    var h = '';
    if (kind === 'color') {
      h = COLORS.map(function (c) { return '<button type="button" class="sw" data-color="' + c + '" style="background:' + c + '" aria-label="' + c + '"></button>'; }).join('') +
        '<button type="button" class="more" data-fn="colorMore">' + T('Boshqa rang') + '</button>';
    } else if (kind === 'move') {
      var nd = function (a, icon, label) { return '<button type="button" class="nd" data-nudge="' + a + '" aria-label="' + label + '"><span class="material-symbols-outlined">' + icon + '</span></button>'; };
      h = nd('l', 'arrow_back', '←') + nd('u', 'arrow_upward', '↑') + nd('d', 'arrow_downward', '↓') + nd('r', 'arrow_forward', '→') +
        nd('s', 'remove', T('Kichikroq')) + nd('b', 'add', T('Kattaroq')) +
        '<button type="button" class="nd" data-fn="center" aria-label="' + T("O'rtaga") + '"><span class="material-symbols-outlined">align_horizontal_center</span></button>';
    } else if (kind === 'size') {
      h = tool('text_decrease', T('Kichikroq'), 'smaller') + '<span class="pb-size"></span>' + tool('text_increase', T('Kattaroq'), 'bigger');
    } else if (kind === 'more') {
      var o = active();
      if (isText(o)) h += tool('format_bold', T('Qalin'), 'bold') + tool('format_italic', T('Qiya'), 'italic') + tool('format_align_left', T('Tekislash'), 'align');
      h += tool('flip_to_front', T('Oldinga'), 'front') + tool('flip_to_back', T('Orqaga'), 'back') +
        tool('align_horizontal_center', T("O'rtaga"), 'center') + tool('zoom_in', T('Yaqinlash'), 'zoom') + tool('check', T('Tayyor'), 'done');
    } else if (kind === 'font') {
      h = FONTS.map(function (f) { return '<button type="button" class="ft" data-font="' + f + '" style="font-family:\'' + f + '\'">' + f + '</button>'; }).join('');
    }
    sub.innerHTML = h;
    sub.classList.add('on');
    setTimeout(lift, 0);
  }
  function closeSub() { subKind = ''; if (sub) { sub.classList.remove('on'); sub.innerHTML = ''; } setTimeout(lift, 0); }

  function setColor(c) {
    var o = active(); if (!o) return;
    if (isText(o)) { try { applyTextStyle('fill', c); } catch (e) { o.set('fill', c); } }
    else { o.set('fill', c); o.dirty = true; }
    commit();
  }
  function setFont(f) {
    var o = active(); if (!o || !isText(o)) return;
    try { applyTextStyle('fontFamily', f); } catch (e) { o.set('fontFamily', f); }
    commit();
  }

  // kichik qadamlar bilan surish / o'lchamini o'zgartirish (barmoq bilan aniq qilish qiyin bo'lgan ish)
  function nudge(a, k) {
    var o = active(), c = cv();
    if (!o || o.lockMovementX) return;
    var step = k || 1;                                   // v104: 1 slide px per tap (hold: 1, then 5)
    if (a === 'l' || a === 'r' || a === 'u' || a === 'd') {
      var dx = a === 'l' ? -step : a === 'r' ? step : 0, dy = a === 'u' ? -step : a === 'd' ? step : 0;
      if (window.ssNudge) { window.ssNudge(dx, dy); return; }
      o.left += dx; o.top += dy;
    } else if (a === 's' || a === 'b') {
      var up = a === 'b';
      if (isText(o)) { try { changeFontSize(up ? 1 : -1); } catch (e) {} paint(); return; }
      var ctr = o.getCenterPoint(), f = up ? 1.03 : 1 / 1.03;
      var sx = (o.scaleX || 1) * f, sy = (o.scaleY || 1) * f;
      if (o.width * sx < 12 || o.height * sy < 12) return;
      o.set({ scaleX: sx, scaleY: sy });
      o.setPositionByOrigin(ctr, 'center', 'center');
    }
    o.setCoords();
    c.requestRenderAll();
    try { c.fire('object:moving', { target: o, ssNoSnap: true }); } catch (e) {}
  }
  // tanlangan elementga yaqinlashish (kichik varoqda ham katta ko'rinsin); qayta bosilsa — butun varoq
  function zoomTo(o) {
    var w = document.getElementById('canvasWrapper');
    if (!w || typeof window.zoomCanvasAt !== 'function') return;
    var z = window.getCanvasZoom ? getCanvasZoom() : 1;
    if (z > 1.05) { try { window.resetCanvasZoom(); } catch (e) {} setTimeout(lift, 250); return; }
    w.style.transform = '';
    var wr = w.getBoundingClientRect(), up = cv().upperCanvasEl.getBoundingClientRect();
    var k = up.width / (cv().getWidth() || 960);
    var r = o.getBoundingRect(true, true);
    var px = up.left - wr.left + (r.left + r.width / 2) * k, py = up.top - wr.top + (r.top + r.height / 2) * k;
    var avail = coverTop() - wr.top;                     // pastki panel ostidagi joy hisobga olinmaydi
    var want = Math.min((wr.width * 0.85) / Math.max(1, r.width * k), (avail * 0.6) / Math.max(1, r.height * k));
    var m = Math.max(1.5, Math.min(3, z * want));
    window.zoomCanvasAt(m, px, py);
    try { window.panCanvasBy(wr.width / 2 - px, Math.min(avail, wr.height) * 0.45 - py); } catch (e) {}
    paint();
  }
  window.ssPhoneZoomTo = zoomTo;

  var ALIGN = ['left', 'center', 'right'];
  function run(fn) {
    var o = active(), c = cv();
    if (!o && fn !== 'done') return;
    switch (fn) {
      case 'edit':
        closeSub();
        if (typeof window.startTextEditing === 'function') window.startTextEditing(o, false);
        else { o.editable = true; o.enterEditing(); }
        break;
      case 'smaller': try { changeFontSize(-2); } catch (e) {} paint(); break;
      case 'bigger': try { changeFontSize(2); } catch (e) {} paint(); break;
      case 'bold': try { toggleBold(); } catch (e) {} paint(); break;
      case 'italic': try { toggleItalic(); } catch (e) {} paint(); break;
      case 'align':
        var cur = ALIGN.indexOf(o.textAlign || 'left');
        try { setTextAlignment(ALIGN[(cur + 1) % 3]); } catch (e) {}
        paint(); break;
      case 'color': openSub('color'); break;
      case 'font': openSub('font'); break;
      case 'move': openSub('move'); paint(); break;
      case 'zoom': closeSub(); zoomTo(o); break;
      case 'size': openSub('size'); paint(); break;
      case 'more': openSub('more'); paint(); break;
      case 'center':
        var sz = (c.getWidth() / (c.getZoom ? c.getZoom() || 1 : 1));
        var ct = o.getCenterPoint(); ct.x = sz / 2;
        o.setPositionByOrigin(ct, 'center', 'center'); o.setCoords(); commit(); setTimeout(lift, 0); break;
      case 'colorMore': closeSub(); try { openColorPicker(isText(o) ? 'text' : 'fill'); } catch (e) {} break;
      case 'dup': try { copyObject(); pasteObject(); } catch (e) {} break;
      case 'front': try { bringToFront(); } catch (e) { c.bringToFront(o); } commit(); break;
      case 'back': try { sendToBack(); } catch (e) { c.sendToBack(o); } commit(); break;
      case 'del': closeSub(); try { deleteSelected(); } catch (e) { c.remove(o); } break;
      case 'settings': case 'crop':
        closeSub();
        panelFor = o;
        bar.classList.remove('on');
        if (isButton(o) && window.ButtonFx) ButtonFx.render(true);
        else if (window.MediaFx) MediaFx.setMode(fn === 'crop' ? 'crop' : (isMediaObj(o) ? 'main' : 'color'));
        setTimeout(lift, 60);
        break;
      case 'done': closeSub(); try { c.discardActiveObject(); c.requestRenderAll(); } catch (e) {} break;
    }
  }

  function paint() {
    var o = active();
    if (!o || !bar) return;
    var s = bar.querySelector('.pb-size');
    if (s && isText(o)) s.textContent = Math.round(o.fontSize || 0);
    var b = bar.querySelector('[data-fn="bold"]');
    if (b) b.classList.toggle('on', isText(o) && (o.fontWeight === 'bold' || +o.fontWeight >= 600));
    var it = bar.querySelector('[data-fn="italic"]');
    if (it) it.classList.toggle('on', isText(o) && o.fontStyle === 'italic');
    var al = bar.querySelector('[data-fn="align"] .material-symbols-outlined');
    ['move', 'size', 'more', 'font', 'color'].forEach(function (k) {
      var x = bar.querySelector('.pb-row [data-fn="' + k + '"]');
      if (x) x.classList.toggle('on', subKind === k);
    });
    var zm = bar.querySelector('[data-fn="zoom"] .material-symbols-outlined');
    if (zm) zm.textContent = (window.getCanvasZoom && getCanvasZoom() > 1.05) ? 'zoom_out' : 'zoom_in';
    if (al && isText(o)) al.textContent = 'format_align_' + ({ left: 'left', center: 'center', right: 'right' }[o.textAlign] || 'left');
  }

  // v104: the bottom bar = the most used actions first, always on screen (thumb zone); the rest under «Ko'proq»
  function build(o) {
    var row = ensureBar().querySelector('.pb-row');
    var mv = btn('open_with', T('Joylash'), 'move');
    var tail = btn('content_copy', T('Nusxa'), 'dup') + btn('delete', T("O'chir"), 'del', 'danger') + btn('more_horiz', T("Ko'proq"), 'more');
    var h;
    if (isButton(o)) h = btn('tune', T('Sozlash'), 'settings') + mv + tail;
    else if (isText(o)) h = btn('edit', T('Tahrir'), 'edit') + mv + btn('font_download', T('Shrift'), 'font') + btn('format_size', T('Hajm'), 'size') + btn('palette', T('Rang'), 'color') + tail;
    else if (isMediaObj(o)) h = btn('tune', T('Sozlash'), 'settings') + mv + btn('crop', T('Kesish'), 'crop') + tail;
    else if (o.type === 'activeSelection' || o.type === 'group') h = mv + tail;
    else h = btn('palette', T('Rang'), 'color') + mv + btn('tune', T('Sozlash'), 'settings') + tail;
    row.innerHTML = h;
    row.scrollLeft = 0;
    paint();
  }

  // ---- keep the selected object visible: lift the slide above the toolbar / sheet ----
  function coverTop() {
    var top = window.innerHeight;
    [bar, document.getElementById('mediaEditBar'), document.getElementById('buttonEditBar')].forEach(function (el) {
      if (!el) return;
      var on = el === bar ? el.classList.contains('on') : el.classList.contains('open');
      if (on) top = Math.min(top, el.getBoundingClientRect().top);
    });
    return top;
  }
  function lift() {
    var w = document.getElementById('canvasWrapper');
    if (!w) return;
    var o = active();
    if (!isPhone() || !o) { w.style.transform = ''; return; }
    var prev = parseFloat((w.style.transform.match(/-?[\d.]+/) || [0])[0]) || 0;
    var up = cv().upperCanvasEl.getBoundingClientRect();
    var r = o.getBoundingRect(true, true);
    var zoom = up.width / (cv().getWidth() || 1);
    var vt = cv().viewportTransform || [1, 0, 0, 1, 0, 0];
    var bottom = up.top - prev + (r.top * vt[3] + vt[5] + r.height * vt[3]) * zoom;
    var top = up.top - prev + (r.top * vt[3] + vt[5]) * zoom;
    var hdr = 110;
    var need = Math.max(0, bottom - (coverTop() - 12));
    need = Math.min(need, Math.max(0, top - hdr));      // never push the object's top under the header
    w.style.transform = need > 1 ? 'translateY(' + (-Math.round(need)) + 'px)' : '';
  }
  window.ssPhoneLift = lift;

  function sync() {
    var o = active();
    var show = isPhone() && !!o && !(o.isEditing) && panelFor !== o;
    if (!show && o && panelFor === o) { document.body.classList.add('ss-phone-sel'); lift(); return; }
    if (!show) {
      if (bar) bar.classList.remove('on');
      closeSub();
      document.body.classList.toggle('ss-phone-sel', !!(isPhone() && o && o.isEditing));
      if (!o) { panelFor = null; document.body.classList.remove('ss-phone-sel'); }
      lift();
      return;
    }
    build(o);
    bar.classList.add('on');
    document.body.classList.add('ss-phone-sel');
    setTimeout(lift, 0);
  }

  // «Izohlar» and «Do'st taklif» inside the slide menu (☰) on narrow phones, where the header has no room for them
  // v105: the header fits ANY phone width by itself: the least important buttons are hidden one by one until nothing
  // sticks out; each hidden one is offered in the slide menu instead
  // v125: the order is «Izohlar» → the word on the AI button (its icon always stays) → «Do'st taklif»
  var HIDE_ORDER = ['btnFeedback', 'aiLabel', 'btnReferral'];
  function hdrOff(id, off) {
    var ai = id === 'aiLabel', b = ai ? document.querySelector('.header-actions > .btn-ai-toggle') : document.getElementById(id);
    if (b) b.classList.toggle(ai ? 'ss-ai-mini' : 'ss-hdr-off', off);
  }
  function fitHeader() {
    var hdr = document.querySelector('.top-header');
    if (!hdr) return;
    var acts = hdr.querySelector('.header-actions');
    HIDE_ORDER.forEach(function (id) { hdrOff(id, false); });
    var over = function () {
      var W = window.innerWidth;
      if (hdr.scrollWidth > hdr.clientWidth + 1) return true;
      if (W <= 768 && acts && acts.scrollWidth > acts.clientWidth + 1) return true;   // the row scrolls: its last button is cut
      return [].some.call(hdr.querySelectorAll('button, .header-actions > *'), function (e) {
        var r = e.getBoundingClientRect(); return r.width > 0 && r.right > W + 1;
      });
    };
    for (var i = 0; i < HIDE_ORDER.length && over(); i++) hdrOff(HIDE_ORDER[i], true);
    var sb = document.getElementById('sidebar');
    if (sb) [].forEach.call(sb.querySelectorAll('.ss-phone-menu'), function (m) {
      var b = document.getElementById(m.dataset.for);
      var shown = !!b && !b.classList.contains('ss-hdr-off') && getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0;
      m.classList.toggle('on', !!b && !shown);
    });
  }
  window.ssFitHeader = fitHeader;
  var fitT = null;
  function fitSoon() { clearTimeout(fitT); fitT = setTimeout(fitHeader, 120); }

  // the ribbon's unique tools in the phone tool row (after «Krossvord»)
  function toolRow() {
    var bar = document.getElementById('mobileActionBar');
    if (!bar || bar.querySelector('.ss-mab-x')) return;
    var after = [].filter.call(bar.querySelectorAll('.mab-btn'), function (b) { return /openCrosswordDialog/.test(b.getAttribute('onclick') || ''); })[0];
    var items = [
      ['category', T('Shakllar'), function (e) { try { toggleShapesMenu(e); } catch (er) {} }],
      ['table_chart', T('Jadval'), function () { try { ssInsertTable(); } catch (er) {} }],
      ['bar_chart', T('Grafik'), function () { try { ssInsertChart(); } catch (er) {} }],
      ['transition_slide', T("O'tish"), function (e) { try { ssToggleTrPanel(e); } catch (er) {} }],
      ['speaker_notes', T('Nutq matni'), function (e) { try { SSNotes.toggle(e); } catch (er) {} }],
      ['wallpaper', T('Fon rasmi'), function () { try { triggerBackgroundImageUpload(); } catch (er) {} }]
    ];
    var ref = after ? after.nextSibling : null;
    items.forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'mab-btn ss-mab-x';
      b.innerHTML = '<span class="material-symbols-outlined">' + it[0] + '</span> ' + it[1];
      b.addEventListener('click', it[2]);
      bar.insertBefore(b, ref);
    });
    // «O'chirish» in the row repeats the selected object's toolbar
    [].forEach.call(bar.querySelectorAll('.mab-btn'), function (b) { if (/deleteSelected/.test(b.getAttribute('onclick') || '')) b.classList.add('ss-mab-dup'); });
  }

  function menuEntries() {
    var sb = document.getElementById('sidebar');
    if (!sb || sb.querySelector('.ss-phone-menu')) return;
    var dock = sb.querySelector('.ss-clear-dock');
    if (!dock) return;
    var mk = function (icon, label, fn, forId) {
      var d = document.createElement('div');
      d.className = 'btn-reset-canvas ss-phone-menu';
      d.dataset.for = forId;
      d.style.cssText = 'color:#374151;border-color:#e5e7eb;margin-bottom:6px';
      d.innerHTML = '<span class="material-symbols-outlined">' + icon + '</span> ' + label;
      d.onclick = function (e) { e.stopPropagation(); try { fn(); } catch (er) {} };
      return d;
    };
    dock.insertBefore(mk('card_giftcard', "Do'st taklif qiling (+15 varaq)", function () { Referral.open(); }, 'btnReferral'), dock.firstChild);
    dock.insertBefore(mk('forum', 'Izohlar', function () { Feedback.open(); }, 'btnFeedback'), dock.firstChild);
    fitHeader();
  }

  function init() {
    var c = cv();
    if (!c || !c.on) return setTimeout(init, 300);
    c.on('selection:created', function () { panelFor = null; closeSub(); sync(); });
    c.on('selection:updated', function () { panelFor = null; closeSub(); sync(); });
    c.on('selection:cleared', function () { panelFor = null; sync(); });
    c.on('text:editing:entered', sync);
    c.on('text:editing:exited', sync);
    c.on('object:modified', function () { paint(); if (bar && bar.classList.contains('on')) lift(); });
    if (mq && mq.addEventListener) mq.addEventListener('change', sync);
    css();
    // kichik elementni barmoq bilan tanlash osonroq bo'lsin (tegish chegarasi kengroq)
    try { if (isPhone()) c.targetFindTolerance = Math.max(c.targetFindTolerance || 0, 8); } catch (e) {}
    menuEntries();
    toolRow();
    fitSoon();
    window.addEventListener('resize', fitSoon);
    window.addEventListener('orientationchange', fitSoon);
    try { var hdr = document.querySelector('.top-header'); if (hdr && window.MutationObserver) new MutationObserver(fitSoon).observe(hdr, { childList: true, subtree: true }); } catch (e) {}
    // sign-in / sign-out (body class) and the balance chip growing change the widths without adding nodes
    try { if (window.MutationObserver) new MutationObserver(fitSoon).observe(document.body, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
    try {
      if (window.ResizeObserver) {
        var ro = new ResizeObserver(fitSoon), act = document.querySelector('.top-header .header-actions') || document.querySelector('.top-header');
        if (act) [].forEach.call(act.children, function (c) { if (c.id !== 'btnFeedback' && c.id !== 'btnReferral') ro.observe(c); });
      }
    } catch (e) {}
    setTimeout(fitHeader, 1500); setTimeout(fitHeader, 4000);   // the balance chip / login button appear later
    var sb = document.getElementById('sidebar');
    if (sb && window.MutationObserver) new MutationObserver(menuEntries).observe(sb, { childList: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
