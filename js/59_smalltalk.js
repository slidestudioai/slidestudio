/* =====================================================================
 * 59_smalltalk.js  (v83) — salom / rahmat / xayr / «nima qila olasan?» AI TOKENISIZ, darhol (~0.05 ms).
 * Words and replies: js/data/smalltalk.json — the SAME file the Telegram bot uses (backend/services/smalltalk.py).
 * classify() here must stay in step with the Python one.
 *  - Only a message made ONLY of such phrases is answered here. Any topic word («haqida», «slayd», «презентация»,
 *    «about»...) or any other word -> it goes to the AI as before («Salom, kosmos haqida slayd» -> AI).
 *  - Repeated greetings (5 min): 1st — greeting, 2nd — a lively answer, 3rd+ — a joke + «write a topic».
 *    The text changes every time; nothing is deleted. Works for guests too (no sign-in needed to say hello).
 * ===================================================================== */
(function () {
  'use strict';
  if (window.SSSmallTalk) return;
  var D = null, loading = null;
  var WAVE = /[👋🙋🤝✋🖐]/u;

  function norm(t) {
    t = String(t || '').toLowerCase().replace(/[ʻ’‘`]/g, "'").replace(/ё/g, 'е');
    t = t.replace(/[^\p{L}\p{N}_\s']+/gu, ' ');
    t = t.replace(/(\p{L}|\p{N})\1+/gu, '$1');
    return t.replace(/_/g, ' ').split(/\s+/).filter(Boolean).join(' ');
  }
  function load() {
    if (D) return Promise.resolve(D);
    if (loading) return loading;
    loading = fetch('js/data/smalltalk.json?v=1').then(function (r) { return r.json(); }).then(function (raw) {
      var phrases = {}, single = {}, maxLen = 1;
      Object.keys(raw.intents).forEach(function (intent) {
        Object.keys(raw.intents[intent]).forEach(function (lang) {
          raw.intents[intent][lang].forEach(function (p) {
            var k = norm(p);
            if (!k || phrases[k]) return;
            phrases[k] = [intent, lang];
            maxLen = Math.max(maxLen, k.split(' ').length);
            if (k.indexOf(' ') < 0 && intent !== 'about' && k.length >= 4) single[k] = [intent, lang];
          });
        });
      });
      D = { phrases: phrases, single: single, maxLen: maxLen, replies: raw.replies, guide: raw.guide || {}, account: raw.account_line || {}, site: raw.site || null,
            filler: new Set(raw.filler.map(norm)), topic: raw.topic_stems.map(norm), block: new Set(raw.fuzzy_block.map(norm)) };
      return D;
    }).catch(function (e) { loading = null; console.warn('[smalltalk]', e); return null; });
    return loading;
  }
  function lev(a, b, cap) {
    if (Math.abs(a.length - b.length) > cap) return cap + 1;
    var prev = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i], mn = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < mn) mn = cur[j];
      }
      if (mn > cap) return cap + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  function fuzzy(w) {
    if (w.length < 4 || D.block.has(w) || !/^\p{L}+$/u.test(w)) return null;
    var cap = w.length <= 6 ? 1 : 2, best = null;
    Object.keys(D.single).forEach(function (k) {
      if (w.length <= 6 && k[0] !== w[0]) return;
      var d = lev(w, k, cap);
      if (d <= cap && (!best || d < best[0])) best = [d, D.single[k]];
    });
    return best ? best[1] : null;
  }
  function isTopic(words) {
    return words.some(function (w) {
      return D.topic.some(function (st) { return (st.length >= 4 && w.indexOf(st) === 0) || w === st; });
    });
  }
  /** -> {intent, lang} | null   (needs load() first; returns null until the data is there) */
  function classify(text) {
    var raw = String(text || '').trim();
    if (!raw || raw.length > 120 || !D) return null;
    var t = norm(raw);
    if (!t) return WAVE.test(raw) ? { intent: 'greet', lang: '' } : null;
    var words = t.split(' ');
    if (words.length > 9 || isTopic(words)) return null;
    var first = null, i = 0;
    while (i < words.length) {
      var hit = null;
      for (var n = Math.min(D.maxLen, words.length - i); n >= 1; n--) {
        var k = words.slice(i, i + n).join(' ');
        if (D.phrases[k]) { hit = [n, D.phrases[k]]; break; }
      }
      if (!hit && D.filler.has(words[i])) { i++; continue; }
      if (!hit) { var fz = fuzzy(words[i]); if (!fz) return null; hit = [1, fz]; }
      if (!first || (first[0] === 'greet' && hit[1][0] === 'about')) first = hit[1];
      i += hit[0];
    }
    return first ? { intent: first[0], lang: first[1] } : null;
  }

  function uiLang() { try { return (window.SSI18n && SSI18n.lang) || 'uz'; } catch (e) { return 'uz'; } }
  // v83.1: ONE standard answer per intent (like the bot) — the same question always gets the same answer, in the
  // site language (the bot answers in its own language the same way). The greeting is the bot's welcome text:
  // «👋 Salom! / ✅ Akkauntingiz tayyor · 💎 Varaqlar: N / Mavzuni yozing — AI taqdimot tayyorlaydi 👇».
  function accountLine(lang) {
    try {
      var logged = typeof supabaseToken !== 'undefined' && supabaseToken && supabaseToken !== 'dev-token' && currentUserEmail;
      var tpl = (D.account || {})[lang] || (D.account || {}).uz;
      if (!logged || !tpl || !window.Monitoring || !Monitoring.getState) return '';
      var st = Monitoring.getState() || {};
      if (st.unlimited) return tpl.unlimited;
      var pages = Math.floor((Monitoring.totalCredits ? Monitoring.totalCredits() : 0) * 100) / 100;
      return tpl.pages.replace('{n}', String(pages));
    } catch (e) { return ''; }
  }
  function pick(key, lang) {
    var o = D.replies[key] || {}, items = o[lang] || o.uz || [''];
    return items[0].replace('{name}', '').replace('{account}', key === 'greet' ? accountLine(lang) : '');
  }

  // v83.1: on the SITE the answer is written for THIS message, like the AI would (the bot keeps one standard text):
  //  - the opener answers what the person actually said: «Assalomu alaykum» -> «Va alaykum assalom!»,
  //    «qalaysiz?» -> «Yaxshi, rahmat! Sizda ishlar qalay?», «Xayrli tong» -> «Xayrli tong! ☀️» (several can join);
  //  - the rest depends on the editor: empty -> «which topic?», a deck is open -> «shall we keep working on it?»;
  //  - in the language the person wrote in; a second hello within 2 minutes gets a shorter «I'm here and ready».
  var lastTalk = { intent: '', at: 0 };
  function hasDeck() { try { return !(window.ssIsPristineDeck && window.ssIsPristineDeck()); } catch (e) { return false; } }
  function siteAnswer(c, text) {
    var S = D.site, lang = c.lang || uiLang();
    if (!S) return null;
    var ctx = hasDeck() ? 'deck' : 'new', now = Date.now(), key = norm(text);
    var again = lastTalk.intent === key && now - lastTalk.at < 120000;          // the SAME words again
    lastTalk = { intent: key, at: now };
    var L = function (o) { return (o && (o[lang] || o.uz)) || ''; };
    if (c.intent === 'thanks' || c.intent === 'bye') return L((S[c.intent] || {})[ctx]);
    if (c.intent !== 'greet') return null;
    var t = ' ' + norm(text) + ' ', parts = [], kinds = {};
    S.openers.forEach(function (op) {
      if (parts.length >= 2 || !op.match.length) return;
      var hit = op.match.some(function (m) { m = norm(m); return m && t.indexOf(' ' + m) >= 0; });
      if (hit && !kinds[op.kind]) { kinds[op.kind] = 1; parts.push(L(op)); }
    });
    if (!parts.length) parts.push(L(S.openers[S.openers.length - 1]));
    // «Va alaykum assalom! Yaxshi, rahmat! …» — only the last opener keeps its emoji
    parts = parts.map(function (p, i) { return i < parts.length - 1 ? p.replace(/\s*[\u2600-\u27BF\uD83C-\uDBFF\uDC00-\uDFFF\uFE0F]+\s*$/u, '') : p; });
    var body = (again && !kinds.how) ? S.body.again : S.body[ctx];
    return parts.join(' ') + '\n' + L(body);
  }
  /** -> reply text, or '' when the message should go to the AI */
  function answer(text) {
    var c = classify(text);
    if (!c) { lastTalk = { intent: '', at: 0 }; return ''; }
    return siteAnswer(c, text) || pick(c.intent, c.lang || uiLang());
  }

  // the two AI fields: right sidebar chat and the bottom field. A small-talk message is answered here (no AI call,
  // no balance spent, no sign-in needed); anything else goes on to the AI exactly as before.
  function busy() { try { return !!isAiStreaming; } catch (e) { return false; } }
  function hasImages() {
    try {
      if (window.SSVision && SSVision.armed && SSVision.armed()) return true;      // «👁 Varoqlarni ko'rsat» chosen
      return (uploadedImagesStore || []).some(function (i) { return i.type === 'ai' && !i.sent; }) || (pendingImagesStore || []).length > 0;
    } catch (e) { return false; }
  }
  function local(inputId, clear) {
    var cont = false;
    try { cont = (typeof _continueOverride !== 'undefined') && !!_continueOverride; } catch (e) {}
    if (!D || busy() || hasImages() || cont) return false;
    var el = document.getElementById(inputId);
    var text = el ? String(el.value || '').trim() : '';
    if (!text) return false;
    var r = answer(text);
    if (!r) return false;
    if (clear) clear(el);
    try {
      appendAiChatMessage('user', text);
      saveMessageToLocal('user', text);
      var id = appendAiChatMessage('bot', '💭 ...');
      typeOut(id, r);
      saveMessageToLocal('model', r);
    } catch (e) { console.warn('[smalltalk]', e); }
    try { if (window.ssPref) ssPref.del('draft'); } catch (e) {}
    try { if (typeof toggleAISidebar === 'function' && inputId !== 'aiSidebarInput') toggleAISidebar(true); } catch (e) {}
    return true;
  }
  // v83: the answer is «streamed» like a real AI answer — a short «💭 ...» pause, then it is typed out in small
  // token-like pieces (before it appeared all at once, so it was obvious that it was a ready-made text).
  var typing = null;
  function typeOut(id, full) {
    if (typing) typing.finish();
    var node = document.getElementById(id), span = node && node.querySelector('.msg-text');
    if (!span) return;
    var body = document.getElementById('aiChatBody'), pos = 0, timer = null, done = false;
    var chars = Array.from(full);                                  // emoji-safe
    // like the real AI stream: «💭 ...» for about a second, then word-sized pieces every few tens of ms
    // (before: 0.4–0.7 s and 1–4 LETTERS per step — slow, letter by letter, so it looked fake)
    var think = 850 + Math.floor(Math.random() * 650);
    var tick = 28;
    function nextPos(p) {
      var words = 1 + Math.floor(Math.random() * 3), q = p;
      while (words > 0 && q < chars.length) {
        q++;
        if (q < chars.length && /\s/.test(chars[q]) && !/\s/.test(chars[q - 1])) words--;
      }
      return Math.min(chars.length, q + 1);
    }
    function show() {
      span.innerText = chars.slice(0, pos).join('');
      if (body && body.scrollHeight - body.scrollTop - body.clientHeight < 120) body.scrollTop = body.scrollHeight;
    }
    function step() {
      if (done) return;
      pos = nextPos(pos);                                                        // 1–3 words, like tokens
      show();
      if (pos >= chars.length) return finish();
      timer = setTimeout(step, tick + Math.floor(Math.random() * tick));
    }
    function finish() {
      if (done) return;
      done = true; clearTimeout(timer); pos = chars.length; show();
      if (typing && typing.id === id) typing = null;
    }
    typing = { id: id, finish: finish };
    timer = setTimeout(step, think);
  }

  function wrap(name, inputId, clear) {
    var orig = window[name];
    if (typeof orig !== 'function' || orig.__ssTalk) return;
    var w = async function () {
      if (local(inputId, clear)) return;
      return orig.apply(this, arguments);
    };
    w.__ssTalk = true;
    window[name] = w;
  }
  function install() {
    wrap('sendSidebarAiPrompt', 'aiSidebarInput', function (el) { el.value = ''; try { autoGrowSidebarInput(el); } catch (e) {} });
    wrap('sendBottomAiPrompt', 'bottomAiTextarea', function (el) { el.value = ''; });
  }
  window.SSSmallTalk = { load: load, classify: classify, answer: answer, norm: norm, busy: function () { return !!typing; },
                         guide: function (lang) { return D && D.guide ? (D.guide[lang] || D.guide.uz) : null; } };
  load();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
  setTimeout(install, 1500);
})();
