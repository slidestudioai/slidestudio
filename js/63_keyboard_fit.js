// Touch screens (tablet, phone): the on-screen keyboard must not hide what is being typed.
//
// 1) Text on the slide. The caret is put at the END of the text, and when the keyboard opens the browser lifts the
//    page only as far as that last line — the first lines of the text box stayed hidden (reported on a tablet). While a
//    text box is edited, the slide is moved so that the WHOLE box (from its first line) is in the part of the screen the
//    keyboard leaves free; when the editing ends the slide goes back where it was.
// 2) The AI panel follows the keyboard on every touch screen (before: only up to 768 px wide, so on a tablet the panel
//    kept its full height and its input stayed under the keyboard) — see the .ss-touch CSS rule.
(function () {
  'use strict';
  if (window.__ssKeyboardFit) return;
  window.__ssKeyboardFit = true;

  const coarse = () => { try { return matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window; } catch (e) { return false; } };
  if (coarse()) { try { document.documentElement.classList.add('ss-touch'); } catch (e) {} }

  // the visible part of the page (tests may replace it)
  function view() {
    if (typeof window.__ssViewOverride === 'function') return window.__ssViewOverride();
    const vv = window.visualViewport;
    return vv ? { top: vv.offsetTop || 0, height: vv.height, full: window.innerHeight } : { top: 0, height: window.innerHeight, full: window.innerHeight };
  }
  function cv() { return (typeof canvas !== 'undefined' && canvas) ? canvas : null; }
  // the bottom edge of the fixed bars at the top (header + toolbar), so the text is not put under them
  function barsBottom(v) {
    let b = v.top;
    ['.top-header', '#ribbonToolbar', '#mobileActionBar'].forEach(function (sel) {
      const el = document.querySelector(sel);
      if (!el || !el.offsetParent) return;
      const r = el.getBoundingClientRect();
      if (r.height && r.top <= v.top + 4) b = Math.max(b, r.bottom);
    });
    return b;
  }

  let moved = 0;           // how far this module moved the slide (px), to put it back
  let raf = 0;
  function editingText() {
    const c = cv();
    const o = c && c.getActiveObject && c.getActiveObject();
    return (o && o.isEditing) ? o : null;
  }
  function fit() {
    raf = 0;
    const c = cv(), t = editingText();
    if (!c || !t || typeof window.panCanvasBy !== 'function') return;
    const v = view();
    if (!(v.height < v.full * 0.85)) return;                  // no keyboard: nothing to do
    let rect;
    try {
      const el = c.upperCanvasEl.getBoundingClientRect();
      const k = el.width / (c.getWidth() || 960);
      const b = t.getBoundingRect(true, true);
      rect = { top: el.top + b.top * k, bottom: el.top + (b.top + b.height) * k };
    } catch (e) { return; }
    const top = barsBottom(v) + 8, bottom = v.top + v.height - 12;
    if (bottom - top < 40) return;
    let dy = 0;
    const h = rect.bottom - rect.top;
    if (h <= bottom - top) {
      if (rect.top < top || rect.bottom > bottom) dy = (top + (bottom - top - h) * 0.35) - rect.top;   // whole box, a bit high
    } else if (Math.abs(rect.top - top) > 2) {
      dy = top - rect.top;                                       // taller than the free part: its first line at the top
    }
    if (Math.abs(dy) < 2) return;
    // the pan may be limited (the slide never leaves the screen completely): count what really moved
    const y0 = c.upperCanvasEl.getBoundingClientRect().top;
    try { window.panCanvasBy(0, dy); } catch (e) {}
    moved += c.upperCanvasEl.getBoundingClientRect().top - y0;
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(fit); }
  function putBack() {
    if (!moved) return;
    const d = -moved; moved = 0;
    try { if (typeof window.panCanvasBy === 'function') window.panCanvasBy(0, d); } catch (e) {}
  }
  window.ssKeyboardFit = fit;

  function install() {
    const c = cv();
    if (!c || c.__ssKbFit) return !!(c && c.__ssKbFit);
    c.__ssKbFit = true;
    c.on('text:editing:entered', function () { setTimeout(schedule, 300); setTimeout(schedule, 700); });
    c.on('text:changed', schedule);                              // the box grows while typing
    c.on('text:editing:exited', function () { setTimeout(putBack, 50); });
    return true;
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', schedule);
    window.visualViewport.addEventListener('scroll', schedule);
  }
  if (!install()) {
    let n = 0;
    const iv = setInterval(function () { if (install() || ++n > 80) clearInterval(iv); }, 250);
  }
})();
