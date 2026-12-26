// AI «ko'zi» (vision) — the AI looks at pictures and slides.
//
// * Every AI message gets `image_notes`: short notes the AI wrote earlier about each picture (its memory, kept in
//   this browser by picture number + picture fingerprint, so a swapped/replaced picture is never described wrongly).
// * `vision`: pictures the AI must look at NOW (downscaled JPEG or a public URL):
//     - pictures attached for the AI (chat / «Shu varoq» uploads) that it has not seen yet;
//     - when the message asks to look / check / read / compare: the slide(s) it names (or the active slide),
//       the pictures it names (#12, 12-rasm) and the uploaded pictures (top «+») not seen yet;
//     - the 👁 button: the active slide + unseen uploads, once.
// * The fast AI can also ask for more itself (server `vision_request` -> screenshots made here).
// Pictures cost the user money (server prices them), so nothing is sent without a reason.
(function () {
  'use strict';
  const LS_KEY = 'ss_vision_notes_v1';
  const MAX_NOTES = 600;
  const MAX_SEND = 10;                 // v97: 10 pictures attached for the AI (was 5 / 8)
  const SIDE = 1024;
  let notes = new Map();               // "num|fp" -> {n: note, t: time}
  let eyeOnce = false;                 // 👁 pressed: attach the active slide to the next message
  let eyeSel = null;                   // «👁 Varoqlarni ko'rsat» picker: {slides:[1,2..], per:4} for the next message
  const MAX_SHEET_SLIDES = 40;
  const PER_CHOICES = [1, 2, 4, 6, 9];

  // ------------------------------------------------------------------ memory
  function load() {
    try {
      const arr = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
      if (Array.isArray(arr)) notes = new Map(arr.filter((x) => Array.isArray(x) && x.length >= 2).map((x) => [String(x[0]), { n: String(x[1]), t: +x[2] || 0 }]));
    } catch (e) { notes = new Map(); }
  }
  function save() {
    try {
      let arr = Array.from(notes.entries()).map(([k, v]) => [k, v.n, v.t]);
      if (arr.length > MAX_NOTES) { arr.sort((a, b) => b[2] - a[2]); arr = arr.slice(0, MAX_NOTES); notes = new Map(arr.map((x) => [x[0], { n: x[1], t: x[2] }])); }
      localStorage.setItem(LS_KEY, JSON.stringify(arr));
    } catch (e) {}
  }
  function fp(src) {
    src = String(src || '');
    if (src.startsWith('data:')) return 'd' + src.length + ':' + src.slice(40, 90) + src.slice(-48);
    return 'u' + src.slice(0, 400);
  }
  function noteOf(num, src) { const v = notes.get(num + '|' + fp(src)); return v ? v.n : ''; }
  function setNote(num, src, note) {
    if (num == null || !src || !note) return;
    notes.set(num + '|' + fp(src), { n: String(note).slice(0, 360), t: Date.now() });
  }

  // ------------------------------------------------------------------ pictures of the deck
  function isPicture(o) {
    if (!o || o.isVideo || o.isEmbed || o.type === 'embedVideo' || o.type === 'videoImage') return false;
    return o.type === 'image' || o.type === 'gifImage' || !!o.isGif;
  }
  function srcOf(o) { return o.ssSrcUrl || o.gifUrl || o.src || ''; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function uploads() {
    const out = [];
    try { arr(pendingImagesStore).forEach((i) => out.push({ num: i.globalNum, src: i.base64, where: 'pending', ref: i })); } catch (e) {}
    try { arr(uploadedImagesStore).forEach((i) => out.push({ num: i.globalNum, src: i.base64, where: i.type === 'ai' ? 'ai' : 'pending', ref: i })); } catch (e) {}
    try { arr(bottomAiImages).forEach((i) => out.push({ num: i.globalNum, src: i.base64, where: 'ai', ref: i })); } catch (e) {}
    return out.filter((x) => x.num != null && x.src);
  }
  function placed() {
    const out = [];
    try {
      arr(slides).forEach((s, i) => {
        let objs = [];
        try { objs = (JSON.parse((s && s.json) || '{}').objects) || []; } catch (e) {}
        objs.forEach((o) => { if (isPicture(o) && o.imageNumber != null && srcOf(o)) out.push({ num: o.imageNumber, src: srcOf(o), where: 'slide', slide: i + 1 }); });
      });
    } catch (e) {}
    return out;
  }
  function allPictures() { return uploads().concat(placed()); }

  function notesForPayload() {
    const act = (typeof activeIndex === 'number') ? activeIndex + 1 : 1;
    const pics = allPictures();
    const rank = (p) => (p.where !== 'slide' ? 0 : (p.slide === act ? 1 : 2));
    pics.sort((a, b) => rank(a) - rank(b) || (+b.num || 0) - (+a.num || 0));
    const out = [];
    const seen = new Set();
    for (const p of pics) {
      if (seen.has(p.num)) continue;
      const n = noteOf(p.num, p.src);
      if (!n) continue;
      seen.add(p.num);
      out.push(p.where === 'slide' ? { number: p.num, slide: p.slide, note: n } : { number: p.num, pending: true, note: n });
      if (out.length >= 40) break;
    }
    return out;
  }

  // ------------------------------------------------------------------ what does the message ask?
  const LOOK_RE = new RegExp([
    "ko['‘’ʻ`]?r(ib|ing|gin|di|yap|chi|mi|asan|dingmi)?\\b", "\\bkr\\b", "\\bqra\\b", "tkshr", "\\bqara(ng|gin|sang)?\\b", "tekshir", "o['‘’ʻ`]?qi(b|ng|gin)?\\b",
    "tasvirla", "solishtir", "taqqosla", "skrinshot", "screenshot", "nima (bor|yozilgan|tasvirlangan|ko['‘’ʻ`]?rinyapti)",
    "matn(ni|ini)? (ol|chiqar|ko['‘’ʻ`]?chir|ajrat)", "\\bocr\\b", "xato(si|lar)? (bormi|bor|top)", "chiroyli(mi| ko['‘’ʻ`]?rinyaptimi)",
    "\\blook\\b", "\\bsee\\b", "\\bcheck\\b", "\\breview\\b", "\\bread\\b", "\\bdescribe\\b", "\\bcompare\\b", "what('s| is) (in|on)",
    "посмотр", "провер", "прочит", "опиши", "сравни", "что (на|в) (картинк|фото|слайд|изображ)", "\\bвзгляни", "оцени"
  ].join('|'), 'i');
  function lookIntent(t) { return LOOK_RE.test(String(t || '')); }
  // «yuklangan rasmlardagi Cisco qurilmasini slaydga joyla»: the AI must SEE the uploads to pick the right one
  const PLACE_RE = /(yuklan|yukla(gan|dim)|rasm(lar)?(im|ni|dagi|ingizni)|surat|picture|image|photo|картин|фото|загруж)[\s\S]{0,80}(joyla|qo['‘’ʻ`]?y|slaydga|varoqqa|place|put|insert|add|встав|помест|добав)|(joyla|qo['‘’ʻ`]?y|place|put|insert|встав)[\s\S]{0,60}(rasm|surat|picture|image|photo|картин|фото)/i;
  function placeIntent(t) { return PLACE_RE.test(String(t || '')); }
  function mentionedSlides(t) {
    t = String(t || '');
    if (/(hamma|hmma|xamma|barcha|butun|har bir)\s+(slayd|slyd|sld|var[ao]q|vrq|varq)|all\s+(the\s+)?slides|every\s+slide|все\s+слайд|каждый\s+слайд/i.test(t)) return 'all';
    const out = new Set();
    const re = /(\d{1,2})\s*-?\s*(?:chi\s*)?(?:slayd|var[ao]q|slide|слайд)|(?:slayd|var[ao]q|slide|слайд)\w*\s*(?:№|#)?\s*(\d{1,2})/gi;
    let m;
    while ((m = re.exec(t))) { const n = +(m[1] || m[2]); if (n > 0) out.add(n); }
    return Array.from(out);
  }
  function mentionedImages(t) {
    t = String(t || '');
    const out = new Set();
    const re = /#\s*(\d{1,4})|(\d{1,4})\s*-?\s*(?:rasm|surat|gif|image|photo|картин|фото)|(?:rasm|surat|image|picture|photo|картинк\w*|фото)\s*(?:№|#)?\s*(\d{1,4})\b/gi;
    let m;
    while ((m = re.exec(t))) { const n = +(m[1] || m[2] || m[3]); if (n > 0) out.add(n); }
    // v109: a range «#1–#3» / «#2-#5» means every picture in it (before, only #1 and #3)
    const rr = /#\s*(\d{1,4})\s*[-–—]\s*#?\s*(\d{1,4})/g;
    while ((m = rr.exec(t))) { for (let n = +m[1]; n <= +m[2] && n - +m[1] < 20; n++) if (n > 0) out.add(n); }
    return Array.from(out);
  }

  // ------------------------------------------------------------------ making pictures small
  function loadImg(src) {
    return new Promise((res) => {
      const im = new Image();
      if (/^https?:/i.test(src)) im.crossOrigin = 'anonymous';
      const to = setTimeout(() => res(null), 8000);
      im.onload = () => { clearTimeout(to); res(im); };
      im.onerror = () => { clearTimeout(to); res(null); };
      im.src = src;
    });
  }
  async function shrink(src) {
    src = String(src || '');
    if (/^https?:\/\//i.test(src)) return src;                      // the server fetches public pictures itself
    if (src.startsWith('data:') && src.length < 260000 && /^data:image\/jpe?g/i.test(src)) return src;
    const keep = (x) => (x.startsWith('data:image') && x.length < 3000000) ? x : null;   // never a 10 MB message
    const im = await loadImg(src);
    if (!im) return keep(src);
    const w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
    if (!w || !h) return null;
    const k = Math.min(1, SIDE / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(im, 0, 0, c.width, c.height);
    try { return c.toDataURL('image/jpeg', 0.82); } catch (e) { return keep(src); }
  }
  // a promise that never settles (a picture that never loads, a canvas that never renders) must not freeze the chat
  function withTimeout(p, ms) {
    return new Promise((res) => {
      const to = setTimeout(() => res(null), ms);
      Promise.resolve(p).then((v) => { clearTimeout(to); res(v); }, () => { clearTimeout(to); res(null); });
    });
  }
  async function slideShot(n) {
    const i = n - 1;
    if (!arr(slides)[i] || typeof window._ssSlideShot !== 'function') return null;
    try { if (i === activeIndex && typeof saveCurrentSlideState === 'function') saveCurrentSlideState(); } catch (e) {}
    try { return await withTimeout(window._ssSlideShot(i, { multiplier: 1 }), 7000); } catch (e) { return null; }
  }

  // ------------------------------------------------------------------ several slides in ONE picture (cheaper)
  // n slides -> a grid: 2-3 slides one under another (wide, readable), 4-8 in 2 columns, 9 in 3 columns.
  function sheetGrid(n) { const cols = n <= 3 ? 1 : (n <= 8 ? 2 : 3); return { cols: cols, rows: Math.ceil(n / cols) }; }
  function groupSlides(nums, per) {
    nums = nums.slice(0, MAX_SHEET_SLIDES);
    per = Math.max(1, Math.min(9, per | 0 || 4));
    while (Math.ceil(nums.length / per) > MAX_SEND && per < 9) per = PER_CHOICES.find((x) => x > per) || 9;
    const out = [];
    for (let i = 0; i < nums.length; i += per) out.push(nums.slice(i, i + per));
    return out.slice(0, MAX_SEND);
  }
  function sheetItems(nums, per) {
    return groupSlides(nums, per).map((g) => g.length === 1
      ? { key: 'slide:' + g[0], label: 'Screenshot of slide ' + g[0], kind: 'slide', slide: g[0] }
      : { key: 'sheet:' + g.join('.'), kind: 'sheet', slides: g,
          label: 'SHEET with slides ' + g.join(', ') + ' (' + sheetGrid(g.length).cols + ' column(s), read left to right, top to bottom; ' +
                 'each slide sits under a dark band that says «Slide N»; that band is a label added for you, it is NOT part of ' +
                 'the slide — never report it as a design problem). Describe EACH slide' });
  }
  async function renderSheet(nums) {
    const g = sheetGrid(nums.length);
    const k = Math.min(1600 / (g.cols * 960), 1600 / (g.rows * 540));
    const cw = Math.round(960 * k), ch = Math.round(540 * k), gap = 6;
    // the slide number goes in a band ABOVE the slide, never on top of it: a number drawn over the slide was taken
    // by the AI for a design error («a "1" badge covers the title»)
    const fs = Math.max(16, Math.round(ch * 0.075)), band = Math.round(fs * 1.5);
    const c = document.createElement('canvas');
    c.width = g.cols * cw + (g.cols + 1) * gap; c.height = g.rows * (ch + band) + (g.rows + 1) * gap;
    const x = c.getContext('2d');
    x.fillStyle = '#9ca3af'; x.fillRect(0, 0, c.width, c.height);
    let drawn = 0;
    for (let i = 0; i < nums.length; i++) {                        // one by one: a 40-slide deck must not fill the RAM
      const url = await slideShot(nums[i]);
      const im = url && await loadImg(url);
      const cx = gap + (i % g.cols) * (cw + gap), top = gap + Math.floor(i / g.cols) * (ch + band + gap), cy = top + band;
      x.fillStyle = '#111827'; x.fillRect(cx, top, cw, band);
      x.font = 'bold ' + fs + 'px sans-serif';
      x.fillStyle = '#ffffff'; x.textBaseline = 'middle'; x.fillText('Slide ' + nums[i], cx + fs * 0.5, top + band / 2);
      if (im) { x.drawImage(im, cx, cy, cw, ch); drawn++; } else { x.fillStyle = '#ffffff'; x.fillRect(cx, cy, cw, ch); }
    }
    if (!drawn) return null;
    try { return c.toDataURL('image/jpeg', 0.85); } catch (e) { return null; }
  }
  function parseSlideList(t, total) {
    const out = [];
    String(t || '').split(/[,;\s]+/).forEach((part) => {
      const m = /^(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?$/.exec(part.trim());
      if (!m) return;
      let a = +m[1], b = m[2] ? +m[2] : a;
      if (a > b) { const z = a; a = b; b = z; }
      for (let n = a; n <= b && out.length < MAX_SHEET_SLIDES; n++) if (n >= 1 && n <= total && out.indexOf(n) < 0) out.push(n);
    });
    return out.sort((p, q) => p - q);
  }

  // ------------------------------------------------------------------ choosing what to send
  // returns [{key, label, kind:'slide'|'pic', slide?, pic?}] — cheap, synchronous (no rendering yet)
  function plan(payload) {
    const text = String(payload.prompt || '');
    // v97: words alone («ko'r», «tekshir», «o'qi», «check»…) no longer send slide pictures: it behaved like a
    // keyword bot (a plain «chiroyli fon qil» or «Tekshiruv bo'limi» sent screenshots, cost money and held the
    // edits for «Tuzat»). The AI decides itself when to look (view_images tool), or the user presses 👁.
    const look = eyeOnce || !!eyeSel;
    const want = [];
    const keys = new Set();
    const add = (x) => { if (want.length < MAX_SEND && !keys.has(x.key)) { keys.add(x.key); want.push(x); } };
    const pics = allPictures();
    const byNum = new Map();
    pics.forEach((p) => { if (!byNum.has(p.num)) byNum.set(p.num, p); });
    // pictures attached FOR the AI: it looks at them the first time
    pics.filter((p) => p.where === 'ai' && !noteOf(p.num, p.src)).slice(-MAX_SEND)
      .forEach((p) => add({ key: 'img:' + p.num, label: 'Picture #' + p.num + ' (attached for the AI)', kind: 'pic', pic: p }));
    // pictures named in a «look / check / read» message (a plain «move #5» needs no eyes)
    mentionedImages(text).forEach((n) => {
      const p = byNum.get(n);
      if (p && look) add({ key: 'img:' + n, label: 'Picture #' + n + (p.slide ? ' on slide ' + p.slide : ' (uploaded)'), kind: 'pic', pic: p });
    });
    // v109: uploaded pictures the message names (#1, «#1–#3») and the AI has not seen yet: it looks at them now.
    // Before, «Shu 3 ta rasm (#1–#3) asosida taqdimot yarat» sent no picture: the AI looked at one itself, did
    // not know what the deck was about and answered «I can only help with creating … slides».
    if (!look) {
      const named = new Set(mentionedImages(text));
      pics.filter((p) => p.where === 'pending' && named.has(p.num) && !noteOf(p.num, p.src)).slice(0, MAX_SEND)
        .forEach((p) => add({ key: 'img:' + p.num, label: 'Picture #' + p.num + ' (uploaded, not on a slide yet)', kind: 'pic', pic: p }));
    }
    if (!look && placeIntent(text)) {
      // the user asks to place an uploaded picture: the AI looks at the ones it has not seen (memory notes for the rest)
      pics.filter((p) => p.where === 'pending' && !noteOf(p.num, p.src)).slice(-MAX_SEND)
        .forEach((p) => add({ key: 'img:' + p.num, label: 'Picture #' + p.num + ' (uploaded, not on a slide yet)', kind: 'pic', pic: p }));
    }
    if (look) {
      // uploaded (top «+») pictures the AI has not seen yet
      pics.filter((p) => p.where === 'pending' && !noteOf(p.num, p.src)).slice(-4)
        .forEach((p) => add({ key: 'img:' + p.num, label: 'Picture #' + p.num + ' (uploaded, not on a slide yet)', kind: 'pic', pic: p }));
      const total = arr(slides).length;
      let sl, per = 4;
      if (eyeSel) { sl = eyeSel.slides; per = eyeSel.per; }      // the picker wins over the words
      else {
        sl = mentionedSlides(text);
        if (sl === 'all') sl = Array.from({ length: Math.min(total, MAX_SHEET_SLIDES) }, (_, i) => i + 1);
        if (!sl.length && (mentionedImages(text).length === 0 || eyeOnce)) sl = [(typeof activeIndex === 'number' ? activeIndex : 0) + 1];
      }
      sheetItems(sl.filter((n) => n >= 1 && n <= total), per).forEach(add);
    }
    return { want, look };
  }
  async function materialise(want) {
    // each picture has its own time limit: a slow one is skipped, the others still go (before: one picture that never
    // finished left the message at «👁 Rasmlar tayyorlanmoqda…» for ever and it was never sent)
    const out = await Promise.all(want.map((w) => withTimeout((async () => {
      const src = w.kind === 'slide' ? await slideShot(w.slide) : (w.kind === 'sheet' ? await renderSheet(w.slides) : await shrink(w.pic.src));
      return src ? { key: w.key, label: w.label, src: src } : null;
    })(), w.kind === 'sheet' ? 30000 : 12000)));
    return out.filter(Boolean);
  }

  // key -> picture of the last request (to store the notes when they come back)
  let lastPics = new Map();
  function remember(want) {
    lastPics = new Map();
    want.forEach((w) => { if (w.kind === 'pic') lastPics.set(w.key, w.pic); });
  }

  // ------------------------------------------------------------------ server requests (view_images tool)
  async function capture(targets) {
    // the AI often places a picture and then looks at the slide: wait until its edits are really on the slides
    for (let i = 0; i < 40; i++) {
      let busy = false;
      try { busy = !!isAiApplyingCommands || ((typeof _aiQueuePending !== 'undefined') && _aiQueuePending > 0); } catch (e) {}
      if (!busy) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    try { if (typeof saveCurrentSlideState === 'function') saveCurrentSlideState(); } catch (e) {}
    const want = [];
    const keys = new Set();
    const add = (x) => { if (want.length < MAX_SEND && !keys.has(x.key)) { keys.add(x.key); want.push(x); } };
    const pics = allPictures();
    const total = arr(slides).length;
    arr(targets).forEach((t) => {
      t = String(t || '').toLowerCase();
      let m;
      if (t === 'slides:all' || t === 'slide:all') {
        sheetItems(Array.from({ length: Math.min(total, MAX_SHEET_SLIDES) }, (_, i) => i + 1), 4).forEach(add);
      } else if ((m = /^slides?:([\d,\-–]{1,60})$/.exec(t))) {        // slide:3 · slides:1-6 · slides:2,5,7
        sheetItems(parseSlideList(m[1].replace(/,/g, ' '), total), 4).forEach(add);
      } else if ((m = /^(?:image|img|picture):#?(\d{1,5})$/.exec(t))) {
        const p = pics.find((x) => String(x.num) === m[1]);
        if (p) add({ key: 'img:' + p.num, label: 'Picture #' + p.num + (p.slide ? ' on slide ' + p.slide : ' (uploaded)'), kind: 'pic', pic: p });
      } else if (t === 'pending' || t === 'uploads') {
        let up = pics.filter((p) => p.where !== 'slide');
        // v101: the uploads were already placed on the slides (they left the upload store) — look at those
        // placed user pictures (data:/blob: sources), else at the current slide, so the AI never sees «nothing»
        if (!up.length) up = pics.filter((p) => p.where === 'slide' && !/^https?:/i.test(String(p.src || '')));
        up.slice(-MAX_SEND).forEach((p) => add({ key: 'img:' + p.num, label: 'Picture #' + p.num + (p.slide ? ' on slide ' + p.slide : ' (uploaded)'), kind: 'pic', pic: p }));
        if (!up.length && total) {
          let cur = 1;
          try { cur = (typeof activeIndex === 'number' ? activeIndex : 0) + 1; } catch (e) {}
          sheetItems([Math.min(Math.max(cur, 1), total)], 4).forEach(add);
        }
      }
    });
    want.forEach((w) => { if (w.kind === 'pic') lastPics.set(w.key, w.pic); });
    return materialise(want);
  }

  function botStatus(text) {
    try {
      const el = (typeof currentBotMsgId !== 'undefined') && document.getElementById(currentBotMsgId);
      const span = el && el.querySelector('.msg-text');
      const cur = (span && (span.innerText || '').trim()) || '';
      if (span && (!cur || cur.startsWith('💭') || cur.startsWith('⏳') || cur.startsWith('👁'))) span.innerText = text;
    } catch (e) {}
  }

  function onMessage(data) {
    try { if (typeof bumpAiWatchdog === 'function') bumpAiWatchdog(); } catch (e) {}
    const step = (txt, st, quiet) => { try { if (window.AiSearchUI && AiSearchUI.step) AiSearchUI.step('vision', txt, st, quiet); } catch (e) {} };
    const what = (t) => arr(t).map((x) => String(x || '').replace(/^slides?:/, 'varoq ').replace(/^image:/, 'rasm #')
      .replace(/^pending$/, 'yuklangan rasmlar').replace(/^https?:\/\/.*/, 'qidiruv natijasi')).slice(0, 4).join(', ');
    if ((data.type === 'vision_request' || data.type === 'vision_start') && !data.search) {
      // (v97: not for the automatic look at search results — that is not a «review» of the user's slides)
      // the AI decided to look: from now on its edits wait for «✅ Tuzat» unless the user asked to change something
      try { if (window.SSReview && SSReview.lookedNow) SSReview.lookedNow(); } catch (e) {}
    }
    if (data.type === 'vision_request') {
      step('👁 Ko\'ryapman: ' + (what(data.targets) || 'varoqlar') + '…', 'run');
      botStatus('👁 AI slayd/rasmga qarayapti…');
      capture(data.targets).then((images) => {
        try { sendOverSocket({ type: 'vision_capture', id: data.id, images: images }); } catch (e) {}
      });
    } else if (data.type === 'vision_start') {
      // v101 agent: the server tells each step («2 ta rasm mos kelmadi — boshqasini ko'ryapman», «🔍 Qayta qidiryapman…»)
      step(data.search ? (data.text ? String(data.text).slice(0, 140) : '👁 Topilgan rasmlarni tekshiryapman: mavzuga mosmi…') : ('👁 ' + (data.count || 1) + ' ta rasmni ko\'ryapman…'), 'run');
      botStatus(data.search ? '👁 AI topilgan rasmlarni ko\'ryapti…' : '👁 AI rasmni ko\'ryapti…');
    }
    if (data.type === 'vision_notes') botStatus('💭 ...');     // v112: the look is over — the «👁 … ko'ryapti» line goes away
    if (data.type === 'vision_notes' && data.search) {
      // v97: the automatic look at search results — a quiet line, never an error pop-up
      if (data.seen) step('👁 Tekshirildi: ' + (data.seen | 0) + ' ta rasm' + (data.mismatch ? ', ' + data.mismatch + ' tasi mavzuga mos emas — olib tashlandi' : ''), 'ok');
      else step("👁 Topilgan rasmlarni ko'rib bo'lmadi — nomi bo'yicha tanlanadi", 'fail', true);
    } else if (data.type === 'vision_notes') {
      let changed = false;
      arr(data.notes).forEach((x) => {
        const p = x && lastPics.get(String(x.key || ''));
        if (p && x.note && !/could not be described/i.test(x.note)) {
          setNote(p.num, p.src, x.note);
          try { if (p.ref) p.ref.description = String(x.note).slice(0, 200); } catch (e) {}
          changed = true;
        }
      });
      if (changed) save();
      if (data.error === 'no_images') { step("👁 Ko'radigan rasm topilmadi", 'fail'); return; }   // v101: nothing to look at — no error pop-up
      if (data.error) step(data.error === 'budget' ? "👁 Ko'ra olmadim — rasm ko'rish uchun balans yetmadi"
        : (data.error === 'off' ? "👁 Ko'ra olmadim — rasm ko'rish o'chirilgan" : "👁 Ko'ra olmadim — rasm modeli javob bermadi"), 'fail');
      else step('👁 Ko\'rdim: ' + (arr(data.notes).length || data.charged_images || 1) + ' ta rasm', 'ok');
      if (data.error) {
        const msg = data.error === 'off'
          ? "AI hozir rasmlarni ko'ra olmaydi (rasm modeli o'chirilgan)."
          : (data.error === 'budget' ? "Rasm ko'rish uchun balans yetmadi." : "AI rasmni ko'ra olmadi — rasm modeli javob bermadi.");
        try { showToast(msg, 'error'); } catch (e) {}
      }
    }
  }
  window.SSVision = { onMessage, lookIntent, placeIntent, mentionedSlides, mentionedImages, notesForPayload, plan, capture, groupSlides,
                      parseSlideList, renderSheet, setSel: (s) => setSel(s), openPicker: () => openPicker(), armed: () => armed(),
                      addSlide: (n) => addSlide(n), removeSlide: (n) => removeSlide(n),
                      _notes: () => notes };

  // ------------------------------------------------------------------ every AI message goes through here
  const origSend = window.sendOverSocket;
  if (typeof origSend === 'function' && !origSend._ssVision) {
    const wrapped = function (payload) {
      if (!payload || typeof payload !== 'object' || payload.type || !('prompt' in payload)) return origSend.apply(this, arguments);
      try {
        payload.vision_capable = true;
        payload.image_notes = notesForPayload();
        // did the user ask to CHANGE something? If not, a look ends in a suggestion + «✅ Tuzat» (server tells the AI)
        if (window.SSReview && SSReview.editIntent) payload.edit_intent = !!SSReview.editIntent(payload.prompt);
      } catch (e) {}
      // «ko'rib chiq / ayt / taklif qil» — an opinion, not an edit: the server tells the AI not to edit, and
      // 61_review_guard.js holds any edits it still sends until the user presses «Tuzatishlarni qo'llash»
      try {
        const ro = !payload.auto_check && payload.mode !== 'generate' && !!window.SSReview && window.SSReview.reviewOnly(payload.prompt);
        if (ro) payload.review_only = true;
        if (window.SSReview) window.SSReview.begin(ro, payload.prompt);
      } catch (e) {}
      if (payload.mode === 'generate') return origSend.call(this, payload);
      let p;
      try { p = plan(payload); } catch (e) { p = { want: [] }; }
      // the slides the AI will look at — chosen by the user or found in the words («3-varoqni ko'rib chiq»)
      let shown = eyeSel ? eyeSel.slides.slice() : [];
      if (!shown.length) (p.want || []).forEach((w) => { if (w.kind === 'slide') shown.push(w.slide); else if (w.kind === 'sheet') shown = shown.concat(w.slides); });
      eyeOnce = false;
      setEye(false);
      setSel(null);
      if (shown.length) markSent(shown);
      if (!p.want.length) return origSend.call(this, payload);
      const self = this;
      remember(p.want);
      botStatus('👁 Rasmlar tayyorlanmoqda…');
      materialise(p.want).then((images) => {
        if (images.length) { payload.vision = images; payload.vision_ask = !!p.look; }
      }).catch(() => {}).then(() => {
        if (window._userStoppedAi) return;          // Stop pressed while the pictures were being made: send nothing
        origSend.call(self, payload);
      });
      return true;
    };
    wrapped._ssVision = true;
    window.sendOverSocket = wrapped;
  }

  // ------------------------------------------------------------------ 👁 button
  function setEye(on) {
    eyeOnce = !!on;
    document.querySelectorAll('.ss-eye-btn').forEach((b) => {
      b.classList.toggle('on', eyeOnce);
      b.setAttribute('aria-pressed', eyeOnce ? 'true' : 'false');
    });
  }
  function makeEye(id) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = id;
    b.className = 'attach-btn ss-eye-btn';
    b.title = "AI ko'rsin: keyingi xabarda AI shu slaydni va yuklangan rasmlarni ko'radi (rasm ko'rish pullik)";
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML = '<span class="material-symbols-outlined" style="font-size:20px;">visibility</span>';
    b.addEventListener('click', (e) => {
      e.preventDefault();
      setEye(!eyeOnce);
      try { if (eyeOnce) showToast("👁 Keyingi xabarda AI slaydni va rasmlarni ko'radi"); } catch (er) {}
    });
    return b;
  }
  // pictures FOR the AI (it looks at them with the next message): file picker, Ctrl+V, drag & drop
  const IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|avif|heic|heif|svg)$/i;
  const isImgFile = (f) => f && (/^image\//.test(f.type || '') || (!f.type && IMG_EXT.test(f.name || '')));   // v98: some drags give no type
  async function attachForAi(files, add) {
    add = add || ((d) => addImageToAiContext(d));
    const list = Array.from(files || []).filter(isImgFile);
    if (!list.length) return;
    try {
      const items = (await readFilesAsDataUrls(list)).filter(Boolean);
      for (const it of items) await add(it.data);
    } catch (e) { try { showToast("Rasmni o'qib bo'lmadi", 'error'); } catch (er) {} }
  }
  function linkFromDrop(dt) {
    let src = '';
    try {
      const html = dt.getData('text/html') || '';
      if (html) { const el = new DOMParser().parseFromString(html, 'text/html').querySelector('img[src]'); src = (el && el.getAttribute('src')) || ''; }
      if (!src) src = String(dt.getData('text/uri-list') || '').split(/\r?\n/).filter((l) => l && l[0] !== '#')[0] || '';
    } catch (e) {}
    return /^(https?:|data:image\/)/i.test(src) ? src.trim() : '';
  }
  function outsideDrag(dt) {
    const ty = Array.from((dt && dt.types) || []);
    return ty.indexOf('application/x-ss-internal') < 0 &&
      ['Files', 'text/uri-list', 'text/html', 'application/x-moz-file'].some((x) => ty.indexOf(x) >= 0);
  }
  async function dropForAi(dt, add) {
    add = add || ((d) => addImageToAiContext(d));
    const files = Array.from((dt && dt.files) || []);
    if (files.some(isImgFile)) return attachForAi(files, add);
    const src = linkFromDrop(dt);
    const bad = () => { try { showToast(files.length ? 'Faqat rasm biriktirish mumkin' : "Bu rasmni olib bo'lmadi — faylini saqlab, «Rasm» orqali qo'shing", 'error'); } catch (e) {} };
    if (!src) return bad();
    try {
      let data = src;
      if (!/^data:image\//i.test(src)) data = typeof resolveRemoteToDataUrl === 'function' ? await resolveRemoteToDataUrl(src) : '';
      if (!/^data:image\//i.test(String(data || ''))) return bad();
      await add(data);
    } catch (e) { bad(); }
  }
  function pickForAi() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
    inp.onchange = () => attachForAi(inp.files);
    inp.click();
  }
  function chip(id, icon, text, title) {
    const b = document.createElement('button');
    b.type = 'button'; b.id = id; b.className = 'ss-ai-chip'; b.title = title;
    b.innerHTML = '<span class="material-symbols-outlined">' + icon + '</span><span>' + text + '</span>';
    return b;
  }
  // ------------------------------------------------------------------ «👁 Varoqlarni ko'rsat» picker
  function visionPerPage() {
    try { const m = window.Monitoring && Monitoring.modes && Monitoring.modes(); const v = m && m.fast && m.fast.vision_per_page; if (v) return +v; } catch (e) {}
    return 10;
  }
  function setSel(sel) {
    eyeSel = sel && sel.slides && sel.slides.length ? { slides: sel.slides.slice(0, MAX_SHEET_SLIDES), per: sel.per || 4 } : null;
    renderCards();
    const b = document.getElementById('eyeBtnSidebar');
    if (!b) return;
    b.classList.toggle('on', !!eyeSel);
    b.setAttribute('aria-pressed', eyeSel ? 'true' : 'false');
    const t = b.querySelector('span:last-child');
    if (t) {
      t.innerHTML = eyeSel
        ? '<b>' + eyeSel.slides.length + '</b> <span>ta varoq</span> · <b>' + groupSlides(eyeSel.slides, eyeSel.per).length + '</b> <span>rasm</span>'
          + ' <i class="ss-chip-x" role="button" title="Tanlovni bekor qilish" aria-label="Tanlovni bekor qilish">×</i>'
        : "<span>Varoqlarni ko'rsat</span>";
    }
  }
  function armed() { return !!eyeSel || eyeOnce; }

  // ------------------------------------------------------------------ chosen slides = cards above the input
  // Like a picture from the gallery: each chosen slide is a small card with ×; «＋» adds more; the limit is shown.
  const thumbCache = new Map();          // slide index -> {key, url}
  function thumbOf(i, img) {
    const s = arr(slides)[i];
    if (!s) return;
    if (typeof s.thumb === 'string' && /^data:image\//.test(s.thumb)) { img.src = s.thumb; return; }
    const key = String((s.json || '').length) + ':' + String(s.json || '').slice(-40);
    const c = thumbCache.get(i);
    if (c && c.key === key) { img.src = c.url; return; }
    slideShot(i + 1).then((url) => { if (url) { thumbCache.set(i, { key: key, url: url }); img.src = url; } });
  }
  function renderCards() {
    const foot = document.querySelector('#aiSidebar .ai-sidebar-footer');
    if (!foot) return;
    let bar = document.getElementById('ssSlidePreviews');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'ssSlidePreviews'; bar.className = 'ss-slide-previews';
      const anchor = document.getElementById('chatPreviewsBar') || foot.querySelector('.ai-sidebar-input-box');
      foot.insertBefore(bar, anchor);
    }
    if (!eyeSel) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    const total = arr(slides).length;
    const nums = eyeSel.slides.filter((n) => n >= 1 && n <= total);
    const imgs = groupSlides(nums, eyeSel.per).length;
    const row = document.createElement('div');
    row.className = 'ss-sp-row';
    nums.forEach((n) => {
      const card = document.createElement('div');
      card.className = 'ss-sp-card';
      card.title = n + '-varoq';
      const im = document.createElement('img');
      im.alt = n + '-varoq';
      thumbOf(n - 1, im);
      const tag = document.createElement('span'); tag.className = 'ss-sp-num'; tag.textContent = String(n);
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'ss-sp-x'; x.textContent = '×'; x.title = "Olib tashlash"; x.setAttribute('aria-label', n + "-varoqni olib tashlash");
      x.addEventListener('click', (e) => { e.stopPropagation(); removeSlide(n); });
      card.addEventListener('click', () => { try { switchSlide(n - 1); } catch (e) {} });
      card.appendChild(im); card.appendChild(tag); card.appendChild(x);
      row.appendChild(card);
    });
    if (nums.length < Math.min(total, MAX_SHEET_SLIDES)) {
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'ss-sp-add'; add.title = "Boshqa varoqlarni qo'shish"; add.textContent = '+';
      add.setAttribute('aria-label', "Boshqa varoqlarni qo'shish");
      add.addEventListener('click', () => openPicker());
      row.appendChild(add);
    }
    const info = document.createElement('div');
    info.className = 'ss-sp-info';
    const pages = Math.round(imgs / visionPerPage() * 100) / 100;
    info.innerHTML = '<span class="material-symbols-outlined">visibility</span><b>' + nums.length + '/' + MAX_SHEET_SLIDES +
      '</b> <span>varoq</span> · <span>AI</span> <b>' + imgs + '</b> <span>ta rasm qilib ko\'radi</span> · ≈ <b>' + pages +
      '</b> <span>varoq narxi</span>';
    bar.innerHTML = '';
    bar.appendChild(row); bar.appendChild(info);
  }
  function addSlide(n) {
    const total = arr(slides).length;
    n = +n;
    if (!(n >= 1 && n <= total)) return false;
    try { if (typeof toggleAISidebar === 'function' && !document.querySelector('#aiSidebar.open')) toggleAISidebar(true); } catch (e) {}
    const cur = eyeSel ? eyeSel.slides.slice() : [];
    if (cur.indexOf(n) >= 0) { try { showToast(n + "-varoq allaqachon tanlangan"); } catch (e) {} return false; }
    if (cur.length >= MAX_SHEET_SLIDES) { try { showToast("Bir xabarda ko'pi bilan " + MAX_SHEET_SLIDES + " ta varoq", 'error'); } catch (e) {} return false; }
    setSel({ slides: cur.concat([n]).sort((a, b) => a - b), per: eyeSel ? eyeSel.per : 4 });
    try { showToast('👁 ' + n + "-varoq AIga qo'shildi"); } catch (e) {}
    return true;
  }
  function removeSlide(n) {
    if (!eyeSel) return;
    setSel({ slides: eyeSel.slides.filter((x) => x !== n), per: eyeSel.per });
  }
  // the slides that went with a message stay visible under it (like sent pictures)
  function markSent(nums) {
    try {
      const msgs = document.querySelectorAll('#aiChatBody .ai-msg.user');
      const m = msgs[msgs.length - 1];
      if (!m || !nums || !nums.length) return;
      const row = document.createElement('div');
      row.className = 'ss-sent-slides';
      nums.slice(0, 12).forEach((n) => {
        const im = document.createElement('img');
        im.alt = n + '-varoq'; im.title = n + '-varoq';
        thumbOf(n - 1, im);
        row.appendChild(im);
      });
      if (nums.length > 12) { const more = document.createElement('span'); more.textContent = '+' + (nums.length - 12); row.appendChild(more); }
      m.appendChild(row);
    } catch (e) {}
  }
  function openPicker() {
    const total = arr(slides).length;
    if (!total) return;
    closePicker();
    const act = (typeof activeIndex === 'number' ? activeIndex : 0) + 1;
    const st = { mode: eyeSel ? 'pick' : 'cur', pick: eyeSel ? eyeSel.slides.slice() : [act], per: eyeSel ? eyeSel.per : 4 };
    const box = document.createElement('div');
    box.id = 'ssEyePicker'; box.className = 'ss-eye-picker'; box.setAttribute('role', 'dialog');
    box.innerHTML =
      '<div class="ss-ep-card">' +
      '<div class="ss-ep-head"><span class="material-symbols-outlined">visibility</span><b>AI varoqlarni ko\'rsin</b>' +
      '<button type="button" class="ss-ep-x" data-x="1" aria-label="Yopish">×</button></div>' +
      '<div class="ss-ep-note">AI varoqni <b>odamdek, rasm qilib</b> ko\'radi va xatolarni aytadi. Varoqlar o\'zgarmaydi — ' +
      'tuzatishni o\'zingiz tasdiqlaysiz.</div>' +
      '<div class="ss-ep-quick"><button type="button" class="ss-ep-q" data-q="cur">Shu varoqni tekshir <b>(' + act + ')</b></button>' +
      (total > 1 ? '<button type="button" class="ss-ep-q" data-q="all">Hamma varoqlarni tekshir <b>(' + Math.min(total, MAX_SHEET_SLIDES) + ')</b></button>' : '') +
      '</div>' +
      '<details class="ss-ep-adv"><summary>Boshqa varoqlarni tanlash</summary>' +
      '<div class="ss-ep-modes">' +
      '<label><input type="radio" name="ssEpMode" value="cur"> <span>Shu varoq</span> (<b>' + act + '</b>)</label>' +
      '<label><input type="radio" name="ssEpMode" value="all"> <span>Hammasi</span> (<b>' + total + '</b>)</label>' +
      '<label><input type="radio" name="ssEpMode" value="pick"> <span>Tanlash</span></label></div>' +
      '<div class="ss-ep-pick"><input type="text" class="ss-ep-range" placeholder="masalan: 1-5, 8" inputmode="numeric">' +
      '<div class="ss-ep-grid"></div></div>' +
      '<div class="ss-ep-per"><span>1 ta rasmga:</span><span class="ss-ep-segs"></span></div>' +
      '<div class="ss-ep-hint">Bir rasmga ko\'p varoq — arzonroq, lekin mayda yozuvlar kamroq ko\'rinadi. Tavsiya: 4.</div>' +
      '<div class="ss-ep-cost"></div></details>' +
      '<div class="ss-ep-btns">' + (eyeSel ? '<button type="button" class="ss-ep-clear">Tanlovni bekor qilish</button>' : '') +
      '<button type="button" class="ss-ep-ok">Tayyor</button>' +
      '<button type="button" class="ss-ep-go">Ko\'rib chiq</button></div></div>';
    const grid = box.querySelector('.ss-ep-grid');
    arr(slides).forEach((s, i) => {
      const n = i + 1;
      const cell = document.createElement('label');
      cell.className = 'ss-ep-cell';
      const im = document.createElement('img');
      if (s && typeof s.thumb === 'string' && /^data:image\//.test(s.thumb)) im.src = s.thumb;
      im.alt = String(n);
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = String(n);
      const num = document.createElement('i'); num.textContent = String(n);
      cell.appendChild(cb); cell.appendChild(im); cell.appendChild(num);
      grid.appendChild(cell);
    });
    const segs = box.querySelector('.ss-ep-segs');
    PER_CHOICES.forEach((k) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = String(k); b.dataset.per = String(k);
      segs.appendChild(b);
    });
    const range = box.querySelector('.ss-ep-range');
    const chosen = () => st.mode === 'cur' ? [act] : (st.mode === 'all'
      ? Array.from({ length: Math.min(total, MAX_SHEET_SLIDES) }, (_, i) => i + 1) : st.pick.slice());
    const refresh = () => {
      box.querySelectorAll('input[name=ssEpMode]').forEach((r) => { r.checked = r.value === st.mode; });
      box.querySelector('.ss-ep-pick').style.display = st.mode === 'pick' ? '' : 'none';
      grid.querySelectorAll('input[type=checkbox]').forEach((cb) => { cb.checked = st.pick.indexOf(+cb.value) >= 0; cb.parentNode.classList.toggle('on', cb.checked); });
      const nums = chosen();
      segs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.per === st.per));
      box.querySelector('.ss-ep-per').style.display = nums.length > 1 ? '' : 'none';
      const imgs = groupSlides(nums, st.per).length;
      const pages = imgs / visionPerPage();
      box.querySelector('.ss-ep-cost').innerHTML = nums.length
        ? '<b>' + nums.length + '</b> <span>ta varoq</span> → <b>' + imgs + '</b> <span>ta rasm</span> · ≈ <b>' + (Math.round(pages * 100) / 100) + '</b> <span>varoq narxi</span>'
          + (nums.length > MAX_SHEET_SLIDES - 1 && total > MAX_SHEET_SLIDES ? ' <span>(birinchi 40 ta)</span>' : '')
        : '<span>Varoq tanlanmagan</span>';
      box.querySelector('.ss-ep-ok').disabled = box.querySelector('.ss-ep-go').disabled = !nums.length;
    };
    box.addEventListener('change', (e) => {
      const t = e.target;
      if (t.name === 'ssEpMode') { st.mode = t.value; if (st.mode === 'pick' && !st.pick.length) st.pick = [act]; }
      else if (t.type === 'checkbox') {
        const n = +t.value;
        st.pick = t.checked ? st.pick.concat([n]).sort((a, b) => a - b) : st.pick.filter((x) => x !== n);
        range.value = st.pick.join(', ');
      }
      refresh();
    });
    range.addEventListener('input', () => { st.pick = parseSlideList(range.value, total); refresh(); });
    range.value = st.pick.join(', ');
    segs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { st.per = +b.dataset.per; refresh(); } });
    const arm = () => { setSel({ slides: chosen(), per: st.per }); closePicker(); };
    box.querySelector('.ss-ep-ok').addEventListener('click', () => {
      arm();
      try { showToast("👁 Keyingi xabarda AI tanlangan varoqlarni ko'radi"); } catch (e) {}
      try { document.getElementById('aiSidebarInput').focus(); } catch (e) {}
    });
    const clr = box.querySelector('.ss-ep-clear');
    if (clr) clr.addEventListener('click', () => {
      setSel(null); closePicker();
      try { showToast("👁 Varoq tanlovi bekor qilindi"); } catch (e) {}
    });
    box.querySelector('.ss-ep-go').addEventListener('click', () => {
      arm();
      const inp = document.getElementById('aiSidebarInput');
      if (inp && !inp.value.trim()) inp.value = reviewPrompt();
      try { sendSidebarAiPrompt(); } catch (e) {}
    });
    box.querySelectorAll('.ss-ep-q').forEach((b) => b.addEventListener('click', () => {
      quickLook(b.dataset.q === 'all' ? Array.from({ length: Math.min(total, MAX_SHEET_SLIDES) }, (_, i) => i + 1) : [act]);
    }));
    box.addEventListener('click', (e) => { if (e.target === box || (e.target.dataset && e.target.dataset.x)) closePicker(); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePicker(); });
    const host = document.getElementById('aiSidebar') || document.body;
    try { if (host !== document.body && getComputedStyle(host).position === 'static') host.style.position = 'relative'; } catch (e) {}
    host.appendChild(box);
    refresh();
    try { box.querySelector('.ss-ep-q').focus(); } catch (e) {}
  }
  // the question goes in the user's language (the AI answers in the language of the message)
  function reviewPrompt() {
    const l = (window.SSI18n && SSI18n.lang) || 'uz';
    if (l === 'ru') return 'Проверь эти слайды: ошибки дизайна, наложенный или обрезанный текст, неподходящие картинки и пустые места; ' +
      'предложи исправления. Пока ничего не меняй.';
    if (l === 'en') return 'Review these slides: design mistakes, overlapping or cut text, unsuitable pictures and empty space; ' +
      'suggest fixes. Do not change anything yet.';
    return "Shu varoqlarni ko'rib chiq: dizayndagi xatolar, ustma-ust tushgan yoki kesilgan matn, " +
      "mos kelmagan rasm va bo'sh joylarni ayt va tuzatishni taklif qil. Hozircha hech narsani o'zgartirma.";
  }
  // one tap: look at these slides now (empty input -> the standard review question is sent at once)
  function quickLook(nums) {
    setSel({ slides: nums, per: 4 });
    closePicker();
    const inp = document.getElementById('aiSidebarInput');
    if (inp && inp.value.trim()) {
      try { showToast("👁 Xabaringizni yuboring — AI shu varoqlarni ko'radi"); } catch (e) {}
      try { inp.focus(); } catch (e) {}
      return;
    }
    if (inp) inp.value = reviewPrompt();
    try { sendSidebarAiPrompt(); } catch (e) {}
  }
  function closePicker() { const b = document.getElementById('ssEyePicker'); if (b) b.remove(); }

  function mountButtons() {
    // a slim row ABOVE the input box: the text box keeps its full width
    const foot = document.querySelector('#aiSidebar .ai-sidebar-footer');
    const box = foot && foot.querySelector('.ai-sidebar-input-box');
    if (foot && box && !document.getElementById('ssAiTools')) {
      const row = document.createElement('div');
      row.id = 'ssAiTools'; row.className = 'ss-ai-tools';
      const att = chip('aiAttachChip', 'add_photo_alternate', 'Rasm', "AI uchun rasm biriktirish (yoki Ctrl+V / rasmni shu yerga tashlang) — AI uni ko'radi");
      att.addEventListener('click', (e) => { e.preventDefault(); pickForAi(); });
      const eye = chip('eyeBtnSidebar', 'visibility', "Varoqlarni ko'rsat",
        "Ekrandagi varoqni AIga ko'rsatish (rasm kabi biriktiriladi). Yana bossangiz — boshqa varoqlarni tanlaysiz");
      eye.setAttribute('aria-pressed', 'false');
      eye.addEventListener('click', (e) => {
        e.preventDefault();
        if (e.target && e.target.closest && e.target.closest('.ss-chip-x')) {      // × — cancel the chosen slides
          setSel(null);
          try { showToast("👁 Varoq tanlovi bekor qilindi"); } catch (er) {}
          return;
        }
        const act = (typeof activeIndex === 'number' ? activeIndex : 0) + 1;
        if (eyeSel && eyeSel.slides.indexOf(act) >= 0) openPicker();      // already there -> choose more
        else addSlide(act);
      });
      row.appendChild(att); row.appendChild(eye);
      foot.insertBefore(row, box);
    }
    const ta = document.getElementById('aiSidebarInput');
    if (ta && !ta._ssPaste) {
      ta._ssPaste = true;
      ta.addEventListener('paste', (e) => {
        const fs = Array.from((e.clipboardData && e.clipboardData.files) || []).filter((f) => /^image\//.test(f.type));
        if (fs.length) { e.preventDefault(); attachForAi(fs); }
      });
    }
    const side = document.getElementById('aiSidebar');
    if (side && !side._ssDrop) {
      side._ssDrop = true;
      // v98: a picture dragged from a browser tab / Telegram is a link (text/uri-list, text/html), not a file — it was
      // ignored here and went to the slide instead. Any outside drag over the AI panel now belongs to the AI.
      const outside = outsideDrag;
      side.addEventListener('dragover', (e) => { if (outside(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; side.classList.add('ss-drop'); } });
      side.addEventListener('dragleave', (e) => { if (!side.contains(e.relatedTarget)) side.classList.remove('ss-drop'); });
      side.addEventListener('drop', (e) => {
        side.classList.remove('ss-drop');
        const dt = e.dataTransfer;
        if (!outside(dt)) return;
        // a picture dropped on the AI panel is FOR the AI: the page-wide «drop on the slide» handlers skip it
        e.preventDefault(); e.__ssForAi = true;
        dropForAi(dt);
      });
    }
    // v100: the bottom «Shu varoq haqida yozing…» bar and its window are an AI chat too — a picture dropped there was
    // put on the slide. Now it is attached for the AI («Shu varoq» pictures of that window).
    const toBottom = async (d) => {
      try { if (typeof openBottomAiModal === 'function') openBottomAiModal(); } catch (e) {}
      if (typeof addToBottomAiContext === 'function') await addToBottomAiContext(d); else await addImageToAiContext(d);
    };
    document.querySelectorAll('.bottom-ai-container, #bottomAiModal').forEach((el) => {
      if (el._ssDrop) return;
      el._ssDrop = true;
      el.addEventListener('dragover', (e) => { if (outsideDrag(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; el.classList.add('ss-drop'); } });
      el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('ss-drop'); });
      el.addEventListener('drop', (e) => {
        el.classList.remove('ss-drop');
        if (!outsideDrag(e.dataTransfer)) return;
        e.preventDefault(); e.__ssForAi = true;
        dropForAi(e.dataTransfer, toBottom);
      });
    });
    const bfoot = document.querySelector('#bottomAiModal .bottom-ai-modal-footer');
    const batt = document.getElementById('attachBtnBottomModal');
    if (bfoot && !document.getElementById('eyeBtnBottom')) bfoot.insertBefore(makeEye('eyeBtnBottom'), batt ? batt.nextSibling : bfoot.firstChild);
  }
  load();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountButtons);
  else mountButtons();
})();
