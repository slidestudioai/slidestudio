/* v104 — exact moves: arrow keys (desktop) and the phone «Joylash» arrows.
 *  - ←/→/↑/↓ = 1 px, Shift + arrow = 5 px (slide pixels), on the selected object(s);
 *  - NO magnet: the move fires object:moving with ssNoSnap, so the snap guides never grab the object
 *    (before, a phone nudge ran the magnet and pulled the object back onto the line it had just left);
 *  - one history step per burst of presses (object:modified ~350 ms after the last press).
 */
(function () {
  'use strict';
  if (window.ssNudge) return;
  var saveT = null;

  function cv() { return window.canvas; }
  function nudge(dx, dy) {
    var c = cv(), o = c && c.getActiveObject && c.getActiveObject();
    if (!o || o.isEditing) return false;
    if ((dx && o.lockMovementX) || (dy && o.lockMovementY)) return false;
    o.set({ left: (o.left || 0) + dx, top: (o.top || 0) + dy });
    o.setCoords();
    try { c.fire('object:moving', { target: o, ssNoSnap: true }); } catch (e) {}
    try { if (window.GifOverlay) GifOverlay.updateObject(o); } catch (e) {}
    c.requestRenderAll();
    clearTimeout(saveT);
    saveT = setTimeout(function () {
      try { c.fire('object:modified', { target: o, ssNudge: true }); } catch (e) {}
    }, 350);
    return true;
  }
  window.ssNudge = nudge;

  function typing(el) {
    if (!el) return false;
    var tag = (el.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
  }
  function modalOpen() {
    return !!document.querySelector('.swal2-container, .modal-overlay.open, .modal-overlay[style*="flex"], #presentationOverlay[style*="flex"]');
  }
  var KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  window.addEventListener('keydown', function (e) {
    var d = KEYS[e.key];
    if (!d || e.ctrlKey || e.metaKey || e.altKey) return;
    if (typing(document.activeElement) || modalOpen()) return;
    var c = cv(), o = c && c.getActiveObject && c.getActiveObject();
    if (!o || o.isEditing) return;
    var step = e.shiftKey ? 5 : 1;
    if (nudge(d[0] * step, d[1] * step)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
})();
