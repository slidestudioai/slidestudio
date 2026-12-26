    async function sendSidebarAiPrompt() {
      if (!isUserLoggedIn()) { requireLoginToast(); return; }
      const tokenOk = await ensureValidToken();
      if (!tokenOk) return;
      const _cont = _continueOverride; _continueOverride = null;
      if (window._autoContinuing) { window._autoContinuing = false; } else { window._autoContCount = 0; }

      try { if (window.Monitoring && typeof window.Monitoring.guardSend === 'function' && !window.Monitoring.guardSend()) return; } catch (e) {  }

      if (isAiStreaming && !_cont) {
        showToast("AI hali javob bermoqda. Tugaguncha kuting yoki To'xtatishni bosing.", 'error');
        return;
      }
      if (isAiStreaming && _cont) {

        try { stopAiStream(); } catch (e) {}
      }
      const inputEl = document.getElementById('aiSidebarInput');
      const promptText = _cont ? _cont.prompt : (inputEl.value || '').trim();
      const aiImagesCount = uploadedImagesStore.filter(i => i.type === 'ai' && !i.sent).length;
      const pendingCount = pendingImagesStore.length;
      if (!promptText && aiImagesCount === 0 && pendingCount === 0) {
        showToast("Buyruq yozing yoki rasm biriktiring!", 'error');
        return;
      }
      if (!_cont) { inputEl.value = ''; autoGrowSidebarInput(inputEl); }
      const attachedImagesList = _cont ? [] : uploadedImagesStore.filter(i => i.type === 'ai' && !i.sent);
      // sent pictures leave the preview bar (they are shown in the message) but stay known by number (#N) and notes
      attachedImagesList.forEach((i) => { i.sent = true; });
      try { renderChatPreviews(); } catch (e) {}

      if (!_cont) {
        const _shownPrompt = promptText || '[Rasm]';
        appendAiChatMessage('user', _shownPrompt, attachedImagesList);
        saveMessageToLocal('user', _shownPrompt);
      }
      currentBotMsgId = appendAiChatMessage('bot', '💭 ...');
      // v34: bu tur uchun balans snapshoti — AI balansdan ko'p yangi slayd yaratib yuborsa, ortiqchasi bajarilmaydi
      try {
        window.__ssTurnSlides = 0; window.__ssTurnWarned = false;
        window.__ssTurnBal = (typeof Monitoring !== 'undefined' && Monitoring.totalCredits) ? Monitoring.totalCredits() : 0;
      } catch (e) { window.__ssTurnBal = 0; }
      saveCurrentSlideState();
      capturePreAiSnapshot();
      const aiImages = uploadedImagesStore.filter(i => i.type === 'ai').map(i => i.base64);
      const slideImagesContext = uploadedImagesStore
        .filter(i => i.type === 'slide')
        .map(i => ({ number: i.globalNum, tag: `#${i.globalNum}-rasm`, width: i.width, height: i.height }));
      // every picture attached for the AI and not placed on a slide yet — also the ones sent with an EARLIER message
      // («rasm qanday?» … then «endi shuni qo'y»): before, only this message's pictures were listed, so the AI did
      // not know #N existed any more and could not place it
      const aiImagesContext = uploadedImagesStore
        .filter(i => i.type === 'ai' && i.globalNum != null && (attachedImagesList.includes(i) || !findObjectByImageNumber(i.globalNum)))
        .slice(-8)
        .map(i => Object.assign({ number: i.globalNum, tag: `#${i.globalNum}-rasm`, width: i.width, height: i.height },
          attachedImagesList.includes(i) ? {} : { attached_earlier: true }));
      const pendingImagesContext = getPendingImagesMeta();
      const deckMap = extractDeckStateMap();
      const visual = collectVisualContext();
      const deckState = {
        scope: 'all_slides',
        presentation: deckMap,
        slide_images_pending: [...pendingImagesContext, ...slideImagesContext, ...aiImagesContext],
        placed_images: visual.meta.filter(m => m.placed),
        next_object_id: globalObjectIdCounter + 1,
        next_global_image_number: globalImageCounter + 1,
        active_slide_index: activeIndex + 1,
      };
      const allImageObjects = attachedImagesList
        .map(i => i.base64)
        .filter(Boolean)
        .slice(0, 5);
      const fullImagesMeta = [
        ...pendingImagesContext,
        ...aiImagesContext,
        ...slideImagesContext,
        ...visual.meta.filter(m => m.placed).map(m => ({
          number: m.number, slide: m.slide, placed: true,
          width: m.width, height: m.height,
          kind: m.kind || 'image',
          tag: m.kind === 'gif' ? `#${m.number}-GIF` : `#${m.number}-rasm`,
        })),
      ];
      const gifCount = visual.meta.filter(m => m.placed && m.kind === 'gif').length;
      const reportLines = (lastActionReport || []).slice(-20);
      const reportHint = reportLines.length
        ? `\n[OLDINGI AMALLAR HISOBOTI — HAQIQIY NATIJA]\n` + reportLines.join('\n') +
          `\nBu — sizning oldingi javobingizdagi amallarning HAQIQIY bajarilish natijasi. ` +
          `Agar biror amal ❌ bilan belgilangan bo'lsa, u BAJARILMAGAN — foydalanuvchiga yolg'on aytmang, ` +
          `kerak bo'lsa qayta urinib ko'ring yoki xatoni tushuntiring. ` +
          `Agar hammasi ✅ bo'lsa, ish TUGALLANGAN — xuddi shu amalni QAYTA bajarmang.`
        : '';
      const _balLeft = (function () {
        try {
          if (window.Monitoring && Monitoring.isUnlimited && Monitoring.isUnlimited()) return null;   // v101: ∞ — no balance line for the AI
          if (window.Monitoring && typeof Monitoring.totalCredits === 'function') return Monitoring.totalCredits();
        } catch (e) {}
        return null;
      })();
      const dynamicHint = [
        `Faol slayd: ${activeIndex + 1}/${slides.length}.`,
        `Keyingi rasm #: ${globalImageCounter + 1}.`,
        gifCount > 0 ? `Slaydlarda ${gifCount} ta jonli GIF bor (ular #raqam-GIF bilan belgilangan).` : '',
        (_balLeft !== null) ? (`FOYDALANUVCHI BALANSI: ${_balLeft} ta varaq qoldi.` + (_balLeft <= 0 ? ' Balans 0 — yangi slayd yarata olmaydi, faqat mavjudlarini tahrirlashi mumkin. Foydalanuvchiga xushmuomalalik bilan ayt.' : (_balLeft <= 3 ? ' Balans kam — ko\'p slayd so\'rasa ogohlantir.' : ''))) : '',
      ].filter(Boolean).join(' ') + reportHint;
      const payload = {
        token: supabaseToken,
        chat_id: currentChatId,
        scope: 'all_slides',
        ui_lang: (window.SSI18n ? SSI18n.lang : 'en'),     // v66: til aniq bo'lmasa AI shu tilda javob beradi
        prompt: promptText,
        system_hint: dynamicHint + (_cont ? '\n' + _cont.hint : '') + (function () { try { var g = window.SlideGuard ? window.SlideGuard.beforeSend(promptText, !!_cont) : ''; return (g && !(_cont && _cont.hint && _cont.hint.indexOf('SLAYD SONI QOIDASI') >= 0)) ? '\n' + g : ''; } catch (e) { return ''; } })(),
        deck_state: JSON.stringify(deckState),
        active_slide_index: activeIndex + 1,
        images_base64: [],
        images_meta: fullImagesMeta,
        chat_history: _cont ? _cont.history : collectChatHistory(10),
        model: document.getElementById('aiModelSelect').value,
      };

      _streamCtx = {
        id: 'int_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        prompt: _cont ? _cont.origPrompt : promptText,
        prevPartial: _cont ? _cont.prevPartial : '',
      };
      startAiStream();
      if (!sendOverSocket(payload)) {
        const _failId = _streamCtx && _streamCtx.id;
        isAiStreaming = false;
        _streamCtx = null;
        if (_failId) _writeInterrupted(_readInterrupted().filter((e) => e.id !== _failId));
        clearAiWatchdog();
        updateSendButtons(false);
      } else if (_cont && _cont.entry) {

        clearInterrupted(_cont.entry.id);
      }
    }
    function collectVisualContext() {
      const seenNumbers = new Set();
      const images = [];
      const meta = [];
      const pendingSources = [
        ...uploadedImagesStore.filter(i => i.type === 'slide'),
        ...bottomAiImages,
      ];
      pendingSources.forEach((img) => {
        if (!img || !img.base64 || !img.base64.startsWith('data:image')) return;
        if (seenNumbers.has(img.globalNum)) return;
        seenNumbers.add(img.globalNum);
        meta.push({
          number: img.globalNum,
          slide: null,
          placed: false,
          width: img.width,
          height: img.height,
          description: img.description || '',
        });
      });
      slides.forEach((s, idx) => {
        let parsed = {};
        try { parsed = JSON.parse(s.json || '{}'); } catch (e) { return; }
        (parsed.objects || []).forEach((o) => {
          if (o.type !== 'image' || !o.imageNumber) return;
          if (seenNumbers.has(o.imageNumber)) return;
          const isGif = !!(o.isGif || o.type === 'gifImage' || o.gifUrl);
          if (isGif) {
            seenNumbers.add(o.imageNumber);
            meta.push({
              number: o.imageNumber,
              slide: idx + 1,
              placed: true,
              kind: 'gif',
              width: Math.round((o.width || 0) * (o.scaleX || 1)),
              height: Math.round((o.height || 0) * (o.scaleY || 1)),
              url: o.gifUrl || o.src || '',
            });
            return;
          }
          if (!o.src || typeof o.src !== 'string' || !o.src.startsWith('data:image')) return;
          seenNumbers.add(o.imageNumber);
          images.push({ number: o.imageNumber, b64: o.src });
          meta.push({
            number: o.imageNumber,
            slide: idx + 1,
            placed: true,
            kind: 'image',
            width: o.width,
            height: o.height,
          });
        });
      });
      return { images, meta };
    }
    function extractDeckStateMap() {
      saveCurrentSlideState();
      return slides.map((s, idx) => {
        let parsed = {};
        try { parsed = JSON.parse(s.json || '{}'); } catch (e) {}
        const objects = (parsed.objects || []).map((o, zIdx) => {
          const isGif = !!(o.isGif || o.type === 'gifImage' || o.gifUrl);
          const isImg = isGif || o.type === 'image' || o.type === 'videoImage' || o.type === 'embedVideo' || o.isVideo || o.isEmbed;
          const isText = o.type === 'textbox' || o.type === 'i-text' || o.type === 'text';
          const entry = {
            id: o._oid != null ? o._oid : null,
            type: isGif ? 'gif' : (isText ? 'text' : o.type),
            kind: isGif ? 'gif' : (isImg ? 'image' : (isText ? 'text' : 'shape')),
            left: Math.round(o.left || 0),
            top: Math.round(o.top || 0),
            width: Math.round((o.width || 0) * (o.scaleX || 1)),
            height: Math.round((o.height || 0) * (o.scaleY || 1)),
            angle: Math.round(o.angle || 0),
            z: zIdx,
            fill: o.fill || null,
            stroke: o.stroke || null,
            opacity: o.opacity != null ? o.opacity : 1,
          };
          // v59: AI slaydni to'liq ko'rsin — shakl turi, burchak, chiziq, soya, matn uslubi, animatsiya vaqti
          const shapeName = { rect: 'rect', circle: 'circle', ellipse: 'ellipse', triangle: 'triangle', line: 'line', polygon: 'polygon', path: 'path', group: 'group' }[o.type];
          if (!isText && !isImg && shapeName) entry.shape = shapeName;
          if (!isText && !isImg && o.shapeType) { entry.type = 'shape'; entry.shape = o.shapeType; }   // v62: star5, heart, arrow_right ...
          if (o.type === 'rect') { entry.rx = Math.round(o.rx || 0); entry.ry = Math.round(o.ry || 0); }
          if (o.type === 'circle' && o.radius) entry.radius = Math.round(o.radius * (o.scaleX || 1));
          if (o.strokeWidth && o.stroke) entry.strokeWidth = o.strokeWidth;
          if (Array.isArray(o.strokeDashArray) && o.strokeDashArray.length) entry.strokeDashArray = o.strokeDashArray;
          if (o.shadow) {
            const sh = typeof o.shadow === 'string' ? o.shadow : [o.shadow.color, o.shadow.blur, o.shadow.offsetX, o.shadow.offsetY].join(' ');
            entry.shadow = sh;
          }
          if (o.flipX) entry.flipX = true;
          if (o.flipY) entry.flipY = true;
          if (o.ssKit) {
            entry.kit = o.ssKit; entry.kitRole = o.ssRole || 'part';
            // v131: the block's name and style — before, the AI saw 20 loose texts and lines and rebuilt them by hand
            if (o.ssRole) entry.ssRole = o.ssRole;
            if (o.ssKitItem) entry.ssKitItem = o.ssKitItem;
            if (o.ssKitStyle) entry.ssKitStyle = o.ssKitStyle;
          }
          if (o.ssIcon) { entry.type = 'icon'; entry.kind = 'icon'; entry.icon = o.ssIcon; entry.fill = o.ssIconColor || null; delete entry.shape; }   // v104   // v67: dizayn to'plami (kartochka/ramka) qismi
          if (o.ssKitItem === 'crossword') {                     // v71: krossvord — AI uni element sifatida ko'radi
            if (o.cwData) {
              try {
                const cw = JSON.parse(o.cwData);
                entry.type = 'crossword'; entry.kind = 'crossword'; delete entry.shape;
                entry.words = (cw.words || []).slice(0, 14).map((w) => ({ answer: String(w.answer || '').slice(0, 30), clue: String(w.clue || '').slice(0, 160) }));
                entry.showAnswers = !!cw.showAnswers; entry.showClues = cw.showClues !== false;
              } catch (e) {}
            } else entry.partOf = 'crossword';
          }
          if (isText) {
            entry.text = (o.text || '').substring(0, 600);
            entry.fontSize = o.fontSize ? Math.round(o.fontSize * (o.scaleY || 1)) : null;
            entry.fontFamily = o.fontFamily || null;
            if (o.fontWeight && o.fontWeight !== 'normal' && o.fontWeight !== 400) entry.fontWeight = o.fontWeight;
            if (o.fontStyle && o.fontStyle !== 'normal') entry.fontStyle = o.fontStyle;
            if (o.textAlign && o.textAlign !== 'left') entry.textAlign = o.textAlign;
            if (o.underline) entry.underline = true;
            if (o.linethrough) entry.linethrough = true;
            if (o.lineHeight && Math.abs(o.lineHeight - 1.16) > 0.01) entry.lineHeight = o.lineHeight;
            if (o.charSpacing) entry.charSpacing = o.charSpacing;
            if (o.textBackgroundColor) entry.textBackgroundColor = o.textBackgroundColor;
          }
          // v101: the real address of a picture (a proxied one keeps it in ssSrcUrl; src is then data:…). Never cut:
          // a cut URL made the AI's rebuilt slide load nothing and another picture took its place.
          if (isImg) { const _u = (typeof o.ssSrcUrl === 'string' && /^https?:/i.test(o.ssSrcUrl)) ? o.ssSrcUrl : ((typeof o.src === 'string' && /^https?:/i.test(o.src)) ? o.src : ''); if (_u && _u.length <= 700) entry.src = _u; }
          if (isGif && typeof o.gifUrl === 'string' && /^https?:/i.test(o.gifUrl)) entry.src = o.gifUrl.slice(0, 160);
          if (isImg && o.imageNumber != null) entry.imageNumber = o.imageNumber;
          if (o.type === 'embedVideo' || o.isEmbed) { entry.type = 'video'; entry.url = o.embedUrl || ''; }
          if (o.type === 'slideButton' || o.isButton) { entry.type = 'button'; entry.kind = 'button'; entry.text = o.btnLabel || ''; entry.click = o.btnAction || 'next'; entry.target = o.btnTarget || ''; }
          if (o.animName) {
            entry.animation = o.animName;
            if (typeof o.animDur === 'number') entry.animDur = o.animDur;
            if (typeof o.animDelay === 'number' && o.animDelay) entry.animDelay = o.animDelay;
            if (o.animLoop) entry.animLoop = true;
          }
          return entry;
        });
        const slideEntry = {
          slide: idx + 1, slide_index: idx + 1,
          background: (typeof parsed.background === 'string' && parsed.background) || '#ffffff',
          imageNumbers: s.imageNumbers || [],
          objects: objects,
        };
        // v104: the slide's place in the story (cover / agenda / body / conclusion), title and layout — the AI plans with it
        try { if (window.SSDeck) Object.assign(slideEntry, SSDeck.describe(parsed.objects || [], idx, slides.length)); } catch (e) {}
        if (s.transition) slideEntry.transition = s.transition;
        if (parsed.ssNotes) slideEntry.notes = String(parsed.ssNotes).slice(0, 600);
        try {
          const bi = parsed.backgroundImage;
          const bu = bi && (bi.src || bi.url);
          if (typeof bu === 'string' && /^https?:/i.test(bu)) slideEntry.backgroundImageUrl = bu.slice(0, 160);
        } catch (e) {}
        if (parsed.backgroundGif && (parsed.backgroundGif.src || parsed.backgroundGif.url)) {
          slideEntry.backgroundGif = {
            src: parsed.backgroundGif.src || parsed.backgroundGif.url,
            width: parsed.backgroundGif.width || null,
            height: parsed.backgroundGif.height || null,
          };
        }
        if (parsed.backgroundVideo && parsed.backgroundVideo.url) {
          slideEntry.backgroundVideo = { url: parsed.backgroundVideo.url };
        }
        return slideEntry;
      });
    }
    function findObjectByGlobalId(id) {
      // no id -> nothing (before: the first object WITHOUT an _oid matched undefined === undefined);
      // «12» and 12 are the same id
      if (id == null || id === '') return null;
      for (let i = 0; i < slides.length; i++) {
        let parsed = {};
        try { parsed = JSON.parse(slides[i].json || '{}'); } catch (e) {}
        const obj = (parsed.objects || []).find((o) => o._oid != null && String(o._oid) === String(id));
        if (obj) return { slideIndex: i, obj };
      }
      return null;
    }
    function assignNextImageNumber() {
      let maxNum = globalImageCounter || 0;
      slides.forEach((s) => {
        try {
          const parsed = JSON.parse(s.json || '{}');
          (parsed.objects || []).forEach((o) => {
            if (isImageLike(o) && typeof o.imageNumber === 'number' && o.imageNumber > maxNum) {
              maxNum = o.imageNumber;
            }
          });
        } catch (e) {}
      });
      (uploadedImagesStore || []).forEach((i) => {
        const n = i.globalNum ?? i.number;
        if (typeof n === 'number' && n > maxNum) maxNum = n;
      });
      (bottomAiImages || []).forEach((i) => {
        const n = i.globalNum ?? i.number;
        if (typeof n === 'number' && n > maxNum) maxNum = n;
      });
      globalImageCounter = maxNum + 1;
      return globalImageCounter;
    }
    function recalculateGlobalImageCounter() {
      let maxNum = 0;
      (slides || []).forEach((s) => {
        try {
          const parsed = JSON.parse(s.json || '{}');
          (parsed.objects || []).forEach((o) => {
            if (isImageLike(o) && typeof o.imageNumber === 'number' && o.imageNumber > maxNum) {
              maxNum = o.imageNumber;
            }
          });
        } catch (e) {  }
      });
      (uploadedImagesStore || []).forEach((img) => {
        const num = img.globalNum ?? img.number;
        if (typeof num === 'number' && num > maxNum) maxNum = num;
      });
      (bottomAiImages || []).forEach((img) => {
        const num = img.globalNum ?? img.number;
        if (typeof num === 'number' && num > maxNum) maxNum = num;
      });
      globalImageCounter = maxNum;
      return globalImageCounter;
    }
    window.recalculateGlobalImageCounter = recalculateGlobalImageCounter;
    function isImageLike(o) {
      if (!o) return false;
      return o.type === 'image' || o.type === 'gifImage' || o.type === 'videoImage' || o.type === 'embedVideo' || o.type === 'video' || o.isGif === true || o.isVideo === true || o.isEmbed === true;
    }
    window.isImageLike = isImageLike;
    // «the same object» as one found by findObjectByImageNumber. By _oid only when it has one: an object without
    // _oid matched the FIRST object without _oid (undefined === undefined) — «resize / move picture #7» then
    // resized and moved the big background card, and the whole slide looked squeezed into a corner
    function ssSameObj(o, ref) {
      if (!o || !ref) return false;
      if (ref._oid != null) return o._oid === ref._oid;
      return isImageLike(o) && ref.imageNumber != null && String(o.imageNumber) === String(ref.imageNumber);
    }
    window.ssSameObj = ssSameObj;
    function findObjectByImageNumber(num, preferSlideIndex) {
      if (num == null || num === '') return null;
      const target = String(num);
      const order = [];
      const push = (i) => {
        if (typeof i === 'number' && i >= 0 && i < slides.length && !order.includes(i)) order.push(i);
      };
      if (typeof preferSlideIndex === 'number') push(preferSlideIndex);
      push(activeIndex);
      for (let i = 0; i < slides.length; i++) push(i);
      for (const i of order) {
        let parsed = {};
        try { parsed = JSON.parse(slides[i].json || '{}'); } catch (e) { continue; }
        const obj = (parsed.objects || []).find(
          (o) => isImageLike(o) && String(o.imageNumber) === target
        );
        if (obj) return { slideIndex: i, obj };
      }
      return null;
    }
    const FALLBACK_THUMB_SVG = 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="288" height="162">' +
      '<rect width="100%" height="100%" fill="#f1f5f9"/>' +
      '<text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" ' +
      'fill="#94a3b8" font-size="14" font-family="Arial">Preview N/A</text></svg>'
    );
    function safeToDataURL(canvasObj, opts) {
      if (!canvasObj) return '';
      try {
        return canvasObj.toDataURL(opts || { format: 'png', multiplier: 0.3 });
      } catch (e) {
        console.warn("Canvas export xatoligi (CORS/tainted canvas bo'lishi mumkin):", e);
        return FALLBACK_THUMB_SVG;
      }
    }
    function withTimeout(promise, ms, fallback) {
      if (ms === 0) return Promise.resolve(promise).catch(() => fallback);   // 0 = no time limit (wait until it arrives)
      return new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          console.warn(`Rasm yuklash ${ms}ms ichida tugamadi (CORS/bloklangan bo'lishi mumkin) — o'tkazib yuborildi.`);
          resolve(fallback);
        }, ms);
        Promise.resolve(promise).then((val) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }).catch(() => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        });
      });
    }
    const _proxyCache = new Map();
    const _proxyFail = new Map(); // v24: xato URLlar 5 daqiqa qayta so'ralmaydi
    // lazy media retries a picture that failed (proxy busy / timeout): the 5-minute «do not ask again» mark is removed first
    window.ssForgetProxyFail = function (u) { try { _proxyFail.delete(sanitizeImageUrl(u)); _proxyFail.delete(String(u || '')); } catch (e) {} };
    function sanitizeImageUrl(url) {
      if (!url || typeof url !== 'string') return url;
      let u = url.trim();
      const md = u.match(/^\[[^\]]*\]\(\s*([^)\s]+)\s*\)$/);
      if (md) u = md[1].trim();
      if (!/^(data:|https?:\/\/)/i.test(u)) {
        const m = u.match(/https?:\/\/[^\s"'\)\]]+/i);
        if (m) u = m[0];
      }
      u = u.replace(/[),.;]+$/, '');
      return u;
    }
    window.sanitizeImageUrl = sanitizeImageUrl;
    // Speed: the stream preloader and the slide ask for the same image at nearly the same time — share one request
    const _proxyInflight = new Map();
    function resolveRemoteToDataUrl(url) {
      const key = String(url || '');
      if (_proxyInflight.has(key)) return _proxyInflight.get(key);
      const p = _resolveRemoteToDataUrlOnce(url);
      _proxyInflight.set(key, p);
      const clear = function () { _proxyInflight.delete(key); };
      p.then(clear, clear);
      return p;
    }
    async function _resolveRemoteToDataUrlOnce(url) {
      url = sanitizeImageUrl(url);
      if (!url || typeof url !== 'string') return url;
      if (url.startsWith('data:')) return url;
      if (url.startsWith('/api/proxy-image')) return url;
      if (!/^https?:\/\//i.test(url)) return url;
      if (_proxyCache.has(url)) return _proxyCache.get(url);
      if (_proxyFail.has(url) && Date.now() - _proxyFail.get(url) < 300000) return url;
      try {
        const res = await fetch('/api/proxy-image?url=' + encodeURIComponent(url));
        if (!res.ok) throw new Error('proxy HTTP ' + res.status);
        const data = await res.json();
        if (data && data.error) throw new Error('proxy: ' + data.error);
        if (data && data.data_url) {
          _proxyCache.set(url, data.data_url);
          return data.data_url;
        }
      } catch (e) {
        console.warn("Proxy orqali rasm olinmadi:", e);
        // v36: proksi (masalan 429) o'tmasa — brauzer o'zi to'g'ridan-to'g'ri oladi
        try {
          const dres = await fetch(url, { mode: 'cors' });
          if (dres && dres.ok) {
            const blob = await dres.blob();
            const du = await new Promise((res, rej) => { const rd = new FileReader(); rd.onload = () => res(rd.result); rd.onerror = rej; rd.readAsDataURL(blob); });
            if (typeof du === 'string' && du.startsWith('data:image/')) { _proxyCache.set(url, du); return du; }
          }
        } catch (e2) {}
        _proxyFail.set(url, Date.now());
      }
      return url;
    }
    async function resolveGifToDataUrl(url) {
      url = sanitizeImageUrl(url);
      if (!url) return null;
      if (url.startsWith('data:image/gif')) return url;
      if (url.startsWith('/api/proxy-image') && url.includes('raw=1')) {
        return url;
      }
      if (/^https?:\/\//i.test(url)) {
        return '/api/proxy-image?raw=1&url=' + encodeURIComponent(url);
      }
      return url;
    }
    window.resolveGifToDataUrl = resolveGifToDataUrl;
    async function resolveGifDirectUrl(rawUrl) {
      let url = sanitizeImageUrl(rawUrl);
      if (!url || typeof url !== 'string') return null;
      if (/^data:image\/gif/i.test(url)) return url;
      if (/\.gif(\?|#|$)/i.test(url)) return url;
      if (/media\.tenor\.com|c\.tenor\.com|media\.giphy\.com|i\.giphy\.com|[\w.-]*klipy\.com/i.test(url) && /\.gif/i.test(url)) return url;
      const isTenorPage = /tenor\.com\/view\//i.test(url);
      const isGiphyPage = /giphy\.com\/gifs\//i.test(url) || /gph\.is\//i.test(url);

      let q = '';
      try {
        if (isTenorPage) {
          const m = url.match(/tenor\.com\/view\/([^/?#]+)/i);
          if (m) q = decodeURIComponent(m[1]).replace(/-gif-\d+$/i, '').replace(/-/g, ' ').trim();
        } else if (isGiphyPage) {
          const m = url.match(/giphy\.com\/gifs\/([^/?#]+)/i) || url.match(/gph\.is\/([^/?#]+)/i);
          if (m) q = decodeURIComponent(m[1]).replace(/-/g, ' ').trim();
        } else {

          const m = url.match(/\/([^/?#]+)(?:\?|#|$)/);
          if (m) q = decodeURIComponent(m[1]).replace(/[-_]+/g, ' ').replace(/\.\w+$/, '').trim();
        }
      } catch (e) { q = ''; }
      if (!q || q.length < 2) q = 'funny animation';

      for (const provider of ['tenor', 'giphy']) {
        try {
          const res = await fetch('/api/media-search?provider=' + provider + '&q=' + encodeURIComponent(q) + '&limit=8');
          if (res.ok) {
            const data = await res.json();
            const results = (data && data.results) || [];
            const gifResults = results.filter(r => r && r.url && /\.gif(\?|#|$)/i.test(r.url));
            if (gifResults.length > 0) return gifResults[0].url;
          }
        } catch (e) { console.warn('resolveGifDirectUrl ' + provider + ' xatosi:', e); }
      }
      return null;
    }
