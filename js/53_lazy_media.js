/* =====================================================================
 * 53_lazy_media.js — fast AI slides: text first, media later (no waiting, no layout shift)
 *
 *  1) Fonts are loaded when the page opens (AI slides no longer wait up to 2.5 s for them).
 *  2) An AI image / video element does NOT block its slide any more: a light shimmer "media slot" is placed
 *     at exactly the same position and size, the slide (text, shapes) appears at once, and the real media is
 *     loaded in the background. When it is ready it replaces the slot with a 0.3 s fade-in (same box = no jump).
 *     It works even if the user already moved to another slide (the slide JSON + thumbnail are updated).
 *  3) Preload: as soon as a media URL appears in the AI stream, the download starts in the background.
 *  4) A slot saved in a project (page closed while loading) is loaded again when its slide is opened.
 *  5) Duplicate guard: one image URL is used only once per presentation (server pool: window._ssImagePool).
 * ===================================================================== */
(function () {
  'use strict';
  if (window.SSLazyMedia) return;
  const FADE_MS = 300;
  const slots = new Map();           // slotId -> { el, promise }
  const cancelled = new Set();       // slots whose slide was rebuilt / deleted — their media is not needed any more
  const early = new Map();           // slotId -> loaded object whose slot is not stored anywhere YET (race: image faster than the slide)
  let seq = 0;

  // ------------------------------------------------------------------ 1) fonts
  const PRELOAD_FONTS = ['Roboto', 'Montserrat', 'Pacifico', 'Caveat', 'Courier Prime'];
  function preloadFonts() {
    try {
      if (!document.fonts || !document.fonts.load) return;
      PRELOAD_FONTS.forEach(function (f) {
        document.fonts.load('400 16px "' + f + '"').catch(function () {});
        document.fonts.load('700 16px "' + f + '"').catch(function () {});
      });
    } catch (e) {}
  }
  function reflowWhenFontsReady(promise) {
    if (!promise || typeof promise.then !== 'function') return;
    promise.then(function () {
      try {
        if (typeof canvas === 'undefined' || !canvas) return;
        let changed = false;
        canvas.getObjects().forEach(function (o) {
          if (o && o.initDimensions && (o.type === 'textbox' || o.type === 'i-text')) {
            try { o.initDimensions(); o.setCoords(); changed = true; } catch (e) {}
          }
        });
        if (changed) canvas.requestRenderAll();
      } catch (e) {}
    }).catch(function () {});
  }

  // ------------------------------------------------------------------ helpers
  function isHttp(u) { return typeof u === 'string' && /^https?:\/\//i.test(u); }
  function looksGif(u) {
    return /\.gif(\?|#|$)/i.test(u) || /media\.giphy\.com|i\.giphy\.com|klipy\.com|tenor\.com/i.test(u) || /^data:image\/gif/i.test(u);
  }
  // picture services that answer with errors / random pictures (they were a fallback of the search): never waited for,
  // replaced at once by a real search result
  const DEAD_HOST_RE = /^https?:\/\/([\w-]+\.)*(loremflickr\.com|picsum\.photos|source\.unsplash\.com|placehold\.co|placeholder\.com|dummyimage\.com|fakeimg\.pl|placekitten\.com|ytimg\.com|img\.youtube\.com)(\/|$|\?)/i;   // v101: + a video poster is not a picture
  function deadHost(u) {
    if (DEAD_HOST_RE.test(normUrl(u))) return true;
    const R = window._ssRejected;          // v101: the picture model looked at it and said it does not fit the topic
    return !!(R && R.size && u && (R.has(String(u)) || R.has(normUrl(u))));
  }
  // the words inside such a link: loremflickr.com/1280/720/Menkes,disease,kinky,hair -> «Menkes disease kinky hair»
  function urlWords(u) {
    try {
      const x = new URL(normUrl(u));
      let t = '';
      if (/loremflickr\.com$/i.test(x.hostname)) t = decodeURIComponent(x.pathname.split('/').filter(Boolean).filter(function (p) { return !/^\d+$/.test(p) && p !== 'g' && p !== 'p'; }).join(' '));
      else t = x.searchParams.get('q') || x.searchParams.get('query') || decodeURIComponent((x.search || '').replace(/^\?/, ''));
      t = t.replace(/[,+_\-\/]+/g, ' ').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
      return /[\p{L}]{3}/u.test(t) ? t.slice(0, 60) : '';
    } catch (e) { return ''; }
  }
  function looksVideo(u) { return /\.(mp4|webm|ogv|mov|m4v)(\?|#|$)/i.test(u); }
  function unwrapUrl(u) {
    u = String(u || '');
    const m = u.match(/[?&]url=([^&]+)/);
    if (u.indexOf('/api/proxy-image') >= 0 && m) { try { return decodeURIComponent(m[1]); } catch (e) {} }
    return u;
  }
  function normUrl(u) { return unwrapUrl(u).trim().replace(/#.*$/, ''); }
  function elUrl(el) {
    if (!el) return '';
    return el.ssSrcUrl || el.videoUrl || el.gifUrl || el.src || '';
  }
  function aiActive() {
    try { return !!(isAiStreaming || isAiApplyingCommands || window.isAiApplyingCommands); } catch (e) { return false; }
  }
  function shouldDefer(el) {
    if (!el || window.__ssLazyMediaOff) return false;
    // v101: a dead or rejected picture always goes through a slot, so it is replaced and never shown
    if (el.type === 'image' && isHttp(el.src) && deadHost(el.src)) return true;
    if (!aiActive()) return false;
    if (el.type === 'videoImage' || el.isVideo) return isHttp(el.videoUrl || el.src) || /^\//.test(el.videoUrl || el.src || '');
    if (el.type !== 'image' || !isHttp(el.src)) return false;
    return !(el.isGif || looksGif(String(el.src)));          // GIFs are already non-blocking (overlay + skeleton)
  }

  // ------------------------------------------------------------------ 2) the media slot (fabric object)
  let SlotClass = null;
  function defineSlot() {
    if (SlotClass || typeof fabric === 'undefined') return SlotClass;
    SlotClass = fabric.util.createClass(fabric.Rect, {
      type: 'ssMediaSlot',
      initialize: function (options) {
        options = options || {};
        // selectable: the user can move / resize / delete a picture that is still loading (the picture then
        // appears in the slot's new box; a deleted slot stops loading)
        this.callSuper('initialize', Object.assign({ fill: '#e9eef5', rx: 10, ry: 10, objectCaching: false,
          selectable: true, evented: true, lockRotation: false }, options));
        this.ssMediaSlot = true;
      },
      toObject: function (extra) {
        return fabric.util.object.extend(this.callSuper('toObject', extra), {
          ssMediaSlot: true, ssSlotId: this.ssSlotId, ssSlotEl: this.ssSlotEl,
        });
      },
      _render: function (ctx) {
        const w = this.width, h = this.height, r = Math.min(12, w / 8, h / 8);
        ctx.save();
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, r); else ctx.rect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = '#e9eef5';
        ctx.fill();
        ctx.clip();
        // moving shimmer band (time based -> animates while the shimmer loop re-renders)
        const t = (performance.now() % 1400) / 1400;
        const x = -w / 2 - w * 0.6 + t * w * 2.2;
        const g = ctx.createLinearGradient(x, 0, x + w * 0.6, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,0.75)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        // small picture icon in the middle
        const s = Math.max(14, Math.min(34, Math.min(w, h) / 5));
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = Math.max(1.5, s / 12);
        ctx.strokeRect(-s / 2, -s / 2.6, s, s / 1.3);
        ctx.beginPath();
        ctx.moveTo(-s / 2, s / 4); ctx.lineTo(-s / 8, -s / 10); ctx.lineTo(s / 6, s / 6); ctx.lineTo(s / 2, -s / 10);
        ctx.stroke();
        ctx.restore();
      },
    });
    SlotClass.fromObject = function (obj, cb) {
      const o = new SlotClass(obj);
      if (cb) cb(o);
      return o;
    };
    fabric.SsMediaSlot = SlotClass;
    fabric.SsMediaSlot.fromObject = SlotClass.fromObject;
    return SlotClass;
  }

  // one light animation loop, only while the live canvas shows a slot
  let loopOn = false;
  function shimmerLoop() {
    if (loopOn) return;
    loopOn = true;
    let last = 0;
    const tick = function (now) {
      let any = false;
      try { any = typeof canvas !== 'undefined' && canvas && canvas.getObjects().some(function (o) { return o && o.ssMediaSlot; }); } catch (e) {}
      if (!any) { loopOn = false; return; }
      if (now - last > 40) { last = now; try { canvas.requestRenderAll(); } catch (e) {} }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function slotBox(el) {
    const sx = (typeof el.scaleX === 'number') ? el.scaleX : 1;
    const sy = (typeof el.scaleY === 'number') ? el.scaleY : 1;
    let w = Number(el.width), h = Number(el.height);
    if (!(w > 0)) w = (el.type === 'videoImage' || el.isVideo) ? 480 : 200;
    if (!(h > 0)) h = (el.type === 'videoImage' || el.isVideo) ? 270 : 150;
    // parseElementToFabric shows an image at el.width x el.height (scale computed from the natural size), unless
    // explicit scaleX/scaleY are given — then the natural size is unknown here; width/height stay the best guess.
    return { w: w, h: h, sx: (el.type === 'image' && el.scaleX != null && el.scaleY != null && !el.width) ? sx : 1,
             sy: (el.type === 'image' && el.scaleX != null && el.scaleY != null && !el.height) ? sy : 1 };
  }

  function slotFor(el, opts) {
    const C = defineSlot();
    if (!C) return null;
    const id = 'mslot_' + Date.now().toString(36) + '_' + (++seq);
    const b = slotBox(el);
    const keep = Object.assign({}, el);
    if (keep.type === 'image' && isHttp(keep.src)) keep.ssSrcUrl = keep.ssSrcUrl || keep.src;
    const o = new C({
      left: el.left != null ? el.left : 50, top: el.top != null ? el.top : 50,
      width: b.w, height: b.h, scaleX: b.sx, scaleY: b.sy, angle: el.angle || 0,
      ssSlotId: id, ssSlotEl: JSON.stringify(keep),
    });
    if (el.imageNumber != null) o.imageNumber = el.imageNumber;
    if (el._oid != null) o._oid = el._oid;
    if (!(opts && opts.noLoad)) startLoad(id, keep);   // noLoad: the main canvas hook / reviveAll starts it when needed
    return o;
  }

  // ------------------------------------------------------------------ loading + replacing
  function serialize(obj) {
    try { return obj.toObject(typeof SERIALIZE_PROPS !== 'undefined' ? SERIALIZE_PROPS : []); } catch (e) { return null; }
  }
  function findSlideWithSlot(id) {
    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      if (s && typeof s.json === 'string' && s.json.indexOf(id) >= 0) return i;
    }
    return -1;
  }
  function patchSlideJson(i, id, newObjJson) {
    try {
      const d = JSON.parse(slides[i].json || '{}');
      const arr = Array.isArray(d.objects) ? d.objects : [];
      const k = arr.findIndex(function (o) { return o && o.ssSlotId === id; });
      if (k < 0) return false;
      if (newObjJson) arr.splice(k, 1, newObjJson); else arr.splice(k, 1);
      d.objects = arr;
      slides[i].json = JSON.stringify(d);
      return true;
    } catch (e) { return false; }
  }

  async function realObject(el) {
    if (typeof parseElementToFabric !== 'function') return null;
    const o = await parseElementToFabric(el);
    if (o && el.ssSrcUrl) { try { o.ssSrcUrl = el.ssSrcUrl; o.set('ssSrcUrl', el.ssSrcUrl); } catch (e) {} }
    if (o && el.imageNumber != null) { try { o.imageNumber = el.imageNumber; o.set({ imageNumber: el.imageNumber }); } catch (e) {} }
    return o;
  }

  // A deck of 16 slides x 4 pictures asked for 64 pictures at once: the proxy queue overflowed (busy / timeout),
  // a picture that failed once was dropped and its slide stayed empty. Now: max LOAD_PARALLEL loads at a time (first
  // slides first), each picture is tried again (RETRY_DELAYS), and if it still fails an unused picture of the
  // same kind from this presentation's pool takes its place. Only when all of that fails the slot is removed.
  const LOAD_PARALLEL = 6;
  const RETRY_DELAYS = [0, 1500, 4000];
  const LATER_RETRY_MS = 15000;             // after that: the same picture again every 15 s, as long as its slot exists
  let loading = 0;
  const waiters = [];
  const takenAlt = new Set();
  function acquire() {
    if (loading < LOAD_PARALLEL) { loading++; return Promise.resolve(); }
    return new Promise(function (r) { waiters.push(r); });
  }
  function release() { const w = waiters.shift(); if (w) w(); else loading = Math.max(0, loading - 1); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  async function tryLoad(id, el) {
    if (deadHost(elUrl(el))) return null;
    for (let k = 0; k < RETRY_DELAYS.length; k++) {
      if (cancelled.has(id)) return null;
      if (RETRY_DELAYS[k]) await sleep(RETRY_DELAYS[k]);
      if (k > 0) { try { if (window.ssForgetProxyFail) window.ssForgetProxyFail(elUrl(el)); } catch (e) {} }
      await acquire();
      let o = null;
      // _ssLoadMs 0 = no time limit: the slide is already shown, the picture is waited for until it really arrives
      try { o = await realObject(Object.assign({}, el, { _ssLoadMs: 0 })); } catch (e) { o = null; } finally { release(); }
      if (o) return o;
      if (cancelled.has(id)) return null;
    }
    return null;
  }
  function altFor(el) {
    if (!el || el.type !== 'image') return null;
    const pool = Array.isArray(window._ssImagePool) ? window._ssImagePool : [];
    if (!pool.length) return null;
    const used = deckUsedUrls(-1);
    const anySeen = pool.some(function (x) { return x && x.seen; });      // v101: a looked-at picture, not a blind one
    const p = pool.find(function (x) {
      const u = normUrl(x && x.url);
      return isHttp(u) && !used.has(u) && !takenAlt.has(u) && x.kind !== 'gif' && x.kind !== 'video' && !looksGif(u) && !looksVideo(u)
        && (!anySeen || x.seen) && !deadHost(u);
    });
    if (!p) return null;
    const u = normUrl(p.url);
    takenAlt.add(u);
    return Object.assign({}, el, { src: u, ssSrcUrl: u });
  }
  function slotAlive(id) {
    if (findSlideWithSlot(id) >= 0) return true;
    try { return !!(typeof canvas !== 'undefined' && canvas && canvas.getObjects().some(function (o) { return o && o.ssSlotId === id; })); } catch (e) { return false; }
  }
  // the words to search a replacement picture with: the element's own hint, else its slide's title
  function topicFor(id, el) {
    const own = el && (el.alt || el.query || el.searchQuery || el.title || el.caption);
    if (own && String(own).trim()) return String(own).trim().slice(0, 80);
    let objs = null;
    const i = findSlideWithSlot(id);
    try { if (i >= 0) objs = JSON.parse(slides[i].json).objects; } catch (e) {}
    try { if (!objs && typeof canvas !== 'undefined' && canvas && canvas.getObjects().some(function (o) { return o && o.ssSlotId === id; })) objs = canvas.getObjects(); } catch (e) {}
    let best = null;
    (objs || []).forEach(function (o) {
      if (!o || !/text/i.test(o.type || '') || !String(o.text || '').trim()) return;
      if (!best || (Number(o.fontSize) || 0) > (Number(best.fontSize) || 0)) best = o;
    });
    if (best) return String(best.text).replace(/\s+/g, ' ').trim().slice(0, 80);
    try { if (typeof projectTitle === 'string' && projectTitle.trim()) return projectTitle.trim().slice(0, 80); } catch (e) {}
    return '';
  }
  // a picture whose URL is dead (404, blocked site, not an image): search the same topic and take an unused result
  async function searchedAlts(id, el) {
    if (!el || el.type !== 'image') return [];
    const qs = [];
    const add = function (q) { q = String(q || '').trim(); if (q && qs.indexOf(q) < 0) qs.push(q); };
    add(urlWords(elUrl(el)));
    add(topicFor(id, el));
    qs.slice().forEach(function (q) { const w = q.split(' '); if (w.length > 2) add(w.slice(0, 2).join(' ')); });
    for (let k = 0; k < qs.length; k++) {
      try {
        const r = await fetch('/api/media-search?provider=image&limit=12&q=' + encodeURIComponent(qs[k]));
        const d = await r.json();
        const used = deckUsedUrls(-1);
        const urls = (d.results || []).map(function (x) { return normUrl(x && (x.url || x.src)); })
          .filter(function (u) { return isHttp(u) && !used.has(u) && !takenAlt.has(u) && !looksGif(u) && !looksVideo(u) && !deadHost(u); })
          .slice(0, 3);
        if (urls.length) return urls;
      } catch (e) {}
    }
    return [];
  }
  async function loadMedia(id, el) {
    let obj = await tryLoad(id, el);
    for (let n = 0; !obj && n < 2 && !cancelled.has(id); n++) {
      const alt = altFor(el);
      if (!alt) break;
      console.info('[lazy-media] picture failed, using another one from the pool:', elUrl(el), '->', alt.src);
      obj = await tryLoad(id, alt);
    }
    if (!obj && !cancelled.has(id)) {
      const urls = await searchedAlts(id, el);
      for (let n = 0; !obj && n < urls.length && !cancelled.has(id); n++) {
        takenAlt.add(urls[n]);
        console.info('[lazy-media] picture failed, using a new search result:', elUrl(el), '->', urls[n]);
        obj = await tryLoad(id, Object.assign({}, el, { src: urls[n], ssSrcUrl: urls[n] }));
      }
    }
    // A picture is NEVER given up while its slot is in the deck: the shimmer stays and the same picture is asked
    // for again every 15 s (network back, server not busy any more ...). Only a slot that is gone (slide deleted /
    // rebuilt) stops the loop — and a slot saved in the deck starts it again when its slide is opened.
    let missing = 0, wait = LATER_RETRY_MS;
    while (!obj && !cancelled.has(id)) {
      await sleep(wait);
      wait = Math.min(wait * 2, 120000);           // 15 s, 30 s, 1 min, 2 min … (no flood of failing requests)
      if (cancelled.has(id)) break;
      if (!slotAlive(id)) { if (++missing >= 3) break; continue; }
      missing = 0;
      if (deadHost(elUrl(el))) {                   // that link never works: search again (network may be back)
        const urls = await searchedAlts(id, el);
        for (let n = 0; !obj && n < urls.length && !cancelled.has(id); n++) { takenAlt.add(urls[n]); obj = await tryLoad(id, Object.assign({}, el, { src: urls[n], ssSrcUrl: urls[n] })); }
        continue;
      }
      try { if (window.ssForgetProxyFail) window.ssForgetProxyFail(elUrl(el)); } catch (e) {}
      await acquire();
      try { obj = await realObject(Object.assign({}, el, { _ssLoadMs: 0 })); } catch (e) { obj = null; } finally { release(); }
    }
    return obj;
  }

  function startLoad(id, el) {
    if (slots.has(id)) return slots.get(id).promise;
    const rec = { el: el, promise: null };
    rec.promise = (async function () {
      let obj = null;
      try { obj = await loadMedia(id, el); } catch (e) { obj = null; }
      // the slide that holds this slot may not be stored yet (the image came from the preload cache very fast):
      // keep the result and retry until the slot shows up (max ~30 s)
      if (!obj) { slots.delete(id); cancelled.delete(id); return null; }     // slot is gone: nothing to place
      for (let attempt = 0; attempt < 2500; attempt++) {     // ~5 min: the slide may still be getting built
        let placed = false;
        try { placed = swapIn(id, obj); } catch (e) { console.warn('[lazy-media] swap:', e); placed = true; }
        if (placed || cancelled.has(id)) break;
        early.set(id, obj);
        await new Promise(function (r) { setTimeout(r, 120); });
        if (!early.has(id)) break;           // placed by the object:added hook meanwhile
      }
      early.delete(id);
      slots.delete(id);
      cancelled.delete(id);
      return obj;
    })();
    slots.set(id, rec);
    shimmerLoop();
    return rec.promise;
  }

  // the user may have moved / resized the slot meanwhile: the picture takes the slot's current box
  function fitToSlot(obj, slot) {
    try {
      const sw = slot.width * (slot.scaleX || 1), sh = slot.height * (slot.scaleY || 1);
      const ow = obj.width * (obj.scaleX || 1), oh = obj.height * (obj.scaleY || 1);
      // v100: a picture fills the slot without stretching (cover / contain as the AI asked, see ssCoverFit)
      let fitted = false;
      let spec = {};
      try { spec = JSON.parse(slot.ssSlotEl || '{}') || {}; } catch (e) { spec = {}; }
      if (obj.type === 'image' && !obj.isGif && window.ssCoverFit && sw > 0 && sh > 0) {
        try { fitted = window.ssCoverFit(obj, sw, sh, spec.focus, spec.fit, spec.crop); } catch (e) { fitted = false; }
      }
      if (!fitted && sw > 0 && sh > 0 && ow > 0 && oh > 0) obj.set({ scaleX: (obj.scaleX || 1) * sw / ow, scaleY: (obj.scaleY || 1) * sh / oh });
      const sh2 = (fitted && obj._ssShift) || { x: 0, y: 0 };
      obj.set({ left: slot.left + sh2.x, top: slot.top + sh2.y, angle: slot.angle || 0 });
      obj.setCoords();
    } catch (e) {}
  }
  function slotJsonFromSlide(id) {
    const i = findSlideWithSlot(id);
    if (i < 0) return null;
    try { return (JSON.parse(slides[i].json).objects || []).find(function (o) { return o && o.ssSlotId === id; }) || null; } catch (e) { return null; }
  }

  function swapIn(id, obj) {
    let liveSlot = null;
    try { liveSlot = (typeof canvas !== 'undefined' && canvas) ? canvas.getObjects().find(function (o) { return o && o.ssSlotId === id; }) : null; } catch (e) {}
    if (obj && liveSlot) fitToSlot(obj, liveSlot);
    const json = obj ? serialize(obj) : null;
    if (obj && json) {
      try { json.opacity = (obj.opacity == null ? 1 : obj.opacity); } catch (e) {}
    }
    // 1) the stored slide (any slide, even if the user is looking at another one)
    const i = findSlideWithSlot(id);
    if (i < 0 && !liveSlot) return false;          // not stored anywhere yet -> caller retries
    if (i >= 0 && json && !liveSlot) {
      const sj = slotJsonFromSlide(id);
      if (sj && obj) {
        try {
          const tmp = new (defineSlot())(sj);
          fitToSlot(obj, tmp);
          const j2 = serialize(obj);
          if (j2) { j2.opacity = (obj.opacity == null ? 1 : obj.opacity); patchSlideJson(i, id, j2); }
          else patchSlideJson(i, id, json);
        } catch (e) { patchSlideJson(i, id, json); }
      } else patchSlideJson(i, id, json);
    } else if (i >= 0) patchSlideJson(i, id, json);
    // 2) the live canvas, with a fade-in in exactly the same box
    let live = false;
    try {
      if (typeof canvas !== 'undefined' && canvas) {
        const list = canvas.getObjects();
        const slot = list.find(function (o) { return o && o.ssSlotId === id; });
        if (slot) {
          live = true;
          const z = list.indexOf(slot);
          const wasActive = canvas.getActiveObject && canvas.getActiveObject() === slot;
          if (obj) fitToSlot(obj, slot);
          canvas.remove(slot);
          if (obj) {
            if (wasActive) { try { canvas.setActiveObject(obj); } catch (e) {} }
            const target = (obj.opacity == null ? 1 : obj.opacity);
            obj.__ssTargetOpacity = target;          // saves / thumbnails during the fade use this, not ~0
            obj.set({ opacity: 0 });
            canvas.insertAt(obj, z);
            try { if (obj.isVideo || obj.type === 'videoImage') obj.dirty = true; } catch (e) {}
            obj.animate('opacity', target, {
              duration: FADE_MS, easing: fabric.util.ease.easeOutQuad,
              onChange: function () { canvas.requestRenderAll(); },
              onComplete: function () {
                if (obj.__ssTargetOpacity != null && !obj.__ssRevealOp) { obj.opacity = obj.__ssTargetOpacity; delete obj.__ssTargetOpacity; }
                canvas.requestRenderAll();
                // the open slide's thumbnail: a photo of the canvas now that the picture is fully visible
                try { if (!liveFading() && typeof window.ssPhotoLiveThumb === 'function') window.ssPhotoLiveThumb(); } catch (e) {}
              },
            });
          }
          canvas.requestRenderAll();
        }
      }
    } catch (e) {}
    if (i >= 0) {
      try { if (typeof window.refreshSlideThumb === 'function') window.refreshSlideThumb(i); } catch (e) {}
    }
    try { document.dispatchEvent(new CustomEvent('ss:media-slot', { detail: { id: id, ok: !!obj, slide: i, live: live } })); } catch (e) {}
    return true;
  }

  // a slot that came back from a saved project / undo -> load it again
  function revive(o) {
    if (!o || !o.ssMediaSlot || !o.ssSlotId) return;
    if (early.has(o.ssSlotId)) {                      // its media is already here -> place it right away
      const obj = early.get(o.ssSlotId);
      setTimeout(function () { try { if (swapIn(o.ssSlotId, obj)) early.delete(o.ssSlotId); } catch (e) {} }, 0);
      return;
    }
    if (slots.has(o.ssSlotId)) return;
    let el = null;
    try { el = JSON.parse(o.ssSlotEl || 'null'); } catch (e) { el = null; }
    if (!el) return;
    startLoad(o.ssSlotId, el);
  }
  function hookCanvas() {
    try {
      if (typeof canvas === 'undefined' || !canvas) return false;
      if (canvas.__ssLazyHooked) return true;
      canvas.__ssLazyHooked = true;
      canvas.on('object:added', function (e) { if (e && e.target && e.target.ssMediaSlot) { revive(e.target); shimmerLoop(); } });
      return true;
    } catch (e) { return false; }
  }

  // ------------------------------------------------------------------ 3) preload from the stream
  const seen = new Set();
  const queue = [];
  let running = 0;
  const MAX_PARALLEL = 4;
  function pump() {
    while (running < MAX_PARALLEL && queue.length) {
      const job = queue.shift();
      running++;
      Promise.resolve().then(job).catch(function () {}).then(function () { running--; pump(); });
    }
  }
  function preload(url) {
    url = normUrl(url);
    if (!isHttp(url) || seen.has(url)) return;
    seen.add(url);
    if (seen.size > 400) seen.clear();
    if (looksGif(url)) {
      const im = new Image();
      im.decoding = 'async';
      im.src = /(tenor|giphy|klipy)\.com|\.gif(\?|#|$)/i.test(url) ? url : ('/api/proxy-image?raw=1&url=' + encodeURIComponent(url));
      return;
    }
    if (looksVideo(url)) {
      queue.push(function () {
        return new Promise(function (res) {
          try {
            const v = document.createElement('video');
            v.preload = 'auto'; v.muted = true; v.src = url;
            const done = function () { res(); };
            v.onloadeddata = done; v.onerror = done;
            setTimeout(done, 8000);
          } catch (e) { res(); }
        });
      });
      return pump();
    }
    // static image: the same function the slide uses -> its cache makes the later load instant
    queue.push(function () {
      return (typeof resolveRemoteToDataUrl === 'function') ? resolveRemoteToDataUrl(url) : Promise.resolve();
    });
    pump();
  }
  const URL_RE = /"(?:src|url|gifUrl|videoUrl|image|imageUrl|backgroundImage|background|bg)"\s*:\s*"(https?:\/\/[^"\\\s]+)"/g;
  let scanPos = 0;
  function scanStream(buf) {
    buf = String(buf || '');
    if (buf.length < scanPos) scanPos = 0;                 // new stream
    const from = Math.max(0, scanPos - 400);              // overlap: a URL may be split between chunks
    const part = buf.slice(from);
    let m;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(part))) preload(m[1]);
    scanPos = buf.length;
  }
  function resetStream() { scanPos = 0; }

  // ------------------------------------------------------------------ 5) one URL once per presentation
  function deckUsedUrls(skipIndex) {
    const used = new Set();
    try {
      (slides || []).forEach(function (s, i) {
        // the slide being rebuilt (replace_slide, also applied a 2nd time when its JSON block closes) does not count
        if (!s || typeof s.json !== 'string' || i === skipIndex || s._ssPH) return;
        let d = null;
        try { d = JSON.parse(s.json); } catch (e) { return; }
        (d.objects || []).forEach(function (o) {
          if (!o) return;
          [o.ssSrcUrl, o.gifUrl, o.videoUrl, isHttp(o.src) ? o.src : ''].forEach(function (u) { if (u && isHttp(normUrl(u))) used.add(normUrl(u)); });
          if (o.ssSlotEl) { try { const e = JSON.parse(o.ssSlotEl); const u = normUrl(elUrl(e)); if (isHttp(u)) used.add(u); } catch (e2) {} }
        });
      });
    } catch (e) {}
    return used;
  }
  /** Before an AI slide is built: an image URL already used in this presentation is replaced by an unused one
   *  from the server's session pool (same kind), or the element is dropped. Text is never touched. */
  function dedupeElements(elements) {
    if (!Array.isArray(elements) || !aiActive()) return elements;
    const used = deckUsedUrls(typeof window._ssBuildTargetIdx === 'number' ? window._ssBuildTargetIdx : -1);
    const pool = Array.isArray(window._ssImagePool) ? window._ssImagePool : [];
    const out = [];
    elements.forEach(function (el) {
      const isMedia = el && (el.type === 'image' || el.type === 'gifImage' || el.isGif || el.type === 'videoImage' || el.isVideo);
      if (!isMedia) { out.push(el); return; }
      const u = normUrl(elUrl(el));
      if (!isHttp(u) || !used.has(u)) { if (isHttp(u)) used.add(u); out.push(el); return; }
      const gif = !!(el.isGif || el.type === 'gifImage' || looksGif(u));
      const alt = pool.find(function (p) {
        const pu = normUrl(p && p.url);
        return isHttp(pu) && !used.has(pu) && (!!(p.kind === 'gif') === gif);
      });
      if (!alt) { out.push(el); return; }        // no unused one: a repeated picture is better than an empty place
      const nu = normUrl(alt.url);
      used.add(nu);
      const copy = Object.assign({}, el);
      if (copy.gifUrl) copy.gifUrl = nu;
      if (copy.videoUrl) copy.videoUrl = nu;
      copy.src = nu;
      if (copy.ssSrcUrl) copy.ssSrcUrl = nu;
      out.push(copy);
    });
    return out;
  }

  // fabric drops a saved picture whose URL does not load when the slide is opened (and the next save loses it for
  // good). Instead a shimmer slot takes its place at the same box; it keeps the URL and loads the picture again.
  // While the main slide canvas loads (window.__ssMainCanvasLoading, set by loadSlideCanvas), a picture from the
  // internet that is not there within MAIN_LOAD_WAIT_MS does not hold the slide back: its slot is shown and the
  // picture fades in when it arrives. (A load that never ended kept «AI is working» on, and then NO edit was saved.)
  const MAIN_LOAD_WAIT_MS = 1500;
  function savedPictureSlot(object, url) {
    try {
      const sx = Number(object.scaleX) || 1, sy = Number(object.scaleY) || 1;
      const el = {
        type: 'image', src: url, ssSrcUrl: url,
        left: object.left, top: object.top, angle: object.angle || 0,
        width: Math.max(1, Math.round((Number(object.width) || 200) * sx)),
        height: Math.max(1, Math.round((Number(object.height) || 150) * sy)),
      };
      ['opacity', 'imageNumber', 'imageHash', 'id', '_oid'].forEach(function (k) { if (object[k] != null) el[k] = object[k]; });
      return slotFor(el, { noLoad: true });
    } catch (e) { return null; }
  }
  function patchImageFromObject() {
    if (typeof fabric === 'undefined' || !fabric.Image || fabric.Image.__ssSafe) return;
    const orig = fabric.Image.fromObject;
    if (typeof orig !== 'function') return;
    fabric.Image.fromObject = function (object, callback) {
      const url = object && (isHttp(object.ssSrcUrl) ? object.ssSrcUrl : (isHttp(object.src) ? object.src : ''));
      let done = false;
      const finish = function (img, isError) { if (done) return; done = true; if (callback) callback(img, isError); };
      const srcIsHttp = object && isHttp(object.src);       // a data: URL is already here: never slow
      if (url && srcIsHttp && deadHost(object.src) && !window.__ssLazyMediaOff) {          // known dead link: no request at all
        const sl = savedPictureSlot(object, url);
        if (sl) { setTimeout(function () { finish(sl, false); }, 0); return; }
      }
      if (url && srcIsHttp && window.__ssMainCanvasLoading && !window.__ssLazyMediaOff) {
        setTimeout(function () { if (!done) { const sl = savedPictureSlot(object, url); if (sl) finish(sl, false); } }, MAIN_LOAD_WAIT_MS);
      }
      return orig.call(this, object, function (img, isError) {
        if (done) return;
        if ((img && !isError) || !url || window.__ssLazyMediaOff) { finish(img, isError); return; }
        const slot = savedPictureSlot(object, url);
        finish(slot || img, slot ? false : isError);
      });
    };
    fabric.Image.__ssSafe = true;
  }

  // An object that is fading in (picture just arrived, slide reveal) is saved with its TARGET opacity: a save or a
  // thumbnail taken in the middle of a fade stored the picture (half) invisible — the sidebar lost it until a click.
  function patchToObject() {
    if (typeof fabric === 'undefined' || !fabric.Object || fabric.Object.prototype.__ssOpPatched) return;
    const orig = fabric.Object.prototype.toObject;
    fabric.Object.prototype.toObject = function (props) {
      const o = orig.call(this, props);
      if (o && this.__ssTargetOpacity != null) o.opacity = this.__ssTargetOpacity;
      return o;
    };
    fabric.Object.prototype.__ssOpPatched = true;
  }
  /** true while something on the live canvas is still fading in (its photo would miss it) */
  function liveFading() {
    try { return !!(typeof canvas !== 'undefined' && canvas && canvas.getObjects().some(function (o) { return o && o.__ssTargetOpacity != null; })); } catch (e) { return false; }
  }

  // Slides that are not open: a stored slot (or a stored picture with a dead link) is loaded too — before, only the open
  // slide loaded its pictures, so the other slides' thumbnails stayed grey until each one was clicked.
  function reviveAll() {
    try {
      if (typeof slides === 'undefined' || !Array.isArray(slides) || window.__ssLazyMediaOff) return;
      slides.forEach(function (s, i) {
        if (!s || typeof s.json !== 'string' || s._ssPH) return;
        const hasSlot = s.json.indexOf('ssMediaSlot') >= 0;
        const hasDead = DEAD_HOST_RE.test(s.json) || /loremflickr\.com|picsum\.photos|source\.unsplash\.com/i.test(s.json);
        if (!hasSlot && !hasDead) return;
        let d;
        try { d = JSON.parse(s.json); } catch (e) { return; }
        let changed = false;
        (d.objects || []).forEach(function (o, k) {
          if (!o) return;
          if (o.type === 'image' && isHttp(o.src) && deadHost(o.src)) {      // stored dead picture -> slot (keeps its box)
            const sl = savedPictureSlot(o, o.ssSrcUrl && isHttp(o.ssSrcUrl) ? o.ssSrcUrl : o.src);
            if (sl) { d.objects[k] = serialize(sl) || o; changed = true; }
          }
        });
        if (changed) {
          // the open slide: the live canvas is the truth, it is not rewritten here
          if (i === activeIndex) return;
          s.json = JSON.stringify(d);
        }
        (d.objects || []).forEach(function (o) {
          if (!o || !o.ssMediaSlot || !o.ssSlotId || slots.has(o.ssSlotId) || early.has(o.ssSlotId)) return;
          let el = null;
          try { el = JSON.parse(o.ssSlotEl || 'null'); } catch (e) { el = null; }
          if (el) startLoad(o.ssSlotId, el);
        });
      });
    } catch (e) {}
  }

  window.SSLazyMedia = {
    shouldDefer: shouldDefer, slotFor: slotFor, preload: preload, scanStream: scanStream, resetStream: resetStream,
    reflowWhenFontsReady: reflowWhenFontsReady, dedupeElements: dedupeElements, deckUsedUrls: deckUsedUrls,
    pending: function () { let n = 0; slots.forEach(function (_r, id) { if (!cancelled.has(id)) n++; }); return n; },
    /** a slide is rebuilt/removed: its old slots will never be shown */
    forgetSlotsIn: function (json) {
      try {
        const d = typeof json === 'string' ? JSON.parse(json || '{}') : (json || {});
        (d.objects || []).forEach(function (o) { if (o && o.ssSlotId && slots.has(o.ssSlotId)) cancelled.add(o.ssSlotId); });
      } catch (e) {}
    },
    liveFading: liveFading,
    reviveAll: reviveAll, deadHost: deadHost, urlWords: urlWords,
    whenIdle: function () { return Promise.all(Array.from(slots.values()).map(function (r) { return r.promise; })); },
    FADE_MS: FADE_MS,
  };

  preloadFonts();
  defineSlot();
  patchImageFromObject();
  patchToObject();
  // the app may create (or re-create) the main canvas after this file ran -> keep the hook attached
  hookCanvas();
  setInterval(hookCanvas, 1000);
  setInterval(reviveAll, 4000);
})();
