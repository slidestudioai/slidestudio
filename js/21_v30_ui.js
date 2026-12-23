/* v30b — Chat kiritish maydoni: qutining istalgan joyini bosganda matn maydoni fokus oladi */
(function () {
  'use strict';
  function wire(box) {
    if (!box || box.__ssFocusWired) return;
    box.__ssFocusWired = true;
    var ta = box.querySelector('textarea, input[type="text"]');
    if (!ta) return;
    function focusIt(e) {
      var t = e.target;
      if (t === ta) return;
      if (t.closest && t.closest('button')) return;
      e.preventDefault();
      try { ta.focus({ preventScroll: true }); } catch (er) { ta.focus(); }
      try { var n = ta.value.length; ta.setSelectionRange(n, n); } catch (er) {}
    }
    box.addEventListener('mousedown', focusIt);
    box.addEventListener('touchend', function (e) {
      var t = e.target;
      if (t === ta || (t.closest && t.closest('button'))) return;
      focusIt(e);
    }, { passive: false });
  }
  function init() {
    document.querySelectorAll('.ai-sidebar-input-box, .bottom-ai-modal .bottom-ai-input-box').forEach(wire);
    var ta = document.getElementById('aiSidebarInput');
    if (ta) {
      // placeholder matni ustiga bosish ham ishlasin: maydon balandligini tashqi qutiga moslaymiz
      ta.style.minHeight = '44px';
      // v124: NO focus on pointerdown any more. On a phone it opened the keyboard while the finger was still down; the
      // keyboard made the AI panel shorter, and the same tap's mousedown / click then landed on ANOTHER place of the
      // panel (the chat) — the field lost the focus and the keyboard closed at once, every time.
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  // v124: for a short time after an AI field got the focus on a touch screen, a mousedown / click outside it (the
  // tap's own late events, moved by the keyboard opening) does not take the focus away and does not close the panel.
  var IDS = { aiSidebarInput: 1, bottomAiTextarea: 1 };
  var focusAt = 0, field = null;
  function touch() { try { return matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window; } catch (e) { return false; } }
  document.addEventListener('focusin', function (e) {
    if (e.target && IDS[e.target.id] && touch()) { focusAt = Date.now(); field = e.target; }
  }, true);
  function guard(e) {
    if (!field || document.activeElement !== field || Date.now() - focusAt > 900) return;
    var t = e.target;
    if (t === field || (t.closest && t.closest('button, a, input, textarea, select, [contenteditable="true"]'))) return;
    e.preventDefault();
    if (e.type === 'click') e.stopPropagation();
  }
  document.addEventListener('mousedown', guard, true);
  document.addEventListener('click', guard, true);
  window.__ssInputGuard = { _armed: function () { return !!field && Date.now() - focusAt <= 900; } };
})();
