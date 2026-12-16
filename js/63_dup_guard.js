// v101: «sometimes the same picture is put where two different pictures should be».
//
// Duplicate URLs were already blocked, but the same photo often comes under two different addresses (a thumbnail and
// the original, the same photo on two sites), and when the pool had no unused picture the old rule kept the repeat.
// This file looks at the pictures themselves: when an AI answer has finished (no stream, no actions, no pictures
// still loading), every picture on the slides it changed gets a small fingerprint (dHash, 64 bits). A picture that
// looks the same as another picture in the deck is replaced by a picture the picture model looked at and found fitting
// (server pool, unused). The user's own uploads are never replaced, and nothing happens when the user asked for the
// same picture on several slides.
(function () {
  'use strict';
  const QUIET_MS = 1800;
  const SAME_BITS = 6;            // Hamming distance of two 64-bit fingerprints that still counts as «the same photo»
  const WANTS_SAME_RE = /bir\s*xil|shu\s+rasm|o.sha\s+rasm|hamma\s+(slayd|varaq)|har\s+bir\s+(slayd|varaq)|barcha\s+(slayd|varaq)|#\s*\d|\blogo|same\s+(picture|image|photo)|every\s+slide|одинаков|тот\s+же|кажд/i;

  let snap = null, armed = false, quietSince = 0, wantsSame = false;
  const hashes = new Map();       // picture key -> Promise<string|null>

  const busy = () => {
    try {
      if (isAiStreaming || isAiApplyingCommands) return true;
      if (window.ssPlanBusy && window.ssPlanBusy()) return true;
      if (window.SSLazyMedia && SSLazyMedia.pending && SSLazyMedia.pending() > 0) return true;
    } catch (e) {}
    return false;
  };
  const deck = () => { try { return Array.isArray(slides) ? slides : []; } catch (e) { return []; } };
  const isHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);
  const keyOf = (src) => String(src || '').length + ':' + String(src || '').slice(0, 96) + String(src || '').slice(-48);

  function loadable(src) {
    if (/^data:image\//i.test(src)) return src;
    if (isHttp(src)) return '/api/proxy-image?url=' + encodeURIComponent(src);    // same origin: pixels can be read
    return null;
  }
  // dHash: 9x8 grey picture, each bit = «this pixel is brighter than its right neighbour»
  function fingerprint(src) {
    const k = keyOf(src);
    if (hashes.has(k)) return hashes.get(k);
    const p = new Promise(function (resolve) {
      const u = loadable(src);
      if (!u) return resolve(null);
      const im = new Image();
      im.crossOrigin = 'anonymous';
      const done = function (v) { clearTimeout(t); resolve(v); };
      const t = setTimeout(function () { resolve(null); }, 12000);
      im.onload = function () {
        try {
          const c = document.createElement('canvas'); c.width = 9; c.height = 8;
          const g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(im, 0, 0, 9, 8);
          const d = g.getImageData(0, 0, 9, 8).data;
          let bits = '';
          for (let y = 0; y < 8; y++) {
            for (let x = 0; x < 8; x++) {
              const a = (y * 9 + x) * 4, b = a + 4;
              const la = d[a] * 0.299 + d[a + 1] * 0.587 + d[a + 2] * 0.114;
              const lb = d[b] * 0.299 + d[b + 1] * 0.587 + d[b + 2] * 0.114;
              bits += la > lb ? '1' : '0';
            }
          }
          // a flat picture (one colour) has no shape to compare: never «the same» as another one
          done(/^(0+|1+)$/.test(bits) ? null : bits);
        } catch (e) { done(null); }
      };
      im.onerror = function () { done(null); };
      im.src = u;
    });
    hashes.set(k, p);
    return p;
  }
  function distance(a, b) { let n = 0; for (let i = 0; i < 64; i++) if (a[i] !== b[i]) n++; return n; }

  function pictures() {
    const out = [];
    deck().forEach(function (s, si) {
      let d = null;
      try { d = JSON.parse(s.json || '{}'); } catch (e) { return; }
      (d.objects || []).forEach(function (o, oi) {
        if (!o || o.type !== 'image' || o.isGif || o.isVideo || !o.src) return;
        out.push({ si: si, oi: oi, o: o, fromWeb: isHttp(o.ssSrcUrl) || isHttp(o.src) });
      });
    });
    return out;
  }
  function altPicture(used) {
    const pool = Array.isArray(window._ssImagePool) ? window._ssImagePool : [];
    const R = window._ssRejected;
    return pool.find(function (p) {
      const u = p && p.url;
      return isHttp(u) && p.seen && p.kind !== 'gif' && p.kind !== 'video' && !used.has(u) && !(R && R.has(u));
    }) || null;
  }
  function replace(pic, url) {
    const s = deck()[pic.si];
    if (!s || !window.SSLazyMedia || !SSLazyMedia.slotFor) return false;
    const o = pic.o;
    const w = (o.width || 100) * (o.scaleX || 1), h = (o.height || 100) * (o.scaleY || 1);
    const slot = SSLazyMedia.slotFor({ type: 'image', src: url, left: o.left, top: o.top, width: w, height: h, angle: o.angle || 0,
      imageNumber: o.imageNumber, _oid: o._oid, fit: 'cover' });
    if (!slot) return false;
    let j = null;
    try { j = slot.toObject(typeof SERIALIZE_PROPS !== 'undefined' ? SERIALIZE_PROPS : []); } catch (e) { j = null; }
    if (!j) return false;
    if (pic.si === activeIndex && typeof canvas !== 'undefined' && canvas) {
      const live = canvas.getObjects().find(function (x) { return x && x.type === 'image' && ((o._oid != null && x._oid === o._oid) || x.src === o.src || x.getSrc && x.getSrc() === o.src); });
      if (live) {
        const z = canvas.getObjects().indexOf(live);
        canvas.remove(live); canvas.insertAt(slot, z, false); canvas.requestRenderAll();
        try { saveCurrentSlideState({ force: true }); } catch (e) { try { saveCurrentSlideState(); } catch (e2) {} }
        return true;
      }
    }
    try {
      const d = JSON.parse(s.json || '{}');
      d.objects[pic.oi] = j;
      s.json = JSON.stringify(d);
      try { refreshSlideThumb(pic.si); } catch (e) {}
      return true;
    } catch (e) { return false; }
  }

  async function check(changed) {
    const pics = pictures();
    if (pics.length < 2) return 0;
    const fps = await Promise.all(pics.map(function (p) { return fingerprint(p.o.src); }));
    const used = (window.SSLazyMedia && SSLazyMedia.deckUsedUrls) ? SSLazyMedia.deckUsedUrls(-1) : new Set();
    let n = 0;
    const kept = [];
    for (let i = 0; i < pics.length; i++) {
      const fp = fps[i];
      if (!fp) continue;
      const twin = kept.find(function (k) { return distance(k.fp, fp) <= SAME_BITS; });
      if (!twin) { kept.push({ fp: fp, p: pics[i] }); continue; }
      // which one goes: a picture from the internet on a slide this answer changed; the user's upload always stays
      let victim = pics[i];
      if (!victim.fromWeb && twin.p.fromWeb && changed.has(twin.p.si)) { victim = twin.p; twin.p = pics[i]; }
      if (!victim.fromWeb || !changed.has(victim.si)) continue;
      const alt = altPicture(used);
      if (!alt) continue;                         // no looked-at picture left: keep it rather than leave a hole
      used.add(alt.url);
      if (replace(victim, alt.url)) { n++; console.info('[dup-guard] the same picture twice: slide', victim.si + 1, '->', alt.url); }
    }
    if (n) { try { renderSidebar(); } catch (e) {} }
    return n;
  }
  window.ssDupGuardCheck = function (slideIdxs) {     // tests / manual: check now
    const ch = new Set(Array.isArray(slideIdxs) ? slideIdxs : deck().map(function (_s, i) { return i; }));
    return check(ch);
  };

  function wrap() {
    const orig = window.sendOverSocket;
    if (typeof orig !== 'function' || orig._ssDupGuard) return !!(orig && orig._ssDupGuard);
    const wrapped = function (payload) {
      try {
        if (payload && typeof payload === 'object' && !payload.type && 'prompt' in payload && !(payload.mode === 'generate' && armed)) {
          try { saveCurrentSlideState(); } catch (e) {}
          snap = deck().map(function (s) { return (s && s.json) || ''; });
          wantsSame = WANTS_SAME_RE.test(String(payload.prompt || ''));
          armed = !window.__ssNoDupGuard;
          quietSince = 0;
        }
      } catch (e) {}
      return orig.apply(this, arguments);
    };
    wrapped._ssDupGuard = true;
    Object.keys(orig).forEach(function (k) { try { wrapped[k] = orig[k]; } catch (e) {} });
    window.sendOverSocket = wrapped;
    return true;
  }

  function tick() {
    if (!armed) return;
    if (busy()) { quietSince = 0; return; }
    if (!quietSince) { quietSince = Date.now(); return; }
    if (Date.now() - quietSince < QUIET_MS) return;
    armed = false;
    if (wantsSame || window._userStoppedAi) return;
    const changed = new Set();
    deck().forEach(function (s, i) { if (!snap || !s || s.json !== snap[i]) changed.add(i); });
    if (changed.size) check(changed).catch(function () {});
  }

  let tries = 0;
  const t = setInterval(function () { if (wrap() || ++tries > 100) clearInterval(t); }, 200);
  setInterval(tick, 600);
})();
