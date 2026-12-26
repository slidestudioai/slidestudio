// «Ko'rib chiq / ayt / taklif qil» — an opinion, not an edit.
//
// 1) Review guard. When the user only asks to look / check / suggest (SSReview.reviewOnly), slide edits that the AI
//    still sends are NOT applied: they wait under the answer behind «✅ Tuzatishlarni qo'llash». If the AI sent no
//    edits, the same place offers «✅ Tuzat» (it asks the AI to apply the plan it just wrote).
// 2) Picture keeper. A replace_slide that rebuilds a slide must not silently drop the pictures that were on it
//    (an AI «fix» once rebuilt a slide without its photo). When the rebuilt slide has no picture at all, the pictures
//    the AI did not place anywhere are put back where they were — unless the user asked to delete pictures, the AI
//    put a new picture there (a swap), or the whole deck is rebuilt (reset_deck).
(function () {
  'use strict';
  const APOS = "['‘’ʻ`]?";
  const REVIEW_RE = new RegExp([
    'ko' + APOS + 'rib\\s*(chiq|ber)', '\\bko' + APOS + 'r(ing|gin|chi)?\\b', '\\bqara(ng|gin)?\\b', '\\blook\\b', 'tekshir', '\\bbaho', '\\bfikr', 'xato\\w*\\s+(ayt|top|ko' + APOS + 'rsat|bormi|bor)', 'taklif',
    'maslahat', '\\breview\\b', '\\bcheck\\b', '\\bfeedback\\b', '\\bsuggest', 'what.{0,12}wrong',
    'посмотр', 'провер', 'оцени', 'предлож', 'совет'
  ].join('|'), 'i');
  // words that ask to CHANGE something
  const DO_RE = new RegExp([
    'tuzat(ib|ing|gin|sang|\\b)', 'o' + APOS + 'zgartir(?!ma)', 'qayta\\s+(yasa|qil|yoz)', "to'g'irla", 'to‘g‘irla',
    '\\bfix\\b', '\\bapply\\b', '\\bchange\\b', '\\bredo\\b', 'исправ', 'измени', 'передела', 'почини',
    // ordinary edit verbs: «3-varoqni ko'r va sarlavhani qizil qil» is an edit, not a review
    '\\bqil\\b', '\\bqiling\\b', '\\byoz(ing|gin)?\\b', 'qo' + APOS + 'sh(ing|gin)?\\b', 'almashtir', 'kattalashtir', 'kichrayt',
    '\\bsur(ing|gin)?\\b', 'joyla', '\\byarat', '\\byasa\\b', '\\bmake\\b', '\\badd\\b', '\\bwrite\\b', '\\bmove\\b',
    'сделай', 'добавь', 'напиши', 'передвинь',
    // v99: typed-fast forms and design requests («profisnal dizyn qilb ber» was taken for «only look»).
    // A design word alone is not an edit («dizaynni ko'rib chiq» stays a review) — only with a doing verb.
    '\\bq[iy]?lb\\b', '\\bqlib\\b', '\\bqilib\\s+ber', 'bezat', 'yaxshila', '\\bimprove', 'redesign', 'улучш',
    '(di[sz][ae]?y?i?n|design|chiroyli|prof[a-z]*n[ae]?l|zamonaviy|дизайн|красив)[^.?!\\n]{0,25}(\\bq[iy]?l[a-z]*|\\byasa|\\bber\\b|\\bmake\\b|сделай)'
  ].join('|'), 'i');
  const SUGGEST_RE = /taklif|maslahat|suggest|предлож|совет|o['‘’ʻ`]?zgartirma|tegma|hech narsa(ni)? o['‘’ʻ`]?zgartirma|don'?t change|не меняй|не изменяй/i;
  const APPLY_RE = /qo['‘’ʻ`]?lla(?!ma)|\bapply\b|примени/i;
  const DELETE_RE = /o['‘’ʻ`]?chir(?!ma)|olib\s*tashla(?!ma)|\bdelete\b|\bremove\b|удали|убери/i;
  // the AI's own plan says a picture goes away («3. Rasmni olib tashlash») -> applying that plan may delete it
  const PIC = "(rasm|surat|gif|image|picture|photo|картин|фото)";
  const DEL = "(o['‘’ʻ`]?chir(?!ma)|olib\\s*tashla(?!ma)|delete|remove|удал|убер)";
  const PIC_DEL_RE = new RegExp(PIC + "[^.\\n]{0,50}" + DEL + "|" + DEL + "[^.\\n]{0,50}" + PIC, 'i');

  function reviewOnly(text) {
    const t = String(text || '');
    if (!REVIEW_RE.test(t)) return false;
    if (APPLY_RE.test(t)) return false;           // «taklif qilgan tuzatishlaringni qo'lla» = do it
    if (SUGGEST_RE.test(t)) return true;          // «… tuzatishni taklif qil» = still only a suggestion
    return !DO_RE.test(t);
  }

  // the user asked to change / create something (then the AI may edit after looking at the slides)
  const NEW_DECK_RE = /\d+\s*-?\s*(ta\s*)?(slayd|slyd|var[ao]q|vrq|slide|слайд)|taqdimot|prezentats|presentation|deck|презентац/i;
  function editIntent(text) {
    const t = String(text || '');
    return DO_RE.test(t) || APPLY_RE.test(t) || DELETE_RE.test(t) || NEW_DECK_RE.test(t);
  }
  // v99: «only a question» — «yaxshimi?», «bu nima», «dizayn qanday?»
  const ASK_RE = /\?\s*$|\b\w+mi\b|\bnima\b|\bqanday\b|\bqan[ae]qa\b|\bnega\b|\bwhat\b|\bhow\b|\bwhy\b|\bis it\b|что|как|почему/i;
  const HOLD = false;                   // v100: set true to bring the «✅ Tuzatishlarni qo'llash» bar back
  function lookedNow() {
    if (!HOLD) return;
    // the AI looked at slides on its own: its edits wait for «✅ Tuzat» only when the user just asked a question or
    // for a review. v99: before, every message without a known edit verb was held — «profisnal dizyn qilb ber»
    // (a typo) produced «Tuzatish tayyorlandi — hali qo'llanmadi» and nothing changed. When unsure: apply (Ctrl+Z).
    if (cur.on || cur.done || editIntent(cur.prompt)) return;
    if (!REVIEW_RE.test(cur.prompt) && !ASK_RE.test(cur.prompt)) return;
    begin(true, cur.prompt);
  }
  function stepLog(id, text, st) { try { if (window.AiSearchUI && AiSearchUI.step) AiSearchUI.step(id, text, st); } catch (e) {} }
  function slidesOf(commands) {
    const out = new Set();
    let structural = false;
    commands.forEach((c) => {
      if (!c || !c.action) return;
      if (/create_slides|reset_deck|insert_slide|add_slide/.test(String(c.action))) structural = true;
      const n = +c.slide || +c.slide_index || +c.index;
      if (n > 0) out.add(n);
    });
    const nums = Array.from(out).sort((a, b) => a - b);
    return (structural ? 'yangi varoqlar' : '') + (structural && nums.length ? ', ' : '') + (nums.length ? nums.join(', ') + '-varoq' : (structural ? '' : 'varoq'));
  }

  // v132: all changes of one answer = ONE row that is updated («O'zgartirildi: 10 ta varoq»), not a row for every block
  let ed = { host: null, nums: new Set(), made: false };
  function editRow(acts, run) {
    const host = typeof currentBotMsgId !== 'undefined' ? currentBotMsgId : '';
    if (ed.host !== host) ed = { host: host, nums: new Set(), made: false };
    if (run) { stepLog('edit', "✏️ O'zgartiryapman: " + slidesOf(acts) + '…', 'run'); return; }
    acts.forEach((c) => {
      if (/create_slides|reset_deck|insert_slide|add_slide/.test(String(c.action))) ed.made = true;
      const n = +c.slide || +c.slide_index || +c.index;
      if (n > 0 && n <= slides.length) ed.nums.add(n);
      if (c.target === 'all' || c.all === true) slides.forEach((_, i) => ed.nums.add(i + 1));
    });
    const n = Math.max(ed.nums.size, ed.made ? Math.min(slides.length, window._ssSlidesDone | 0) : 0);
    const few = !ed.made && ed.nums.size > 0 && ed.nums.size <= 3;
    stepLog('edit', "O'zgartirildi" + (few ? ': ' + Array.from(ed.nums).sort((a, b) => a - b).join(', ') + '-varoq' : n ? ': ' + n + ' ta varoq' : ''), 'ok');
    try { AiSearchUI.slides(n); } catch (e) {}
  }

  let cur = { on: false, list: [], sigs: new Set(), prompt: '' };
  let lastPrompt = '';
  let allowDel = false;                 // this turn may delete pictures (the user or the plan being applied says so)
  let nextAllowDel = false;             // set by «✅ Tuzat» for the turn it starts
  let watch = null;

  function sig(a) {
    try { return JSON.stringify(a, (k, v) => (k === '_occ' ? undefined : v)); } catch (e) { return String(Math.random()); }
  }
  function botEl() {
    try { return (typeof currentBotMsgId !== 'undefined' && currentBotMsgId) ? document.getElementById(currentBotMsgId) : null; } catch (e) { return null; }
  }
  function streaming() { try { return !!isAiStreaming; } catch (e) { return false; } }
  function toast(m, k) { try { showToast(m, k); } catch (e) {} }

  function sendPrompt(text) {
    const inp = document.getElementById('aiSidebarInput');
    if (!inp) return;
    inp.value = text;
    try { sendSidebarAiPrompt(); } catch (e) {}
  }

  function showBar(state, host) {
    host = host || botEl();
    if (!host) return;
    const old = host.querySelector('.ss-rv-bar');
    if (old) old.remove();
    const list = state.list.slice();
    const bar = document.createElement('div');
    bar.className = 'ss-rv-bar';
    if (list.length) {
      bar.innerHTML = '<span>AI tuzatishlarni tayyorladi. <b>Varoqlar hali o\'zgarmadi.</b></span>' +
        '<div class="ss-rv-btns"><button type="button" class="ss-rv-apply">✅ Tuzatishlarni qo\'llash</button>' +
        '<button type="button" class="ss-rv-skip">Kerak emas</button></div>';
      bar.querySelector('.ss-rv-apply').addEventListener('click', async () => {
        bar.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        const keep = allowDel;
        try {
          state.applying = true;
          allowDel = PIC_DEL_RE.test(planText(host));
          await window.executeAiCommands({ actions: list });
          try { if (typeof saveCurrentSlideState === 'function') saveCurrentSlideState(); } catch (e) {}
          bar.classList.add('done');
          bar.innerHTML = '<span>✅ Tuzatishlar qo\'llandi. Yoqmasa — «Bekor qilish» (Ctrl+Z).</span>';
        } catch (e) {
          toast("Tuzatishni qo'llab bo'lmadi", 'error');
          bar.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        } finally { state.applying = false; allowDel = keep; }
      });
      bar.querySelector('.ss-rv-skip').addEventListener('click', () => bar.remove());
    } else {
      bar.innerHTML = '<span>Varoqlar o\'zgarmadi. Taklif yoqsa:</span>' +
        '<div class="ss-rv-btns"><button type="button" class="ss-rv-apply">✅ Tuzat</button></div>';
      bar.querySelector('.ss-rv-apply').addEventListener('click', () => {
        nextAllowDel = PIC_DEL_RE.test(planText(host));
        bar.remove();
        const l = (window.SSI18n && SSI18n.lang) || 'uz';
        sendPrompt(l === 'ru' ? 'Примени предложенные исправления.'
          : l === 'en' ? 'Apply the fixes you suggested.'
          : "Taklif qilgan tuzatishlaringni qo'lla.");
      });
    }
    const body = host.querySelector('.msg-text') ? host.querySelector('.msg-text').parentNode : host;
    body.appendChild(bar);
  }

  function planText(host) {
    const t = host && host.querySelector('.msg-text');
    return String((t || host || {}).innerText || '');
  }

  function finish(state, host) {
    if (state.done) return;
    state.done = true;
    if (watch) { clearInterval(watch); watch = null; }
    // a plain reply with no plan at all (e.g. «could not check the slides») gets no button
    const txt = host && host.innerText ? host.innerText : '';
    if (!state.list.length && !/\d[.)]\s|tuzat|taklif|fix|исправ|предлаг/i.test(txt)) return;
    showBar(state, host);
  }

  function begin(on, prompt) {
    lastPrompt = String(prompt || '');
    allowDel = DELETE_RE.test(lastPrompt) || nextAllowDel;
    nextAllowDel = false;
    if (watch) { clearInterval(watch); watch = null; }
    // v100: nothing is held behind a «Tuzat» button any more — the AI works like an agent and its edits are applied
    // at once (Ctrl+Z undoes them). «Only suggest» requests are handled by the server (review_only: no edits written).
    cur = { on: !!on && HOLD, list: [], sigs: new Set(), prompt: lastPrompt, done: false };
    if (!on || !HOLD) return;
    const state = cur;
    let seen = false, host = null;
    const t0 = Date.now();
    watch = setInterval(() => {
      const el = botEl();
      if (el) host = el;
      if (streaming()) { seen = true; return; }
      if (((seen || state.list.length) && host) || Date.now() - t0 > 300000) finish(state, host);
      else if (!seen && Date.now() - t0 > 60000) { clearInterval(watch); watch = null; }
    }, 400);
  }

  // ------------------------------------------------------------------ picture keeper
  function isPic(o) { return !!o && o.type === 'image' && !o.isVideo && !o.isEmbed && !o.ssMediaSlot; }
  function picKey(o) { return o.imageNumber != null ? 'n' + o.imageNumber : 's' + String(o.ssSrcUrl || o.src || '').slice(0, 300); }
  function objsOf(i) {
    try { return (JSON.parse((slides[i] && slides[i].json) || '{}').objects) || []; } catch (e) { return []; }
  }
  function isText(o) { return !!o && /text/i.test(String(o.type || '')); }

  async function keepPictures(commands, run) {
    const acts = commands.filter((c) => c && c.action);
    const rebuild = acts.some((c) => c.action === 'reset_deck' || c.action === 'delete_extra_slides');
    const reps = acts.filter((c) => c.action === 'replace_slide');
    if (rebuild || !reps.length || allowDel || typeof slides === 'undefined') return run();
    const before = new Map();
    reps.forEach((c) => {
      let idx = ((c.slide != null ? +c.slide : ((typeof activeIndex === 'number' ? activeIndex : 0) + 1)) || 1) - 1;
      if (idx < 0 || !slides[idx] || before.has(idx)) return;
      try { if (idx === activeIndex && typeof saveCurrentSlideState === 'function') saveCurrentSlideState(); } catch (e) {}
      const pics = objsOf(idx).filter(isPic);
      if (pics.length) before.set(idx, pics);
    });
    const r = await run();
    if (!before.size) return r;
    // the AI often rebuilds a slide and puts its picture in with a LATER action (place_image_url, add_gif…):
    // while it is still answering, only remember what was there; decide when the answer has ended
    before.forEach((pics, idx) => {
      const had = pending.get(idx);
      pending.set(idx, had ? had.concat(pics.filter((o) => !had.some((h) => picKey(h) === picKey(o)))) : pics);
    });
    if (streaming() || aiBusy()) { watchPending(); return r; }
    await restorePending();
    return r;
  }
  const pending = new Map();            // slide index -> pictures it had before an AI rebuild in this answer
  let pendWatch = null;
  function aiBusy() { try { return !!isAiApplyingCommands; } catch (e) { return false; } }
  function watchPending() {
    if (pendWatch) return;
    const t0 = Date.now();
    pendWatch = setInterval(() => {
      if ((streaming() || aiBusy()) && Date.now() - t0 < 300000) return;
      clearInterval(pendWatch); pendWatch = null;
      restorePending();
    }, 400);
  }
  async function restorePending() {
    if (!pending.size) return;
    const todo = new Map(pending);
    pending.clear();
    try { if (typeof saveCurrentSlideState === 'function') saveCurrentSlideState(); } catch (e) {}
    // pictures that are still somewhere in the deck were moved on purpose
    const present = new Set();
    for (let i = 0; i < slides.length; i++) objsOf(i).filter(isPic).forEach((o) => present.add(picKey(o)));
    let fixedActive = false;
    todo.forEach((pics, idx) => {
      if (!slides[idx]) return;
      // a new picture on the slide = the AI swapped it on purpose («rasmni almashtir»): leave it as it is
      if (objsOf(idx).some(isPic)) return;
      const lost = pics.filter((o) => !present.has(picKey(o)));
      if (!lost.length) return;
      try {
        const p = JSON.parse(slides[idx].json || '{}');
        p.objects = p.objects || [];
        let at = p.objects.findIndex(isText);
        if (at < 0) at = p.objects.length;
        p.objects.splice(at, 0, ...lost);
        slides[idx].json = JSON.stringify(p);
        slides[idx].imageNumbers = Array.from(new Set((slides[idx].imageNumbers || [])
          .concat(lost.map((o) => o.imageNumber).filter((n) => n != null))));
        if (idx === activeIndex) fixedActive = true;
        console.warn('[SSReview] replace_slide ' + (idx + 1) + ': ' + lost.length + ' ta rasm qaytarildi');
      } catch (e) {}
    });
    try {
      if (fixedActive && typeof loadSlideCanvasAsync === 'function') { _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(activeIndex); _lastRenderedSlideIndex = activeIndex; }
      if (typeof renderSidebar === 'function') renderSidebar();
    } catch (e) {}
  }

  // ------------------------------------------------------------------ the gate (outermost wrapper)
  function install() {
    const orig = window.executeAiCommands;
    if (typeof orig !== 'function' || orig.__ssReview) return !!(orig && orig.__ssReview);
    const wrapped = function (payload) {
      let raw = payload;
      if (raw && !Array.isArray(raw) && typeof raw === 'object' && Array.isArray(raw.actions)) raw = raw.actions;
      const commands = (Array.isArray(raw) ? raw : [raw]).filter(Boolean);
      const state = cur;
      if (state.on && !state.applying && commands.length) {
        commands.forEach((c) => {
          if (!c || !c.action) return;
          const k = sig(c);
          if (!state.sigs.has(k)) { state.sigs.add(k); state.list.push(c); }
        });
        stepLog('held', '📝 Tuzatish tayyorlandi (' + slidesOf(state.list) + ') — hali qo\'llanmadi', 'wait');
        return Promise.resolve(null);
      }
      const self = this, args = arguments;
      const acts = commands.filter((c) => c && c.action);
      const live = streaming() && acts.length;
      if (live) editRow(acts, true);
      const p = keepPictures(commands, () => orig.apply(self, args));
      if (live) Promise.resolve(p).then(() => editRow(acts, false),
        () => { editRow([], false); stepLog('edit-fail', '⚠️ O\'zgartirib bo\'lmadi: ' + slidesOf(acts), 'fail'); });
      return p;
    };
    wrapped.__ssReview = true;
    Object.keys(orig).forEach((k) => { try { wrapped[k] = orig[k]; } catch (e) {} });
    window.executeAiCommands = wrapped;
    return true;
  }
  if (!install()) {
    let n = 0;
    const iv = setInterval(() => { if (install() || ++n > 40) clearInterval(iv); }, 250);
  }

  window.SSReview = { reviewOnly, begin, lookedNow, editIntent, picDeletePlan: (t) => PIC_DEL_RE.test(String(t || '')), _state: () => cur };
})();
