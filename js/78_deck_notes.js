// v131: (1) speaker notes («nutq matni») — text for the speaker, never drawn on the slide, exported to PowerPoint's notes;
//       (2) the live state of a new deck: 1/4 plan → 2/4 pictures → 3/4 slides → 4/4 design.
(function () {
  'use strict';
  function tr(s) { try { return window.SSI18n && SSI18n.t ? SSI18n.t(s) : s; } catch (e) { return s; } }
  function cv() { return typeof canvas !== 'undefined' && canvas ? canvas : null; }

  /* fabric keeps every listed property of the canvas in its JSON and gives it back on load; an emptied canvas must forget
     the notes, else they would go to the next slide */
  try {
    var clear0 = fabric.StaticCanvas.prototype.clear;
    [fabric.StaticCanvas, fabric.Canvas].forEach(function (K) {
      var c0 = K.prototype.clear || clear0;
      if (c0.__ssNotes) return;
      K.prototype.clear = function () { this.ssNotes = undefined; return c0.apply(this, arguments); };
      K.prototype.clear.__ssNotes = true;
    });
  } catch (e) {}

  function get(i) { try { return String(JSON.parse(slides[i].json || '{}').ssNotes || ''); } catch (e) { return ''; } }
  function set(i, text, quiet) {
    if (typeof slides === 'undefined' || !slides[i]) return false;
    var t = String(text == null ? '' : text).trim().slice(0, 4000);
    try {
      var d = JSON.parse(slides[i].json || '{}');
      if (t) d.ssNotes = t; else delete d.ssNotes;
      slides[i].json = JSON.stringify(d);
      if (i === activeIndex && cv()) cv().ssNotes = t || undefined;
      hasUnsavedChanges = true;
      if (!quiet) { try { if (typeof recordGlobalState === 'function') recordGlobalState(); } catch (e) {} }
      if (document.getElementById('ssNotesPanel')) paint(true);
      return true;
    } catch (e) { return false; }
  }

  var css = document.createElement('style');
  css.textContent = '#ssNotesPanel{position:fixed;right:24px;bottom:96px;width:min(420px,calc(100vw - 24px));z-index:1200;background:#fff;color:#1f2937;border:1px solid #dadce0;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.18);padding:14px;font-family:inherit}' +
    '#ssNotesPanel h4{margin:0 0 4px;font-size:15px;display:flex;justify-content:space-between;align-items:center;color:#111827}#ssNotesPanel p{margin:0 0 8px;font-size:12.5px;color:#5f6368}' +
    '#ssNotesPanel textarea{width:100%;box-sizing:border-box;min-height:140px;max-height:40vh;resize:vertical;border:1px solid #dadce0;border-radius:10px;padding:10px;font:14px/1.5 inherit;font-family:inherit;color:#111827;background:#fff}' +
    '#ssNotesPanel .acts{display:flex;gap:8px;margin-top:10px}#ssNotesPanel .acts button{flex:1;min-height:40px;border:0;border-radius:10px;font-size:13px;cursor:pointer;background:#1a73e8;color:#fff}#ssNotesPanel .acts button.g{background:#f1f3f4;color:#1f2937}' +
    '#ssNotesPanel .x{border:0;background:transparent;font-size:22px;min-width:40px;min-height:36px;cursor:pointer;color:#5f6368}@media (min-width:1000px){#ssNotesPanel{right:320px}}@media (max-width:640px){#ssNotesPanel{right:12px;bottom:76px}}';
  document.head.appendChild(css);
  var shown = -1, timer = null;
  function flush() {
    clearTimeout(timer); timer = null;
    var a = document.querySelector('#ssNotesPanel textarea');
    if (a && shown >= 0 && a.value.trim() !== get(shown)) set(shown, a.value);
  }
  function paint(force) {
    var p = document.getElementById('ssNotesPanel');
    if (!p || (shown === activeIndex && !force)) return;
    var a = p.querySelector('textarea');
    if (force && document.activeElement === a) return;
    shown = activeIndex;
    p.querySelector('b').textContent = shown + 1;
    a.value = get(shown);
  }
  function ask(all) {
    flush();
    var inp = document.getElementById('aiSidebarInput');
    if (!inp || typeof sendSidebarAiPrompt !== 'function') return;
    if (typeof isAiStreaming !== 'undefined' && isAiStreaming) { showToast("AI hali javob bermoqda. Tugaguncha kuting yoki To'xtatishni bosing.", 'error'); return; }
    var draft = inp.value;
    toggleAISidebar(true);
    inp.value = (all ? tr("Hamma slaydlarga nutq matni yoz (set_notes): har biriga 3–5 jumla. Slaydlarning o'zini o'zgartirma.")
      : tr("{n}-slaydga nutq matni yoz (set_notes): 3–5 jumla. Slaydning o'zini o'zgartirma.")).replace('{n}', activeIndex + 1);   // in the user's own language: the AI answers in it
    if (window.innerWidth <= 900 && document.getElementById('ssNotesPanel')) toggle();
    var sent = inp.value;
    Promise.resolve(sendSidebarAiPrompt()).then(function () { if (draft && (!inp.value || inp.value === sent)) inp.value = draft; });
  }
  function toggle(e) {
    try { if (e && e.stopPropagation) e.stopPropagation(); } catch (er) {}
    var p = document.getElementById('ssNotesPanel');
    if (p) { flush(); p.remove(); shown = -1; return; }
    p = document.createElement('div'); p.id = 'ssNotesPanel';
    p.innerHTML = '<h4><span>' + tr('Nutq matni') + ' · <b></b></span><button type="button" class="x" aria-label="' + tr('Yopish') + '">×</button></h4><p>' +
      tr('Faqat so\'zlovchi uchun: slaydda ko\'rinmaydi, PowerPoint faylida «Заметки / Notes» bo\'limiga tushadi.') + '</p><textarea maxlength="4000" placeholder="' + tr('Bu slaydda nima deyman…') + '"></textarea>' +
      '<div class="acts"><button type="button" data-a="one">' + tr('AI yozsin') + '</button><button type="button" class="g" data-a="all">' + tr('AI: hamma slaydga') + '</button></div>';
    document.body.appendChild(p);
    p.querySelector('.x').onclick = toggle;
    p.querySelector('[data-a="one"]').onclick = function () { ask(false); };
    p.querySelector('[data-a="all"]').onclick = function () { ask(true); };
    var a = p.querySelector('textarea');
    a.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(flush, 700); });
    a.addEventListener('blur', flush);
    ['keydown', 'keyup', 'paste', 'copy', 'cut'].forEach(function (n) { a.addEventListener(n, function (ev) { ev.stopPropagation(); }); });   // Delete / Ctrl+V belong to the text, not to the slide
    paint(true);
  }
  setInterval(function () { if (document.getElementById('ssNotesPanel') && shown !== activeIndex) { flush(); paint(); } }, 300);
  window.SSNotes = { get: get, set: set, toggle: toggle, flush: flush };

  /* ---------------------------------------------------------------- live state of a new deck */
  var TXT = { 1: 'Reja tuzilmoqda…', 2: 'Rasmlar tanlanmoqda…', 3: 'Slaydlar chizilmoqda…', 4: 'Dizayn yig\'ilmoqda…' };
  var OK = { 1: 'Reja tayyor', 2: 'Rasmlar tanlandi', 3: 'Slaydlar chizildi', 4: 'Tayyor!' };
  var st = { shown: 0, n: 0, total: 0, t: null, host: null };
  function busy() { return !!((typeof isAiStreaming !== 'undefined' && isAiStreaming) || window.isAiApplyingCommands || (typeof isAiApplyingCommands !== 'undefined' && isAiApplyingCommands)); }
  function put(k, state) {                                 // every stage has its own row, in its own place
    var done = window._ssSlidesDone | 0;
    AiSearchUI.step('stage-' + k, k + '/4 — ' + (k === 3 && st.total && done && state === 'run' ? 'Slaydlar: ' + Math.min(done, st.total) + ' / ' + st.total + '…' : state === 'run' ? TXT[k] : OK[k]), state);
  }
  function draw() {
    if (!st.n || !window.AiSearchUI || st.host !== currentBotMsgId) return;
    if (st.n === 3 && st.total && (window._ssSlidesDone | 0) >= st.total) st.n = 4;
    for (var k = st.shown + 1; k < st.n; k++) put(k, 'ok');
    st.shown = Math.max(st.shown, st.n - 1);
    put(st.n, 'run');
  }
  function stop() { clearInterval(st.t); st.t = null; st.n = 0; }
  window.SSStage = {
    set: function (n, total) {
      n = Math.max(1, Math.min(4, +n || 1));
      if (n === 1) stop();
      st.n = n; st.host = currentBotMsgId;
      if (total) st.total = +total; else if (n === 1) st.total = 0;
      if (n === 1) st.shown = 0;
      draw();
      if (!st.t) st.t = setInterval(function () {
        if (busy()) { if (st.n >= 3) draw(); return; }
        var ok = (window._ssSlidesDone | 0) > 0 && !window._userStoppedAi;
        if (ok && st.host === currentBotMsgId) { for (var k = st.shown + 1; k <= 4; k++) put(k, 'ok'); AiSearchUI.slides(window._ssSlidesDone | 0); }
        stop();
      }, 400);
    },
    state: function () { return { n: st.n, total: st.total }; },
  };
})();
