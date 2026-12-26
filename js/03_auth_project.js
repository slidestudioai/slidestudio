    // Faqat HAQIQIY popup oynani aniqlaydi. To'liq sahifa redirect (?code=) popup EMAS —
    // aks holda appInit erta return qilib UI yangilanmasdi va draft tiklanmasdi.
    window.ssIsOauthPopup = function () {
      if (window.__ssIsPopupWindow) return true;
      return false;
    };
    // v73: each start-up step has a time limit. Before, one hanging request (Supabase session, /api/config/* while the
    // free Render server was waking up) kept the editor EMPTY — no slide list, no AI panel — until a manual reload.
    function ssWithin(p, ms, label) {
      var done = false;
      return Promise.race([
        Promise.resolve(p).then(function (v) { done = true; return v; }),
        new Promise(function (r) { setTimeout(function () { if (!done) console.warn('[init] ' + label + ': ' + ms + ' ms — davom etamiz'); r('__timeout__'); }, ms); })
      ]);
    }
    async function appInit() {
      globalImageCounter = 0;
      uploadedImagesStore = [];
      bottomAiImages = [];
      var _authP = null;
      try { _authP = initSupabaseAuth(); window.__ssAuthInitP = _authP; } catch (e) { console.error("initSupabaseAuth:", e); }
      var _authLate = false;
      try { _authLate = (await ssWithin(_authP, 8000, 'auth')) === '__timeout__'; } catch (e) { console.error("initSupabaseAuth:", e); }
      if (window.ssIsOauthPopup()) return;   // v36: popup — faqat sessiyani almashtirish
      try { if (typeof WebSocket !== 'undefined') initWebSocket(); } catch (e) { console.error("initWebSocket:", e); }
      try { await ssWithin(fetchAvailableModels(), 5000, 'models'); } catch (e) { console.error("fetchAvailableModels:", e); }
      try { await ssWithin(initProjectFromUrl(), 8000, 'project'); } catch (e) { console.error("initProjectFromUrl:", e); }
      if (_authLate && _authP) {
        // the session arrived late: the account's own saved deck is loaded then — only if nothing was done meanwhile
        Promise.resolve(_authP).then(async function () {
          try { updateAuthUI(); } catch (e) {}
          try {
            if (window.ssIsPristineDeck && window.ssIsPristineDeck()) {
              await initProjectFromUrl();
              try { renderSidebar(); } catch (e) {}
            }
          } catch (e) { console.warn('[init] late auth', e); }
        }).catch(function () {});
      }

      hideLoading();
      if (slides.length === 0) {
        initDefaultProject();
      }
      if (window.innerWidth <= 768) {
        toggleRibbonToolbar(false);
      }
      initAISidebarDefault();
      setupEventListeners();
      fitCanvasToScreen();

      setTimeout(fitCanvasToScreen, 50);
      setTimeout(fitCanvasToScreen, 200);
      setTimeout(fitCanvasToScreen, 500);
      setTimeout(fitCanvasToScreen, 1000);
      setupAttachButtons();
      createHoverTooltip();
      initColorPalette();
      setupScrollEvents();
      setupChatStorageSync();
      restoreChatHistoryFromLocal();
      try { restoreInterruptedMessages(); } catch (e) { console.warn('restoreInterruptedMessages:', e); }
      setupToolbarSelectionSync();
      let _wasDesktop = window.innerWidth > 768;
      const handleViewportResize = () => {
        clearTimeout(window._resizeTimer);
        window._resizeTimer = setTimeout(() => {
          fitCanvasToScreen();
          const isDesktop = window.innerWidth > 768;
          if (isDesktop !== _wasDesktop) {
            _wasDesktop = isDesktop;
            const ai = document.getElementById('aiSidebar');
            ai.classList.toggle('open', isDesktop);
            if (!isDesktop) ai.classList.remove('keyboard-open');
          }
        }, 80);
      };
      window.addEventListener('resize', handleViewportResize);
      window.addEventListener('orientationchange', () => {
        scheduleFitCanvas();
      });
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', () => {
          clearTimeout(window._vvResizeTimer);
          window._vvResizeTimer = scheduleFitCanvas();
        });
      }
      updateAllImageBadges();
      renderWorkspacePreviews();
      renderChatPreviews();
      renderBottomAiPreviews();
      renderPendingImages();
      updateImageModeBadges();

      setInterval(async () => {
        if (supabaseClient && supabaseToken !== "dev-token") {
          await refreshSupabaseToken();
        }
      }, 50 * 60 * 1000);
    }

    function ensureSettingsDropdown() {
      if (document.getElementById('settingsDropdown')) return;
      const dd = document.createElement('div');
      dd.id = 'settingsDropdown';
      dd.className = 'settings-dropdown';
      document.body.appendChild(dd);
    }
    function refreshSettingsDropdown() {
      ensureSettingsDropdown();
      const dd = document.getElementById('settingsDropdown');
      if (!dd) return;
      const logged = isUserLoggedIn();
      dd.innerHTML = '';
      if (logged) {
        const em = document.createElement('div');
        em.className = 'sd-email';
        em.textContent = currentUserEmail || '';
        dd.appendChild(em);
      }
      const item = document.createElement('div');
      item.className = 'sd-item';
      if (logged) {
        item.innerHTML = '<span class="material-symbols-outlined" style="font-size:18px;color:#ef4444;">logout</span> Chiqish';
        item.onclick = () => { dd.classList.remove('open'); handleLogout(); };
      } else {
        item.innerHTML = '<span class="material-symbols-outlined" style="font-size:18px;color:#0b57d0;">login</span> Google bilan kirish';
        item.onclick = () => { dd.classList.remove('open'); handleGoogleLogin(); };
      }
      dd.appendChild(item);
    }
    window.refreshSettingsDropdown = refreshSettingsDropdown;
    window.ensureSettingsDropdown = ensureSettingsDropdown;
    async function bootApp() {
      const safety = setTimeout(() => {
        console.warn("Safety timeout: loading overlay majburiy yopildi.");
        hideLoading();
      }, 25000);   // v92: was 3 s — the page showed a half-loaded editor (no slides yet) while the deck was still loading
      try {
        if (document.fonts && document.fonts.ready) {
          try { await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1200))]); } catch (e) {}
        }
        await appInit();
      } catch (err) {
        console.error("Initsializatsiyada halokatli xatolik:", err);
        try { showToast("Yuklashda xatolik yuz berdi, lekin interfeys ochildi.", 'error'); } catch (e) {}
        try { if (!slides || slides.length === 0) initDefaultProject(); } catch (e) {}
        try { setupEventListeners(); fitCanvasToScreen(); } catch (e) {}
      } finally {
        clearTimeout(safety);
        hideLoading();
        try { updateAuthUI(); } catch (e) {}
        try {
          setTimeout(fitCanvasToScreen, 80);
          setTimeout(fitCanvasToScreen, 300);
          setTimeout(fitCanvasToScreen, 700);
        } catch (e) {}
        scheduleCrispRerender();
      }
    }
    function makeCanvasTextCrisp() {
      try {
        if (!canvas) return;
        canvas.getObjects().forEach(o => {
          if (o.type && String(o.type).includes('text')) {
            o.set({ dirty: true, objectCaching: false });
          }
        });
        canvas.requestRenderAll();
      } catch (e) {  }
    }
    window.makeCanvasTextCrisp = makeCanvasTextCrisp;
    let _crispScheduled = false;
    function scheduleCrispRerender() {
      if (_crispScheduled) return;
      _crispScheduled = true;
      const run = () => { makeCanvasTextCrisp(); };
      run();
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => { run(); setTimeout(run, 60); }).catch(() => {});
      }
      if (document.fonts && document.fonts.addEventListener) {
        try {
          document.fonts.addEventListener('loadingdone', () => { run(); setTimeout(run, 60); });
        } catch (e) {  }
      }
      [120, 400, 900, 1600].forEach(ms => setTimeout(run, ms));
    }
    window.scheduleCrispRerender = scheduleCrispRerender;
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', bootApp);
    } else {
      setTimeout(bootApp, 0);
    }
    window.addEventListener('load', () => { hideLoading(); });
    // The first open after the free server slept: /api/config/public can fail or be slow. Before, one failed request
    // meant NO login client until a page reload, and an early click on «Google bilan kirish» did nothing.
    async function ssFetchPublicConfig() {
      const waits = [0, 1000, 2500, 5000];
      for (let i = 0; i < waits.length; i++) {
        if (waits[i]) await new Promise(function (r) { setTimeout(r, waits[i]); });
        try {
          const res = await fetch('/api/config/public', { cache: 'no-store' });
          if (res.ok) return await res.json();
        } catch (e) { console.warn('[auth] config:', e); }
      }
      return null;
    }
    let _ssAuthInflight = null;
    function initSupabaseAuth() {                 // one start at a time (the login button may ask again while it runs)
      if (!_ssAuthInflight) _ssAuthInflight = ssInitSupabaseAuthOnce().finally(function () { _ssAuthInflight = null; });
      return _ssAuthInflight;
    }
    async function ssInitSupabaseAuthOnce() {
      if (supabaseClient) return;
      try {
        const cfg = await ssFetchPublicConfig();
        if (!cfg || supabaseClient) return;
        if (cfg.supabase_url && cfg.supabase_publishable_key) {
          // v39: faqat AUTH sessiyasi (token) alohida kalit 'ss-auth-v39' ostida localStorage'da saqlanadi — sahifa yangilanganda akkaunt chiqib ketmaydi. Slayd/media hamon faqat RAM'da.
          const _ssHash = ssParseOauthHash();
          if (_ssHash && _ssHash.tokens) {
            // Google popup oynasi bo'lsa — tokenlarni asosiy oynaga uzatib, o'zini yopadi
            const handed = await ssHandOffToOpener(_ssHash.tokens);
            if (handed) {
              window.__ssIsPopupWindow = true;
              try { window.close(); } catch (e) {}
              return;
            }
          }
          supabaseClient = supabase.createClient(cfg.supabase_url, cfg.supabase_publishable_key, {
            auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'implicit', storageKey: 'ss-auth-v39', storage: (window.__ssAuthStorage || undefined) }
          });
          if (_ssHash) {
            if (_ssHash.error) showToast("Google login rad etildi: " + _ssHash.error, 'error');
            else if (_ssHash.tokens) {
              try {
                const r = await supabaseClient.auth.setSession(_ssHash.tokens);
                if (r && r.error) showToast("Sessiyani tiklashda xatolik: " + r.error.message, 'error');
                else showToast("✅ Google orqali kirdingiz: " + ((r.data && r.data.session && r.data.session.user && r.data.session.user.email) || ''));
              } catch (ex) { console.warn('setSession:', ex); }
            }
          }
          // To'liq sahifa qaytishi: sessiyani UI ga qo'llash
          const { data: { session } } = await supabaseClient.auth.getSession();
          if (session) {
            supabaseToken = session.access_token;
            currentUserEmail = session.user?.email || "";
            window._ssAuthUid = session.user?.id || "";
            const btnText = document.getElementById('loginBtnText');
            if (btnText) btnText.innerText = currentUserEmail ? currentUserEmail.split('@')[0] : "Chiqish";
            const loginBtn = document.getElementById('googleLoginBtn');
            if (loginBtn) loginBtn.classList.add('logged-in');
            const tokenBar = document.getElementById('tokenStatusBar');
            if (tokenBar) tokenBar.style.display = 'flex';
            try { await loadUserStats(); } catch (e) {}
            try { refreshUserProfileSection(); } catch (e) {}
            try { if (typeof updateAuthUI === 'function') updateAuthUI(); } catch (e) {}
          }

          // v101: opened from Telegram with «?login=google» (Google refuses sign-in inside Telegram): start it here
          try {
            const _u = new URL(window.location.href);
            if (_u.searchParams.get('login') === 'google') {
              _u.searchParams.delete('login');
              history.replaceState(null, '', _u.pathname + (_u.search || '') + _u.hash);
              if (!session) setTimeout(function () { try { handleGoogleLogin(); } catch (e) {} }, 300);
            }
          } catch (e) {}
          supabaseClient.auth.onAuthStateChange((_event, _session) => {
            const prevEmail = (currentUserEmail || "").toLowerCase();
            const nextEmail = (_session && _session.user && _session.user.email)
              ? String(_session.user.email).toLowerCase()
              : "";
            const prevUid = window._ssAuthUid || "";
            const nextUid = (_session && _session.user && _session.user.id)
              ? String(_session.user.id)
              : "";

            if (_session) {
              supabaseToken = _session.access_token;
              currentUserEmail = _session.user?.email || "";
              window._ssAuthUid = nextUid;
            } else if (_event === "SIGNED_OUT" && !window.__ssUserLogout) {
              // v39: tiklashga urinib ko'riladi — shu vaqtgacha UI "kirgan" holatida qoladi
            } else {
              supabaseToken = "dev-token";
              currentUserEmail = "";
              window._ssAuthUid = "";
            }

            const guestToUser = (!prevEmail && _session && (_event === "SIGNED_IN" || _event === "USER_UPDATED"));
            // v36: mehmon → foydalanuvchi holatida sahifa QAYTA YUKLANMAYDI (slaydlar yo'qolmasin); faqat boshqa akkauntga o'tish / chiqishda.
            // v39: foydalanuvchi o'zi "Chiqish" bosmagan bo'lsa, tasodifiy SIGNED_OUT (tarmoq/token xatosi) akkauntdan chiqarmaydi va sahifani qayta yuklamaydi
            const _spuriousOut = !_session && _event === "SIGNED_OUT" && !window.__ssUserLogout;
            if (_spuriousOut) {
              try { if (typeof window.ssRecoverSession === 'function') window.ssRecoverSession(prevEmail); } catch (e) {}
              return;
            }
            const userSwitched =
              (prevUid && nextUid && prevUid !== nextUid) ||
              (prevEmail && nextEmail && prevEmail !== nextEmail) ||
              (prevEmail && !_session);
            if (guestToUser) {
              setTimeout(function () {
                try { ssApplyLoginInPlace(); } catch (e) {}
                try {
                  const btnText = document.getElementById('loginBtnText');
                  if (btnText && currentUserEmail) btnText.innerText = currentUserEmail.split('@')[0];
                  const loginBtn = document.getElementById('googleLoginBtn');
                  if (loginBtn) loginBtn.classList.add('logged-in');
                  const tokenBar = document.getElementById('tokenStatusBar');
                  if (tokenBar) tokenBar.style.display = 'flex';
                  refreshUserProfileSection();
                } catch (e2) {}
              }, 0);
            }

            if (userSwitched && !window.__ssUserLogout && _event !== "TOKEN_REFRESHED" && _event !== "INITIAL_SESSION") {
              ssStopAiForAuth();          // v124: the old account's AI answer must not go on in the new account
              // v118: the Telegram Mini App moved to the right account at start (an old session of the other account
              // was in its storage) and nothing was made / opened yet: the page is NOT reloaded — before, the Mini
              // App opened and then loaded a second time. A reload stays when slides of the old account are on screen.
              try {
                const _tgApp = !!(window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData);
                const _clean = !!(window.ssIsPristineDeck && window.ssIsPristineDeck()) && !window.__ssDraftRestored;
                if (_tgApp && _clean) {
                  window._ssLoginAppliedUid = null;
                  setTimeout(function () { try { ssApplyLoginInPlace(); } catch (e) {} }, 0);
                  return;
                }
              } catch (e) {}
              try {
                window.__ssAcctSwitch = true;    // v79: qayta yuklanguncha avto-saqlash yo'q (A slaydlari B ga yozilmasin)

                if (!window._ssAuthReloadScheduled) {
                  window._ssAuthReloadScheduled = true;
                  setTimeout(function () { location.reload(); }, 80);
                }
                return;
              } catch (e) {}
            }
            refreshUserProfileSection();
            try {
              if (typeof loadUserStats === "function" && _session) loadUserStats();
            } catch (e) {}
          });
          refreshUserProfileSection();
        }
      } catch (err) {
        console.warn("Supabase auth init xatolik:", err);
      }
    }
    // v36: mehmon → foydalanuvchi: sahifa qayta yuklanmaydi, faqat kerakli joylar (tugma, balans, profil) yangilanadi
    async function ssApplyLoginInPlace(silentIfNone) {
      if (!supabaseClient) return;
      let session = null;
      try { const r = await supabaseClient.auth.getSession(); session = r && r.data ? r.data.session : null; } catch (e) {}
      if (!session) { return; }
      const uid = session.user && session.user.id ? String(session.user.id) : '';
      if (window._ssLoginAppliedUid === uid && isUserLoggedIn()) return;
      window._ssLoginAppliedUid = uid;
      window._ssAuthUid = uid;
      supabaseToken = session.access_token;
      currentUserEmail = (session.user && session.user.email) || '';
      const btnText = document.getElementById('loginBtnText');
      if (btnText) btnText.innerText = currentUserEmail ? currentUserEmail.split('@')[0] : "Chiqish";
      const loginBtn = document.getElementById('googleLoginBtn');
      if (loginBtn) loginBtn.classList.add('logged-in');
      const tokenBar = document.getElementById('tokenStatusBar');
      if (tokenBar) tokenBar.style.display = 'flex';
      try { await loadUserStats(); } catch (e) {}
      try { refreshUserProfileSection(); } catch (e) {}
      try { if (window.Monitoring && Monitoring.renderUI) Monitoring.renderUI(); } catch (e) {}
      try { if (typeof updateAuthUI === 'function') updateAuthUI(); } catch (e) {}
      // (the Telegram Mini App signs in with Telegram, not Google — and needs no toast at all)
      if (!(window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData)) showToast("✅ Google orqali kirdingiz: " + currentUserEmail);
      try { window.dispatchEvent(new CustomEvent('ss-logged-in')); } catch (e) {}
    }
    window.ssApplyLoginInPlace = ssApplyLoginInPlace;
    // ---- v38: Google kirish (popup) — tokenlar asosiy oynaga BroadcastChannel orqali (xotirasiz) uzatiladi ----
    function ssParseOauthHash() {
      try {
        const h = (window.location.hash || '').replace(/^#/, '');
        const q = new URLSearchParams(window.location.search);
        if (!h && !q.get('error')) return null;
        const hp = new URLSearchParams(h);
        const out = {};
        const err = hp.get('error_description') || hp.get('error') || q.get('error_description') || q.get('error');
        if (err) out.error = err;
        if (hp.get('access_token') && hp.get('refresh_token')) out.tokens = { access_token: hp.get('access_token'), refresh_token: hp.get('refresh_token') };
        if (!out.error && !out.tokens) return null;
        window.history.replaceState({}, '', window.location.pathname + (window.location.search && !q.get('error') ? window.location.search : ''));
        return out;
      } catch (e) { return null; }
    }
    function ssHandOffToOpener(tokens) {
      return new Promise(function (resolve) {
        let bc = null;
        try { bc = new BroadcastChannel('ss_auth'); } catch (e) { resolve(false); return; }
        const t = setTimeout(function () { try { bc.close(); } catch (e) {} resolve(false); }, 900);
        bc.onmessage = function (ev) {
          if (ev.data && ev.data.type === 'ss-oauth-ack') { clearTimeout(t); try { bc.close(); } catch (e) {} resolve(true); }
        };
        bc.postMessage({ type: 'ss-oauth-tokens', access_token: tokens.access_token, refresh_token: tokens.refresh_token });
      });
    }
    try {
      const _bc = new BroadcastChannel('ss_auth');
      _bc.onmessage = async function (ev) {
        const d = ev && ev.data;
        if (!d || d.type !== 'ss-oauth-tokens' || !window.__ssLoginPending || !supabaseClient) return;   // faqat o'zimiz boshlagan kirish
        window.__ssLoginPending = false;
        _bc.postMessage({ type: 'ss-oauth-ack' });
        try {
          const r = await supabaseClient.auth.setSession({ access_token: d.access_token, refresh_token: d.refresh_token });
          if (r && r.error) { showToast('Sessiyani tiklashda xatolik: ' + r.error.message, 'error'); return; }
          ssApplyLoginInPlace();
        } catch (e) { console.warn('setSession:', e); }
      };
    } catch (e) {}
    async function refreshSupabaseToken() {
      if (!supabaseClient) return false;
      try {
        const { data: { session }, error } = await supabaseClient.auth.refreshSession();
        if (error || !session) {
          const btnText = document.getElementById('loginBtnText');
          const loginBtn = document.getElementById('googleLoginBtn');
          if (btnText) btnText.innerText = "Kirish";
          if (loginBtn) loginBtn.classList.remove('logged-in');
          supabaseToken = "dev-token";
          currentUserEmail = "";
          refreshUserProfileSection();
          return false;
        }
        supabaseToken = session.access_token;
        currentUserEmail = session.user?.email || currentUserEmail;
        return true;
      } catch (e) { return false; }
    }
    function isUserLoggedIn() {
      return !!(supabaseToken && supabaseToken !== "dev-token" && currentUserEmail);
    }
    function requireLoginToast() {
      const btn = document.getElementById('googleLoginBtn');
      if (btn) {
        btn.style.display = 'flex';
        btn.classList.remove('logged-in');
        try {
          btn.animate(
            [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
            { duration: 400 }
          );
        } catch (e) {  }
      }
      try {
        Swal.fire({
          title: 'Tizimga kiring',
          html: '<div style="font-size:13px;line-height:1.6">AI bilan ishlash uchun bepul akkaunt yarating.<br>Buyruq matni saqlanib qoladi.</div>',
          icon: 'info',
          showCancelButton: true,
          confirmButtonText: '🔐 Google bilan kirish',
          cancelButtonText: 'Keyinroq'
        }).then((r) => { if (r.isConfirmed) handleGoogleLogin(); });
      } catch (e) {
        showToast("AI bilan yozishish uchun avval tizimga kiring!", 'error');
      }
    }
    async function ensureValidToken() {
      if (!isUserLoggedIn()) {
        requireLoginToast();
        return false;
      }
      if (!supabaseClient) return false;
      try {
        let { data: { session } } = await supabaseClient.auth.getSession();
        if (!session && typeof window.ssLateSession === 'function') session = await window.ssLateSession();   // v63: yangi sessiya kelayotgan bo'lishi mumkin
        if (!session) {
          showToast("Sessiya tugadi. Iltimos, qaytadan kiring.", 'error');
          supabaseToken = "dev-token";
          currentUserEmail = "";
          updateAuthUI();
          return false;
        }
        // the stored session can be a few seconds from expiry (a sleeping tab skips the auto refresh): the server
        // would answer «session expired» and the user's message was lost — refresh it first
        if (session.expires_at && session.expires_at * 1000 < Date.now() + 60000) {
          try {
            const r = await supabaseClient.auth.refreshSession();
            if (r && r.data && r.data.session) session = r.data.session;
          } catch (e) { console.warn('[auth] token yangilanmadi', e); }
        }
        supabaseToken = session.access_token;
        currentUserEmail = session.user?.email || currentUserEmail;
        return true;
      } catch (e) { return false; }
    }
    /** v81.3: YANGI kirish tokeni (Supabase access token 1 soat yashaydi). Eskirgan bo'lsa yoki force=true — yangilanadi.
     *  Telegram ulash / oxirgi taqdimot so'rovlari avval xotiradagi ESKI tokenni yuborib, 401 olardi. */
    window.ssFreshToken = async function (force) {
      try {
        if (!supabaseClient) return supabaseToken;
        let s = (await supabaseClient.auth.getSession()).data.session;
        if (force || !s || (s.expires_at && s.expires_at * 1000 < Date.now() + 60000)) {
          const r = await supabaseClient.auth.refreshSession();
          if (r && r.data && r.data.session) s = r.data.session;
        }
        if (s && s.access_token) { supabaseToken = s.access_token; return s.access_token; }
      } catch (e) { console.warn('[auth] token yangilanmadi', e); }
      return supabaseToken;
    };
    async function handleGoogleLogin() {
      // v36.9: eski ishonchli usul — to'liq sahifa redirect (popup sessiya yangilanmasligi muammosini berardi)
      if (window._ssLoginBusy && Date.now() - window._ssLoginBusy < 4000) return;
      window._ssLoginBusy = Date.now();
      try {
        if (!supabaseClient) {
          // the page is still starting (slow first open): wait for the login client instead of doing nothing
          showToast("⏳ Kirish tayyorlanmoqda, bir soniya...");
          try {
            if (window.__ssAuthInitP) await ssWithin(window.__ssAuthInitP, 15000, 'login wait');
            if (!supabaseClient) await ssWithin(initSupabaseAuth(), 15000, 'login retry');
          } catch (e) { console.warn('handleGoogleLogin wait:', e); }
          window._ssLoginBusy = Date.now();
        }
        if (!supabaseClient) {
          showToast("Server hali javob bermayapti. Bir ozdan keyin qayta bosing.", 'error');
          console.warn("handleGoogleLogin: supabaseClient null");
          return;
        }
        let session = null;
        try {
          const res = await supabaseClient.auth.getSession();
          session = res && res.data ? res.data.session : null;
        } catch (e) { console.warn("getSession:", e); }

        if (session) {
          await handleLogout();
          return;
        }

        // v101: Google does not allow sign-in inside Telegram (Mini App or Telegram's own browser: «403
        // disallowed_useragent»), so every «Google bilan kirish» button there failed or hung. Open the site in the
        // phone's real browser instead (Mini App: Telegram.WebApp.openLink does it; in-app browser: ⋮ → Brauzerda ochish).
        try {
          const tgw = window.Telegram && window.Telegram.WebApp;
          const inMini = !!(tgw && tgw.initData);
          const inTgBrowser = !inMini && (typeof window.TelegramWebviewProxy !== 'undefined' || /Telegram/i.test(navigator.userAgent || ''));
          if (inMini || inTgBrowser) {
            const url = window.location.origin + '/?login=google';
            if (inMini && typeof tgw.openLink === 'function') {
              showToast("Google Telegram ichida kirishga ruxsat bermaydi — sayt brauzerda ochilmoqda…");
              tgw.openLink(url, { try_instant_view: false });
            } else {
              try { await navigator.clipboard.writeText(url); } catch (e) {}
              const msg = "Google Telegram ichidagi brauzerda kirishga ruxsat bermaydi. Yuqoridagi ⋮ (yoki ⋯) → «Brauzerda ochish» ni bosing (havola nusxalandi).";
              if (window.Swal && Swal.fire) Swal.fire({ title: 'Brauzerda oching', text: msg, icon: 'info', heightAuto: false });
              else showToast(msg);
            }
            return;
          }
        } catch (e) {}
        const redirectBase = window.location.origin + window.location.pathname;
        const { data, error } = await supabaseClient.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: redirectBase, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } }
        });
        if (error || !data || !data.url) {
          showToast("Google Login xatolik: " + ((error && error.message) || 'URL olinmadi'), 'error');
          return;
        }
        // v63: mehmon slaydlari redirect'dan oldin vaqtincha saqlanadi va qaytgach muharrirga tiklanadi (45_v63_guest_carry.js).
        // Faqat sig'masa (juda katta rasm/video) — avvalgidek ogohlantiramiz.
        try {
          if (window.ssHasWork && window.ssHasWork() && window.ssStashGuestDeck && window.ssStashGuestDeck()) {
            showToast("Slaydlaringiz saqlandi — Google'dan qaytgach shu yerda bo'ladi.");
          } else if (window.ssHasWork && window.ssHasWork()) {
            let ok = true;
            if (window.Swal && Swal.fire) {
              const r = await Swal.fire({ title: 'Google bilan kirasizmi?', text: "Slaydlaringiz juda katta (ko'p rasm/video) — ularni vaqtincha saqlab bo'lmadi, kirganingizda o'chadi. Avval PPTX/PDF qilib yuklab oling.", icon: 'warning', showCancelButton: true, confirmButtonText: 'Baribir kirish', cancelButtonText: 'Bekor qilish', confirmButtonColor: '#d93025', reverseButtons: true });
              ok = !!(r && r.isConfirmed);
            } else ok = window.confirm("Kirganingizda hozirgi barcha varaqlar o'chadi. Davom etasizmi?");
            if (!ok) return;
          }
        } catch (e) {}
        window.name = '';
        window.__ssLeaving = true;                 // v82.3: no «Saytdan chiqasizmi?» on the way to Google
        window.location.href = data.url;
      } catch (e) {
        isSavingOrAuthenticating = false;
        console.error('Google login:', e);
        showToast("Google kirish xatosi: " + (e && e.message || e), 'error');
      } finally {
        setTimeout(function () { window._ssLoginBusy = 0; }, 2000);
      }
    }
    window.handleGoogleLogin = handleGoogleLogin;
    /** «Akkauntdan chiqish» confirmation (own modal: does not depend on the SweetAlert CDN). Resolves true/false. */
    function ssConfirmLogout() {
      return new Promise(function (resolve) {
        const old = document.getElementById('ssConfirm'); if (old) old.remove();
        const ov = document.createElement('div');
        ov.id = 'ssConfirm'; ov.className = 'ss-confirm-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
        ov.innerHTML = '<div class="ss-confirm-card" role="document">' +
          '<div class="ss-confirm-icon"><span class="material-symbols-outlined">logout</span></div>' +
          '<h3 class="ss-confirm-title" id="ssConfirmTitle">Haqiqatan ham akkauntdan chiqmoqchimisiz?</h3>' +
          '<p class="ss-confirm-text">Bu qurilmada saqlangan slaydlaringiz ham o\'chiriladi.</p>' +
          '<div class="ss-confirm-actions">' +
          '<button type="button" class="ss-confirm-cancel" data-ss-cancel>Bekor qilish</button>' +
          '<button type="button" class="ss-confirm-ok" data-ss-ok>Chiqish</button></div></div>';
        ov.setAttribute('aria-labelledby', 'ssConfirmTitle');
        let done = false;
        const finish = function (v) {
          if (done) return; done = true;
          document.removeEventListener('keydown', onKey, true);
          ov.classList.remove('open');
          setTimeout(function () { try { ov.remove(); } catch (e) {} }, 180);
          resolve(v);
        };
        const onKey = function (e) { if (e.key === 'Escape') { e.stopPropagation(); finish(false); } };
        ov.addEventListener('click', function (e) {
          if (e.target === ov || e.target.closest('[data-ss-cancel]')) finish(false);
          else if (e.target.closest('[data-ss-ok]')) finish(true);
        });
        ov.__ssClose = function () { finish(false); };          // phone «Orqaga» (54_back_nav.js)
        document.addEventListener('keydown', onKey, true);
        document.body.appendChild(ov);
        requestAnimationFrame(function () { ov.classList.add('open'); try { ov.querySelector('[data-ss-cancel]').focus(); } catch (e) {} });
      });
    }
    window.ssConfirmLogout = ssConfirmLogout;

    function ssStopAiForAuth() {
      try {
        let busy = false;
        try { busy = !!isAiStreaming || !!window._ssAiReq; } catch (e) { busy = !!window._ssAiReq; }
        if (busy && typeof window.stopAiStream === 'function') window.stopAiStream();
      } catch (e) {}
    }
    window.ssStopAiForAuth = ssStopAiForAuth;
    async function handleLogout(opts) {
      // every «Chiqish» button asks first; {confirmed: true} = already confirmed (tests / internal)
      if (!(opts && opts.confirmed)) {
        const ok = await ssConfirmLogout();
        if (!ok) return false;
      }
      // v124: an AI answer that is still building slides is stopped first (before, it went on after the logout)
      ssStopAiForAuth();
      // v84: the latest edits go to the account's cloud copy FIRST (it is opened again after the next sign-in);
      // only then this device's copy is deleted — before, the edits of the last 10 s were lost
      try { if (window.ssFlushCloud) await window.ssFlushCloud(5000); } catch (e) {}
      // the draft of THIS account is deleted only here (confirmed logout) — before the user id is forgotten
      try { if (window.ssClearSavedProject) await window.ssClearSavedProject(window._ssAuthUid || ''); } catch (e) {}
      window.__ssUserLogout = true;
      // v63: chiqishda hech narsa qolmasin — vaqtincha mehmon nusxasi, kanvas va slaydlar tozalanadi (keyin sahifa qayta yuklanadi)
      try { if (window.ssDropGuestDeck) window.ssDropGuestDeck(); } catch (e) {}
      try { if (typeof canvas !== 'undefined' && canvas) { canvas.discardActiveObject(); canvas.clear(); } } catch (e) {}
      try { slides = [{ json: JSON.stringify({ objects: [], background: '#ffffff' }), thumb: '', imageNumbers: [] }]; activeIndex = 0; } catch (e) {}
      try { if (typeof _clipboardStack !== 'undefined') _clipboardStack = null; } catch (e) {}
      try { if (window.__ssAuthStorage) { window.__ssAuthStorage.removeItem('ss-auth-v39'); window.__ssAuthStorage.removeItem('ss-auth-v39-backup'); } } catch (e) {}
      try {
        if (typeof localStorage !== 'undefined') {
          Object.keys(localStorage).forEach(function(k) {
            // v69: the site language and small UI preferences stay after logout (they are not personal);
            // the session, the typed draft and pending tokens are removed
            var keep = k === 'ss-auth-v39-lang' || (k.startsWith('ss-auth-v39-p-') && k !== 'ss-auth-v39-p-draft');
            // (plain localStorage.removeItem is a no-op after the storage lock in index.html — the allowed adapter is used)
            if ((k.startsWith('sb-') || k.startsWith('ss-auth')) && !keep) {
              try { if (window.__ssAuthStorage) window.__ssAuthStorage.removeItem(k); } catch (_) {}
            }
          });
        }
      } catch (e) {}
      try {
        if (supabaseClient) await supabaseClient.auth.signOut();
      } catch (e) { console.warn("Logout xatolik:", e); }
      supabaseToken = "dev-token";
      currentUserEmail = "";

      const btnText = document.getElementById('loginBtnText');
      if (btnText) btnText.innerText = "Kirish";
      const loginBtn = document.getElementById('googleLoginBtn');
      if (loginBtn) loginBtn.classList.remove('logged-in');
      const tokenBar = document.getElementById('tokenStatusBar');
      if (tokenBar) tokenBar.style.display = 'none';
      refreshUserProfileSection();
      showToast("Tizimdan chiqdingiz");
      return true;
    }
    window.handleLogout = handleLogout;
    // Audit H4: the server caches the balance for ~15 s. fresh=true (payment / referral watchers) asks for a new value.
    async function loadUserStats(fresh) {
      if (!supabaseToken || supabaseToken === "dev-token") return;
      try {
        const res = await fetch('/api/user/usage' + (fresh === true ? '?fresh=1' : ''), { headers: { Authorization: 'Bearer ' + supabaseToken } });
        if (!res.ok) return;                 // v130: a restarting server answers 503 / 429 with an HTML page
        const data = await res.json();
        if (data.error) return;
        try {
          if (typeof applyServerUsage === 'function') applyServerUsage(data);
          else if (window.Monitoring) window.Monitoring.applyServerUsage(data);
        } catch (_) {}
        if (data.total_tokens !== undefined) {
          userStats.total_tokens = data.total_tokens;
          const st = document.getElementById('statTokens');
          if (st) st.innerText = (data.total_tokens || 0).toLocaleString();
        }
      } catch (e) { console.warn("loadUserStats:", e); }
    }
    async function initProjectFromUrl() {
      // Google'dan qaytgach: kirishdan oldingi slaydlarni tiklash (window.name darhol tozalanadi)
      try {
        window.name = '';
        if (false) {
          const d = JSON.parse(window.name.slice(8)); window.name = '';
          if (d && Array.isArray(d.slides) && d.slides.length) {
            currentProjectId = d.id || generateUUID();
            
            projectTitle = d.title || projectTitle;
            const te = document.getElementById('presentationTitle'); if (te) te.innerText = projectTitle;
            slides = d.slides.map(function (s) { return { json: s.json || '{}', thumb: '', imageNumbers: s.imageNumbers || [], transition: s.transition || '', transDur: s.transDur || 0, transAuto: s.transAuto || 0 }; });
            activeIndex = 0;
            bumpObjectIdCounterFromSlides();
            renderSidebar();
            await loadSlideCanvasAsync(0);
            updateSlideCounterUI();
            setTimeout(function () { try { slides.forEach(function (_, i) { refreshSlideThumb(i); }); } catch (e) {} hasUnsavedChanges = true; }, 400);
            return;
          }
        }
      } catch (e) { window.name = ''; console.warn('draft restore:', e); }
      // v40: brauzer yopilib qayta ochilganda oxirgi loyiha IndexedDB'dan tiklanadi
      try {
        const sv = window.ssLoadSavedProject ? await window.ssLoadSavedProject() : null;
        if (await ssOpenSavedDeck(sv)) return;
      } catch (e) { console.warn('saqlangan loyiha:', e); }
      const urlParams = new URLSearchParams(window.location.search);
      // v38: ?id= bo'yicha bulutdan yuklash yo'q — har safar yangi, RAM dagi loyiha
      currentProjectId = generateUUID();
      if (urlParams.get('id')) window.history.replaceState(null, '', window.location.pathname);
      initDefaultProject();
    }
    /** v92: opens a saved deck in the editor (start-up restore, or «Ochish» on the card shown over the new deck). */
    async function ssOpenSavedDeck(sv) {
        if (sv && Array.isArray(sv.slides) && sv.slides.length) {
          currentProjectId = generateUUID();
          projectTitle = sv.title || projectTitle;
          const te2 = document.getElementById('presentationTitle'); if (te2) te2.innerText = projectTitle;
          slides = sv.slides.map(function (s) {
            const o = { json: s.json || '{}', thumb: s.thumb || '', imageNumbers: s.imageNumbers || [], transition: s.transition || '', transDur: s.transDur || 0, transAuto: s.transAuto || 0 };
            if (s.bgType) { o.bgType = s.bgType; o.bgVal = s.bgVal; }
            return o;
          });
          activeIndex = Math.max(0, Math.min(slides.length - 1, sv.activeIndex || 0));
          bumpObjectIdCounterFromSlides();
          renderSidebar();
          await loadSlideCanvasAsync(activeIndex);
          updateSlideCounterUI();
          // every thumbnail is drawn again: a saved one can be stale (e.g. made while the AI was still building the
          // slide — the sidebar showed a grey skeleton for a finished slide)
          setTimeout(function () { try { slides.forEach(function (s, i) { setTimeout(function () { try { refreshSlideThumb(i); } catch (e) {} }, i * 120); }); } catch (e) {} }, 400);
          try { recalculateGlobalImageCounter(); } catch (e) {}
          window.__ssDraftRestored = slides.length;
          if (slides.length > 1 || (sv.slides[0] && String(sv.slides[0].json || '').length > 120)) {
            setTimeout(function () { showToast("Oldingi ishingiz tiklandi ✅"); }, 600);
          }
          return true;
        }
        return false;
    }
    window.ssOpenSavedDeck = ssOpenSavedDeck;
    function generateUUID() {
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        const r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
      });
    }
    function initDefaultProject() {
      slides = [];
      addSlide('title');
    }
    // v38: slaydlar Supabase'da SAQLANMAYDI (faqat akkaunt va balans). Moslik uchun bo'sh funksiyalar.
    async function loadProjectFromSupabase() { return false; }
    async function saveProjectToSupabase() {
      showToast("Taqdimotingiz o‘zi saqlanadi (akkauntda 3 kun). Doimiy nusxa uchun PPTX / PDF qilib yuklab oling.", 'info');
      try { openExportModal(); } catch (e) {}
    }
    window.saveProjectToSupabase = saveProjectToSupabase;
    function onTitleChange() {
      const el = document.getElementById('presentationTitle');
      projectTitle = el.innerText.trim() || (window.ssPh ? ssPh('project', "Yangi Slayd Taqdimoti") : "Yangi Slayd Taqdimoti");
      saveCurrentSlideState();
    }

    // The prompt being typed survives the Google sign-in redirect. v69: sessionStorage is wiped on every load by the
    // storage lock in index.html, so before the typed topic was lost after login. Kept 1 hour, restored once.
    document.addEventListener('input', function(e) {
      var el = e.target;
      if (el && (el.id === 'promptInput' || el.id === 'chatInput' || el.id === 'aiSidebarInput' || (el.classList && el.classList.contains('ai-input')))) {
        try { if (window.ssPref) { if (el.value) ssPref.set('draft', JSON.stringify({ v: String(el.value).slice(0, 4000), at: Date.now() })); else ssPref.del('draft'); } } catch (_) {}
      }
    });
    // v72: the draft is removed when the prompt is really SENT (the send code empties the field without an 'input'
    // event, so before the last sent prompt came back after a reload — even in another account). A prompt that was
    // not sent (e.g. the login redirect) keeps its draft.
    function ssClearSentDraft() {
      try {
        var busy = ['aiSidebarInput', 'bottomAiTextarea', 'promptInput', 'chatInput'].some(function (id) {
          var e = document.getElementById(id); return e && String(e.value || '').trim();
        });
        if (!busy && window.ssPref) ssPref.del('draft');
      } catch (_) {}
    }
    function ssWrapSendForDraft() {
      ['sendSidebarAiPrompt', 'sendBottomAiPrompt'].forEach(function (n) {
        var f = window[n];
        if (typeof f !== 'function' || f.__ssDraftClr) return;
        var w = function () {
          var r = f.apply(this, arguments);
          setTimeout(ssClearSentDraft, 0);
          try { Promise.resolve(r).then(ssClearSentDraft, ssClearSentDraft); } catch (_) {}
          return r;
        };
        Object.keys(f).forEach(function (k) { try { w[k] = f[k]; } catch (_) {} });
        w.__ssDraftClr = true;
        window[n] = w;
      });
    }
    window.ssClearSentDraft = ssClearSentDraft;
    // Restore on load
    document.addEventListener('DOMContentLoaded', function() {
      ssWrapSendForDraft();
      setTimeout(ssWrapSendForDraft, 2000);    // boshqa modullar keyinroq o'rab qo'ysa ham
      var saved = '';
      try { var d = JSON.parse((window.ssPref && ssPref.get('draft')) || 'null'); if (d && d.v && Date.now() - d.at < 3600000) saved = d.v; if (window.ssPref) ssPref.del('draft'); } catch (_) {}
      if (saved) {
        var el = document.getElementById('promptInput') || document.getElementById('chatInput') || document.getElementById('aiSidebarInput');
        if (el && !el.value) el.value = saved;
      }
    });
