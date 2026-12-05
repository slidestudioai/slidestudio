// Canvas self-heal (seen on Android phones): Chrome may drop and restore a 2D canvas context when the tab goes to the
// background (another app, the Telegram app, the screen locked). A restored context starts with the identity transform,
// but fabric sets its retina scale only ONCE, when the canvas is created — after that the slide was drawn at 1/dpr size
// in the top-left corner (~57% on a dpr 1.75 phone), the rest of the canvas stayed empty (dark), and the selection
// handles were small and in the wrong place.
// Here the scale (and the backing-store size) is checked before every render and when the page comes back, and put
// back when it is wrong.
(function () {
  'use strict';
  if (window.__ssCanvasHeal) return;
  window.__ssCanvasHeal = true;

  function cv() { return (typeof canvas !== 'undefined' && canvas) ? canvas : null; }
  function retina(c) { try { return (c.getRetinaScaling && c.getRetinaScaling()) || 1; } catch (e) { return 1; } }

  // true when something had to be fixed
  function heal(c) {
    c = c || cv();
    if (!c || !c.lowerCanvasEl || !c.contextContainer) return false;
    const r = retina(c);
    const W = Math.round((c.width || 960) * r), H = Math.round((c.height || 540) * r);
    let fixed = false;
    [[c.lowerCanvasEl, c.contextContainer], [c.upperCanvasEl, c.contextTop]].forEach(function (p) {
      const el = p[0], ctx = p[1];
      if (!el || !ctx) return;
      if (el.width !== W || el.height !== H) { el.width = W; el.height = H; fixed = true; }   // (this also resets ctx)
      let t = null;
      try { t = ctx.getTransform ? ctx.getTransform() : null; } catch (e) { t = null; }
      if (fixed || (t && (Math.abs(t.a - r) > 1e-3 || Math.abs(t.d - r) > 1e-3 || t.b || t.c || t.e || t.f))) {
        try { ctx.setTransform(r, 0, 0, r, 0, 0); fixed = true; } catch (e) {}
      }
    });
    if (fixed) {
      try { c.contextContainer.clearRect(0, 0, c.width || 960, c.height || 540); } catch (e) {}
      try { c.calcOffset(); } catch (e) {}
      if (!heal._warned) { heal._warned = true; console.warn('[canvas] chizish masshtabi tiklandi (brauzer kontekstni qayta tikladi)'); }
    }
    return fixed;
  }
  window.ssCanvasHeal = heal;

  function healAndDraw() {
    const c = cv();
    if (!c) return;
    if (heal(c)) { try { c.renderAll(); } catch (e) {} }
  }

  function install() {
    const c = cv();
    if (!c || !c.lowerCanvasEl) return false;
    if (c.__ssHealOn) return true;
    c.__ssHealOn = true;
    // before:render fires after clearContext: when the scale was wrong, the clear missed most of the canvas — heal()
    // clears it again with the right scale
    c.on('before:render', function () { try { heal(c); } catch (e) {} });
    [c.lowerCanvasEl, c.upperCanvasEl].forEach(function (el) {
      if (!el) return;
      el.addEventListener('contextrestored', function () { setTimeout(healAndDraw, 0); });
    });
    return true;
  }

  document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(healAndDraw, 50); });
  window.addEventListener('pageshow', function () { setTimeout(healAndDraw, 50); });
  window.addEventListener('focus', function () { setTimeout(healAndDraw, 50); });

  if (!install()) {
    let n = 0;
    const iv = setInterval(function () { if (install() || ++n > 80) clearInterval(iv); }, 250);
  }
})();
