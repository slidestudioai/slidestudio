// Phone: when the AI starts BUILDING slides, the AI panel closes by itself after 1 second, so the slides being built are
// on the screen (before, the panel covered the whole screen and had to be closed by hand to see anything). Only once per
// answer, never while the user is typing in the panel, and only on phones (on a tablet / computer the panel sits beside
// the slide anyway). The answer keeps going; the panel can be opened again with the AI button at any time.
(function () {
  'use strict';
  if (window.__ssMobileAutoClose) return;
  window.__ssMobileAutoClose = true;

  const BUILD = /^(replace_slide|insert_slide|create_slides|add_slides?|new_slides?|reset_deck)$/;
  let doneFor = null, timer = null;

  function phone() { return (window.innerWidth || 1024) <= 768; }
  function streaming() { try { return !!isAiStreaming; } catch (e) { return false; } }
  function panelOpen() { const ai = document.getElementById('aiSidebar'); return !!(ai && ai.classList.contains('open')); }
  function turnId() { try { return (typeof currentBotMsgId !== 'undefined' && currentBotMsgId) || 'turn'; } catch (e) { return 'turn'; } }

  function maybeClose(commands) {
    if (!phone() || !streaming() || !panelOpen()) return;
    const id = turnId();
    if (doneFor === id) return;
    if (!commands.some((c) => c && BUILD.test(String(c.action || '')))) return;
    doneFor = id;
    clearTimeout(timer);
    timer = setTimeout(function () {
      const ai = document.getElementById('aiSidebar');
      const ae = document.activeElement;
      if (!panelOpen() || (ae && ai && ai.contains(ae) && /^(TEXTAREA|INPUT)$/.test(ae.tagName) && (ae.value || '').trim())) return;
      try { if (ae && ai && ai.contains(ae)) ae.blur(); } catch (e) {}          // the keyboard goes away too
      try { toggleAISidebar(false); } catch (e) {}
    }, 1000);
  }
  window.ssMobileAutoClose = { _reset: function () { doneFor = null; clearTimeout(timer); } };

  function install() {
    const orig = window.executeAiCommands;
    if (typeof orig !== 'function') return false;
    if (orig.__ssAutoClose) return true;
    const wrapped = function (payload) {
      try {
        let raw = payload;
        if (raw && !Array.isArray(raw) && typeof raw === 'object' && Array.isArray(raw.actions)) raw = raw.actions;
        maybeClose((Array.isArray(raw) ? raw : [raw]).filter(Boolean));
      } catch (e) {}
      return orig.apply(this, arguments);
    };
    Object.keys(orig).forEach((k) => { try { wrapped[k] = orig[k]; } catch (e) {} });
    wrapped.__ssAutoClose = true;
    window.executeAiCommands = wrapped;
    return true;
  }
  if (!install()) {
    let n = 0;
    const iv = setInterval(function () { if (install() || ++n > 80) clearInterval(iv); }, 250);
  }
})();
