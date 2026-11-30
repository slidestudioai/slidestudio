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
  const MAX_SEND = 8;
  const SIDE = 1024;
  let notes = new Map();               // "num|fp" -> {n: note, t: time}
  let eyeOnce = false;                 // 👁 pressed: attach the active slide to the next message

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
    "ko['‘’ʻ`]?r(ib|ing|gin|di|yap|chi|mi|asan|dingmi)?\\b", "\\bqara(ng|gin|sang)?\\b", "tekshir", "o['‘’ʻ`]?qi(b|ng|gin)?\\b",
    "tasvirla", "solishtir", "taqqosla", "skrinshot", "screenshot", "nima (bor|yozilgan|tasvirlangan|ko['‘’ʻ`]?rinyapti)",
    "matn(ni|ini)? (ol|chiqar|ko['‘’ʻ`]?chir|ajrat)", "\\bocr\\b", "xato(si|lar)? (bormi|bor|top)", "chiroyli(mi| ko['‘’ʻ`]?rinyaptimi)",
    "\\blook\\b", "\\bsee\\b", "\\bcheck\\b", "\\breview\\b", "\\bread\\b", "\\bdescribe\\b", "\\bcompare\\b", "what('s| is) (in|on)",
    "посмотр", "провер", "прочит", "опиши", "сравни", "что (на|в) (картинк|фото|слайд|изображ)", "\\bвзгляни", "оцени"
  ].join('|'), 'i');
  function lookIntent(t) { return LOOK_RE.test(String(t || '')); }
  function mentionedSlides(t) {
    t = String(t || '');
    if (/(hamma|barcha|butun|har bir)\s+(slayd|varaq)|all\s+(the\s+)?slides|every\s+slide|все\s+слайд|каждый\s+слайд/i.test(t)) return 'all';
    const out = new Set();
    const re = /(\d{1,2})\s*-?\s*(?:chi\s*)?(?:slayd|varaq|slide|слайд)|(?:slayd|varaq|slide|слайд)\w*\s*(?:№|#)?\s*(\d{1,2})/gi;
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
  async function slideShot(n) {
    const i = n - 1;
    if (!arr(slides)[i] || typeof window._ssSlideShot !== 'function') return null;
    try { if (i === activeIndex && typeof saveCurrentSlideState === 'function') saveCurrentSlideState(); } catch (e) {}
    try { return await window._ssSlideShot(i, { multiplier: 1 }); } catch (e) { return null; }
  }

  // ------------------------------------------------------------------ choosing what to send
  // returns [{key, label, kind:'slide'|'pic', slide?, pic?}] — cheap, synchronous (no rendering yet)
  function plan(payload) {
    const text = String(payload.prompt || '');
    const look = lookIntent(text) || eyeOnce;
    const want = [];
    const keys = new Set();
    const add = (x) => { if (want.length < MAX_SEND && !keys.has(x.key)) { keys.add(x.key); want.push(x); } };
    const pics = allPictures();
    const byNum = new Map();
    pics.forEach((p) => { if (!byNum.has(p.num)) byNum.set(p.num, p); });
    // pictures attached FOR the AI: it looks at them the first time
    pics.filter((p) => p.where === 'ai' && !noteOf(p.num, p.src)).slice(-4)
      .forEach((p) => add({ key: 'img:' + p.num, label: 'Picture #' + p.num + ' (attached for the AI)', kind: 'pic', pic: p }));
    // pictures named in a «look / check / read» message (a plain «move #5» needs no eyes)
    mentionedImages(text).forEach((n) => {
      const p = byNum.get(n);
      if (p && look) add({ key: 'img:' + n, label: 'Picture #' + n + (p.slide ? ' on slide ' + p.slide : ' (uploaded)'), kind: 'pic', pic: p });
    });
    if (look) {
      // uploaded (top «+») pictures the AI has not seen yet
      pics.filter((p) => p.where === 'pending' && !noteOf(p.num, p.src)).slice(-4)
        .forEach((p) => add({ key: 'img:' + p.num, label: 'Picture #' + p.num + ' (uploaded, not on a slide yet)', kind: 'pic', pic: p }));
      let sl = mentionedSlides(text);
      const total = arr(slides).length;
      if (sl === 'all') sl = Array.from({ length: Math.min(total, MAX_SEND) }, (_, i) => i + 1);
      if (!sl.length && (mentionedImages(text).length === 0 || eyeOnce)) sl = [(typeof activeIndex === 'number' ? activeIndex : 0) + 1];
      sl.filter((n) => n >= 1 && n <= total).forEach((n) => add({ key: 'slide:' + n, label: 'Screenshot of slide ' + n, kind: 'slide', slide: n }));
    }
    return { want, look };
  }
  async function materialise(want) {
    const out = await Promise.all(want.map(async (w) => {
      const src = w.kind === 'slide' ? await slideShot(w.slide) : await shrink(w.pic.src);
      return src ? { key: w.key, label: w.label, src: src } : null;
    }));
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
    const want = [];
    const keys = new Set();
    const add = (x) => { if (want.length < MAX_SEND && !keys.has(x.key)) { keys.add(x.key); want.push(x); } };
    const pics = allPictures();
    const total = arr(slides).length;
    arr(targets).forEach((t) => {
      t = String(t || '').toLowerCase();
      let m;
      if (t === 'slides:all' || t === 'slide:all') {
        for (let n = 1; n <= Math.min(total, MAX_SEND); n++) add({ key: 'slide:' + n, label: 'Screenshot of slide ' + n, kind: 'slide', slide: n });
      } else if ((m = /^slides?:(\d{1,3})$/.exec(t))) {
        const n = +m[1];
        if (n >= 1 && n <= total) add({ key: 'slide:' + n, label: 'Screenshot of slide ' + n, kind: 'slide', slide: n });
      } else if ((m = /^(?:image|img|picture):#?(\d{1,5})$/.exec(t))) {
        const p = pics.find((x) => String(x.num) === m[1]);
        if (p) add({ key: 'img:' + p.num, label: 'Picture #' + p.num + (p.slide ? ' on slide ' + p.slide : ' (uploaded)'), kind: 'pic', pic: p });
      } else if (t === 'pending' || t === 'uploads') {
        pics.filter((p) => p.where !== 'slide').slice(-MAX_SEND)
          .forEach((p) => add({ key: 'img:' + p.num, label: 'Picture #' + p.num + ' (uploaded)', kind: 'pic', pic: p }));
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
    if (data.type === 'vision_request') {
      botStatus('👁 AI slayd/rasmga qarayapti…');
      capture(data.targets).then((images) => {
        try { sendOverSocket({ type: 'vision_capture', id: data.id, images: images }); } catch (e) {}
      });
    } else if (data.type === 'vision_start') {
      botStatus('👁 AI ' + (data.count || 1) + ' ta rasmni ko\'ryapti…');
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
      if (data.error) {
        const msg = data.error === 'off'
          ? "AI hozir rasmlarni ko'ra olmaydi (rasm modeli o'chirilgan)."
          : (data.error === 'budget' ? "Rasm ko'rish uchun balans yetmadi." : "AI rasmni ko'ra olmadi — rasm modeli javob bermadi.");
        try { showToast(msg, 'error'); } catch (e) {}
      }
    }
  }
  window.SSVision = { onMessage, lookIntent, mentionedSlides, mentionedImages, notesForPayload, plan, capture, _notes: () => notes };

  // ------------------------------------------------------------------ every AI message goes through here
  const origSend = window.sendOverSocket;
  if (typeof origSend === 'function' && !origSend._ssVision) {
    const wrapped = function (payload) {
      if (!payload || typeof payload !== 'object' || payload.type || !('prompt' in payload)) return origSend.apply(this, arguments);
      try {
        payload.vision_capable = true;
        payload.image_notes = notesForPayload();
      } catch (e) {}
      if (payload.mode === 'generate') return origSend.call(this, payload);
      let p;
      try { p = plan(payload); } catch (e) { p = { want: [] }; }
      eyeOnce = false;
      setEye(false);
      if (!p.want.length) return origSend.call(this, payload);
      if (typeof isSocketReady === 'function' && !isSocketReady()) return origSend.call(this, payload);   // shows the usual error
      const self = this;
      remember(p.want);
      botStatus('👁 Rasmlar tayyorlanmoqda…');
      materialise(p.want).then((images) => {
        if (images.length) { payload.vision = images; payload.vision_ask = !!p.look; }
      }).catch(() => {}).then(() => { origSend.call(self, payload); });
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
  async function attachForAi(files) {
    const list = Array.from(files || []).filter((f) => f && /^image\//.test(f.type || ''));
    if (!list.length) return;
    try {
      const items = (await readFilesAsDataUrls(list)).filter(Boolean);
      for (const it of items) await addImageToAiContext(it.data);
    } catch (e) { try { showToast("Rasmni o'qib bo'lmadi", 'error'); } catch (er) {} }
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
  function mountButtons() {
    // a slim row ABOVE the input box: the text box keeps its full width
    const foot = document.querySelector('#aiSidebar .ai-sidebar-footer');
    const box = foot && foot.querySelector('.ai-sidebar-input-box');
    if (foot && box && !document.getElementById('ssAiTools')) {
      const row = document.createElement('div');
      row.id = 'ssAiTools'; row.className = 'ss-ai-tools';
      const att = chip('aiAttachChip', 'add_photo_alternate', 'Rasm', "AI uchun rasm biriktirish (yoki Ctrl+V / rasmni shu yerga tashlang) — AI uni ko'radi");
      att.addEventListener('click', (e) => { e.preventDefault(); pickForAi(); });
      const eye = chip('eyeBtnSidebar', 'visibility', "Slaydni ko'rsat", "Keyingi xabarda AI shu slaydni va yuklangan rasmlarni ko'radi (rasm ko'rish pullik)");
      eye.classList.add('ss-eye-btn');
      eye.setAttribute('aria-pressed', 'false');
      eye.addEventListener('click', (e) => {
        e.preventDefault();
        setEye(!eyeOnce);
        try { if (eyeOnce) showToast("👁 Keyingi xabarda AI slaydni va rasmlarni ko'radi"); } catch (er) {}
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
      side.addEventListener('dragover', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0) { e.preventDefault(); side.classList.add('ss-drop'); } });
      side.addEventListener('dragleave', (e) => { if (e.target === side) side.classList.remove('ss-drop'); });
      side.addEventListener('drop', (e) => {
        side.classList.remove('ss-drop');
        const fs = e.dataTransfer && e.dataTransfer.files;
        if (fs && fs.length) { e.preventDefault(); attachForAi(fs); }
      });
    }
    const bfoot = document.querySelector('#bottomAiModal .bottom-ai-modal-footer');
    const batt = document.getElementById('attachBtnBottomModal');
    if (bfoot && !document.getElementById('eyeBtnBottom')) bfoot.insertBefore(makeEye('eyeBtnBottom'), batt ? batt.nextSibling : bfoot.firstChild);
  }
  load();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountButtons);
  else mountButtons();
})();
