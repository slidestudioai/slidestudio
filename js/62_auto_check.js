// v100: the AI checks its own work, like an agent.
//
// The AI writes its actions first; the browser draws the slides only after the answer ends, so the AI cannot see the
// result in the same answer. When an answer built or rebuilt 2+ slides, this file waits until the slides and their
// pictures are on screen, then sends the changed slides ONCE to the AI as pictures (sheets of 4) with auto_check:true.
// The AI fixes only real problems (cut text, overlaps, a wrong / stretched photo, a half-empty slide) or says all is
// fine. The server makes this check free (once per build) and never chains a second one.
// v101: OFF by default — the first build already sees and picks its pictures; a second pass often made good
// slides worse. On switch: ssPref.set('auto_check', '1') (tests: window.__ssAutoCheckOn).
(function () {
  'use strict';
  const TEXT = "👁 Avtomatik tekshiruv — tayyor slaydlar ilova qilindi. Xato bo'lsa tuzat, mavzuga mos kelmagan rasm bo'lsa o'rniga mos rasm qo'y.";
  const MAX_SLIDES = 16;
  const QUIET_MS = 2500;          // everything must stay still this long before the check
  const MEDIA_WAIT_MS = 20000;    // pictures still loading: wait at most this long

  let snap = null;                // slides[].json when the user's turn started
  let armed = false;
  let quietSince = 0;
  let armedAt = 0;

  const streaming = () => { try { return !!isAiStreaming; } catch (e) { return false; } };
  const applying = () => { try { return !!isAiApplyingCommands; } catch (e) { return false; } };
  const planBusy = () => { try { return !!(window.ssPlanBusy && window.ssPlanBusy()); } catch (e) { return false; } };
  const lazyBusy = () => { try { return !!(window.SSLazyMedia && SSLazyMedia.pending && SSLazyMedia.pending() > 0); } catch (e) { return false; } };
  // off switch: ssPref.set('auto_check', '0') (plain localStorage is locked in index.html) or window.__ssNoAutoCheck
  const enabled = () => { try { return !window.__ssNoAutoCheck && (!!window.__ssAutoCheckOn || !!(window.ssPref && ssPref.get('auto_check') === '1')); } catch (e) { return false; } };
  const deck = () => { try { return (typeof slides !== 'undefined' && Array.isArray(slides)) ? slides : []; } catch (e) { return []; } };

  function changedSlides() {
    if (!snap) return [];
    const out = [];
    deck().forEach((s, i) => { if (!s || s.json !== snap[i]) out.push(i + 1); });
    return out;
  }

  function wrap() {
    const orig = window.sendOverSocket;
    if (typeof orig !== 'function' || orig._ssAutoCheck) return !!(orig && orig._ssAutoCheck);
    const wrapped = function (payload) {
      try {
        if (payload && typeof payload === 'object' && !payload.type && 'prompt' in payload) {
          if (window.__ssAutoCheckNext) {
            window.__ssAutoCheckNext = false;
            payload.auto_check = true;
            armed = false;                                    // a check never starts another check
          } else if (payload.mode !== 'generate' || !armed) {
            // a new user turn (the slide-by-slide «generate» turns of one plan keep the first snapshot)
            try { saveCurrentSlideState(); } catch (e) {}
            snap = deck().map((s) => (s && s.json) || '');
            armed = enabled() && !(window.SSReview && SSReview.reviewOnly && SSReview.reviewOnly(payload.prompt));
            armedAt = Date.now();
            quietSince = 0;
          }
        }
      } catch (e) {}
      return orig.apply(this, arguments);
    };
    wrapped._ssAutoCheck = true;
    Object.keys(orig).forEach((k) => { try { wrapped[k] = orig[k]; } catch (e) {} });
    window.sendOverSocket = wrapped;
    return true;
  }

  function run(list) {
    armed = false;
    const inp = document.getElementById('aiSidebarInput');
    if (!inp || typeof sendSidebarAiPrompt !== 'function' || !window.SSVision || !SSVision.setSel) return;
    const typed = inp.value;
    SSVision.setSel({ slides: list.slice(0, MAX_SLIDES), per: 4 });
    window.__ssAutoCheckNext = true;
    inp.value = TEXT;
    try { sendSidebarAiPrompt(); } catch (e) { window.__ssAutoCheckNext = false; }
    if (typed && !inp.value) inp.value = typed;               // what the user was typing is kept
  }

  function tick() {
    if (!armed) return;
    if (window._userStoppedAi) { armed = false; return; }   // the user stopped the answer: no check
    const busy = streaming() || applying() || planBusy() || (lazyBusy() && Date.now() - armedAt < MEDIA_WAIT_MS + 60000);
    if (busy) { quietSince = 0; return; }
    if (!quietSince) { quietSince = Date.now(); return; }
    if (Date.now() - quietSince < QUIET_MS) return;
    const list = changedSlides();
    if (list.length < 2) { armed = false; return; }         // a small edit: nothing to check
    let ready = false;
    try { ready = typeof isSocketReady !== 'function' || isSocketReady(); } catch (e) { ready = false; }
    if (!ready) { armed = false; return; }
    run(list);
  }

  if (!wrap()) {
    let n = 0;
    const iv = setInterval(() => { if (wrap() || ++n > 40) clearInterval(iv); }, 250);
  }
  setInterval(tick, 500);
  window.SSAutoCheck = { changedSlides, _state: () => ({ armed, snap: !!snap }), TEXT };
})();
