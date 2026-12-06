// v83: one deck per account in the cloud (3 days): what is made on one device opens by itself on another
// (site <-> Telegram Mini App), and a draft older than 3 days is not opened again.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

function fakeCloud(page, store) {
  return page.route('**/api/draft/**', async (r) => {
    const op = r.request().url().split('/').pop();
    const auth = r.request().headers()['authorization'] || '';
    if (!/Bearer devtok/.test(auth)) return r.fulfill({ status: 401, json: { error: 'login' } });
    if (op === 'save') {
      const b = JSON.parse(r.request().postData() || '{}');
      store.saves.push(b);
      store.deck = b.deck; store.at = b.saved_at;
      return r.fulfill({ json: { ok: true, saved_at: b.saved_at } });
    }
    if (op === 'load') return r.fulfill({ json: store.deck ? { deck: store.deck, saved_at: store.at, ttl_days: 3 } : { deck: null } });
    if (op === 'delete') { store.deck = null; return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ status: 404, body: '' });
  });
}
const login = (page) => page.evaluate(() => {
  supabaseToken = 'devtok'; currentUserEmail = 'ali@e2e.uz'; window._ssAuthUid = 'u-ali';
  window.ssFreshToken = async () => 'devtok';
});

test('a deck made on one device opens by itself on another device of the same account', async ({ browser }) => {
  const store = { saves: [], deck: null, at: 0 };
  // device 1: the site
  const a = await browser.newPage();
  await fakeCloud(a, store);
  await openEditor(a);
  await login(a);
  await a.evaluate(() => { canvas.add(new fabric.Textbox('Bulutdagi slayd', { left: 100, top: 100, width: 300 })); saveCurrentSlideState(); });
  await a.evaluate(() => window.ssPersistNow());
  await expect.poll(() => store.saves.length, { timeout: 15000 }).toBeGreaterThan(0);
  expect(JSON.stringify(store.deck.slides)).toContain('Bulutdagi slayd');
  await a.close();

  // device 2 (e.g. the Telegram Mini App): empty browser storage, signs in after start-up
  const b = await browser.newPage();
  await fakeCloud(b, store);
  await openEditor(b);
  expect(await b.evaluate(() => window.ssIsPristineDeck())).toBe(true);
  await login(b);
  await b.evaluate(() => window.dispatchEvent(new CustomEvent('ss-logged-in')));
  // v84: a deck from another device opens only after one question
  await b.locator('.ss-restore-ask .ss-ra-open').click({ timeout: 15000 });
  await expect.poll(() => b.evaluate(() => JSON.stringify(slides.map((s) => s.json))), { timeout: 15000 }).toContain('Bulutdagi slayd');
  await b.close();
});

test('«Yangi taqdimot» keeps the empty deck and the cloud deck does not open by itself later', async ({ browser }) => {
  const store = { saves: [], deck: null, at: 0 };
  const a = await browser.newPage();
  await fakeCloud(a, store);
  await openEditor(a);
  await login(a);
  await a.evaluate(() => { canvas.add(new fabric.Textbox('Eski ish', { left: 100, top: 100, width: 300 })); saveCurrentSlideState(); });
  await a.evaluate(() => window.ssPersistNow());
  await expect.poll(() => store.saves.length, { timeout: 15000 }).toBeGreaterThan(0);
  await a.close();
  const b = await browser.newPage();
  await fakeCloud(b, store);
  await openEditor(b);
  await login(b);
  await b.evaluate(() => window.dispatchEvent(new CustomEvent('ss-logged-in')));
  const ask = b.locator('.ss-restore-ask');
  await expect(ask).toContainText(/1 (ta varoq|slide|слайд)/);
  await b.screenshot({ path: 'test-results/v84-restore-ask.png' });
  await ask.locator('.ss-ra-new').click();
  await expect(ask).toHaveCount(0);
  await b.evaluate(() => window.ssCheckCloudDeck && window.ssCheckCloudDeck());   // the minute check
  await b.waitForTimeout(1500);
  expect(await b.evaluate(() => window.ssIsPristineDeck())).toBe(true);
  expect(await b.evaluate(() => JSON.stringify(slides.map((s) => s.json)))).not.toContain('Eski ish');
  await b.close();
});

test('a local draft older than 3 days is not opened again', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => new Promise((res) => {
    const q = indexedDB.open('slide-studio-v40', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('project');
    q.onsuccess = () => {
      const tx = q.result.transaction('project', 'readwrite');
      tx.objectStore('project').put({ v: 2, owner: 'draft:guest', title: 'Eski', activeIndex: 0, savedAt: Date.now() - 4 * 24 * 3600 * 1000,
        slides: [{ json: JSON.stringify({ objects: [{ type: 'textbox', text: 'Juda eski slayd', left: 10, top: 10, width: 200 }], background: '#ffffff' }) }] }, 'draft:guest');
      tx.oncomplete = res;
    };
  }));
  await page.reload();
  await page.waitForFunction(() => typeof canvas !== 'undefined' && canvas && slides.length > 0);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => JSON.stringify(slides.map((s) => s.json)))).not.toContain('Juda eski slayd');
});

test('a fresh local draft (under 3 days) still opens after a reload', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => { canvas.add(new fabric.Textbox('Yangi qoralama', { left: 100, top: 100, width: 300 })); saveCurrentSlideState(); });
  await page.evaluate(() => window.ssPersistNow());
  await page.reload();
  await page.waitForFunction(() => typeof canvas !== 'undefined' && canvas && slides.length > 0);
  await page.locator('.ss-restore-ask .ss-ra-open').click({ timeout: 15000 });   // v93: asked on every open
  await expect.poll(() => page.evaluate(() => JSON.stringify(slides.map((s) => s.json)))).toContain('Yangi qoralama');
});

test('«Hamma varaqni tozalash» right after the page opened: the old deck does not come back after a reload', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => { canvas.add(new fabric.Textbox('Eski taqdimot', { left: 100, top: 100, width: 300 })); saveCurrentSlideState(); });
  await page.evaluate(() => window.ssPersistNow());
  await page.reload();
  await page.waitForFunction(() => typeof canvas !== 'undefined' && canvas && slides.length > 0);
  await page.locator('.ss-restore-ask .ss-ra-open').click({ timeout: 15000 });
  await expect.poll(() => page.evaluate(() => JSON.stringify(slides.map((s) => s.json)))).toContain('Eski taqdimot');
  // clear everything at once, right after the restore (the confirm dialog is answered «yes»)
  await page.evaluate(async () => { window.Swal.fire = async () => ({ isConfirmed: true }); await window.ssResetCanvas(); });
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForFunction(() => typeof canvas !== 'undefined' && canvas && slides.length > 0);
  await page.waitForTimeout(1500);
  await expect(page.locator('.ss-restore-ask')).toHaveCount(0);        // nothing left to offer
  expect(await page.evaluate(() => JSON.stringify(slides.map((s) => s.json)))).not.toContain('Eski taqdimot');
});

test('clearing the deck also removes the cloud copy of the account', async ({ page }) => {
  const store = { saves: [], deck: null, at: 0 };
  await fakeCloud(page, store);
  await openEditor(page);
  await login(page);
  await page.evaluate(() => { canvas.add(new fabric.Textbox('Bulutdagi eski', { left: 100, top: 100, width: 300 })); saveCurrentSlideState(); });
  await page.evaluate(() => window.ssPersistNow());
  await expect.poll(() => store.deck, { timeout: 15000 }).not.toBeNull();
  await page.evaluate(async () => { window.Swal.fire = async () => ({ isConfirmed: true }); await window.ssResetCanvas(); });
  await expect.poll(() => store.deck).toBeNull();
});

test('logout right after an edit: the edit reaches the cloud before this device forgets the deck', async ({ page }) => {
  const store = { saves: [], deck: null, at: 0 };
  await fakeCloud(page, store);
  await openEditor(page);
  await login(page);
  await page.evaluate(() => { canvas.add(new fabric.Textbox('Oxirgi tahrir', { left: 100, top: 100, width: 300 })); saveCurrentSlideState(); });
  // no wait for the 10 s cloud timer: log out at once
  await page.evaluate(() => { window.location.reload = () => {}; return handleLogout({ confirmed: true }); });
  expect(JSON.stringify(store.deck && store.deck.slides)).toContain('Oxirgi tahrir');
});

test('the cloud copy goes without slide thumbnails (smaller), and they come back when it is opened', async ({ page }) => {
  const store = { saves: [], deck: null, at: 0 };
  await fakeCloud(page, store);
  await openEditor(page);
  await login(page);
  await page.evaluate(() => { canvas.add(new fabric.Textbox('Rasmchasiz', { left: 100, top: 100, width: 300 })); saveCurrentSlideState(); slides[0].thumb = 'data:image/png;base64,' + 'A'.repeat(50000); });
  await page.evaluate(() => window.ssPersistNow());
  await expect.poll(() => store.saves.length, { timeout: 15000 }).toBeGreaterThan(0);
  expect(store.deck.slides.every((s) => !s.thumb)).toBe(true);
  expect(JSON.stringify(store.deck.slides)).toContain('Rasmchasiz');
  expect(await page.evaluate(() => window.ssCloudStatus().ok)).toBeGreaterThan(0);
});

test('the server has no cloud table: one clear message, no endless retries', async ({ page }) => {
  let saves = 0;
  await page.route('**/api/draft/**', (r) => {
    const op = r.request().url().split('/').pop();
    if (op === 'save') { saves++; return r.fulfill({ status: 503, json: { error: "cloud_drafts jadvali yo'q — SUPABASE_SCHEMA.sql (21-bo'lim)" } }); }
    return r.fulfill({ json: op === 'peek' ? { saved_at: 0 } : { deck: null } });
  });
  await openEditor(page);
  await login(page);
  await page.evaluate(() => { window.__toasts = []; const o = window.showToast; window.showToast = function (m, k) { window.__toasts.push(String(m)); return o && o.apply(this, arguments); }; });
  await page.evaluate(() => { canvas.add(new fabric.Textbox('Sinov', { left: 100, top: 100, width: 300 })); saveCurrentSlideState(); });
  await page.evaluate(() => window.ssPersistNow());
  await expect.poll(() => page.evaluate(() => window.__toasts.join(' | ')), { timeout: 10000 }).toContain('boshqa qurilmalarga yuborilmayapti');
  await page.evaluate(() => { canvas.add(new fabric.Textbox('Yana', { left: 100, top: 200, width: 300 })); saveCurrentSlideState(); return window.ssPersistNow(); });
  await page.waitForTimeout(2000);
  expect(saves).toBe(1);                                                // not tried again
  expect(await page.evaluate(() => window.ssCloudStatus().error)).toContain('sozlanmagan');
});

// ---- v84: the cloud is the truth for a signed-in account; this device's copy is only a backup
const putLocal = (page, rec) => page.evaluate((rec) => new Promise((res) => {
  const q = indexedDB.open('slide-studio-v40', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('project');
  q.onsuccess = () => { const tx = q.result.transaction('project', 'readwrite'); tx.objectStore('project').put(rec, rec.owner); tx.oncomplete = res; };
}), rec);
const deckOf = (owner, text, savedAt, extra) => Object.assign({ v: 2, owner, title: text, activeIndex: 0, savedAt,
  slides: [{ json: JSON.stringify({ background: '#ffffff', objects: [{ type: 'textbox', text, left: 50, top: 50, width: 400 }] }), thumb: '' }] }, extra || {});
async function restoreNow(page) {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ss-logged-in')));
  const ask = page.locator('.ss-restore-ask .ss-ra-open');
  try { await ask.click({ timeout: 2500 }); } catch (e) {}
  await page.waitForTimeout(1200);
  return page.evaluate(() => JSON.stringify(slides.map((s) => s.json)));
}

test('this device\'s copy is already in the cloud: the cloud deck opens even if this device\'s clock runs ahead', async ({ page }) => {
  const store = { saves: [], deck: null, at: 0 };
  await fakeCloud(page, store);
  await openEditor(page);
  await login(page);
  const now = Date.now();
  await putLocal(page, deckOf('draft:u-ali', 'Telefondagi eski', now + 5 * 60000, { syncedAt: now + 5 * 60000 }));   // clock 5 min ahead
  store.deck = deckOf('draft:u-ali', 'Kompyuterdagi yangi', now); store.at = now;
  expect(await restoreNow(page)).toContain('Kompyuterdagi yangi');
});

test('edits that never reached the cloud (the site was closed at once) open and are uploaded', async ({ page }) => {
  const store = { saves: [], deck: null, at: 0 };
  await fakeCloud(page, store);
  await openEditor(page);
  await login(page);
  await putLocal(page, deckOf('draft:u-ali', 'Yuborilmagan tahrir', Date.now() - 60000));   // no syncedAt
  expect(await restoreNow(page)).toContain('Yuborilmagan tahrir');
  await expect.poll(() => JSON.stringify(store.deck || {}), { timeout: 15000 }).toContain('Yuborilmagan tahrir');
});

test('unsent edits here AND a newer deck from another device: nothing is uploaded until the user chooses', async ({ page }) => {
  const store = { saves: [], deck: null, at: 0 };
  await fakeCloud(page, store);
  await page.route('**/api/draft/peek', (r) => r.fulfill({ json: { saved_at: store.at } }));
  await openEditor(page);
  await login(page);
  const now = Date.now();
  await putLocal(page, deckOf('draft:u-ali', 'Bu yerdagi tahrir', now - 60000, { syncedAt: now - 120000 }));
  store.deck = deckOf('draft:u-ali', 'Boshqa qurilma', now - 30000); store.at = now - 30000;
  expect(await restoreNow(page)).toContain('Bu yerdagi tahrir');
  await expect(page.locator('.ss-sync-bar')).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(5000);                                       // the auto-save runs, the upload waits
  expect(store.saves.length).toBe(0);
  await page.locator('.ss-sync-bar .ss-sync-keep').click();
  await expect.poll(() => JSON.stringify(store.deck || {}), { timeout: 15000 }).toContain('Bu yerdagi tahrir');
});

test('the cloud copy was cleared on another device: this device\'s synced copy does not bring it back', async ({ page }) => {
  const store = { saves: [], deck: null, at: 0 };
  await fakeCloud(page, store);
  await openEditor(page);
  await login(page);
  const t = Date.now() - 60000;
  await putLocal(page, deckOf('draft:u-ali', 'Tozalangan', t, { syncedAt: t }));
  expect(await restoreNow(page)).not.toContain('Tozalangan');
  expect(await page.evaluate(() => window.ssIsPristineDeck())).toBe(true);
});

test('the browser storage is full: the deck still goes to the cloud', async ({ page }) => {
  const store = { saves: [], deck: null, at: 0 };
  await fakeCloud(page, store);
  await openEditor(page);
  await login(page);
  await page.evaluate(() => {
    const op = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () { throw new DOMException('full', 'QuotaExceededError'); };
    window.__restorePut = () => { IDBObjectStore.prototype.put = op; };
    canvas.add(new fabric.Textbox('Xotira to‘la', { left: 100, top: 100, width: 300 })); saveCurrentSlideState();
  });
  await page.evaluate(() => window.ssPersistNow());
  await expect.poll(() => JSON.stringify(store.deck || {}), { timeout: 15000 }).toContain('Xotira to‘la');
  await page.evaluate(() => window.__restorePut());
});

test('a deck opened from the bot («✏️ Muharrirda tahrirlash»): no «Oldingi taqdimot» question, the old draft is not put over it', async ({ page }) => {
  const store = { saves: [], deck: null, at: 0 };
  await fakeCloud(page, store);
  await openEditor(page);
  await login(page);
  store.deck = deckOf('draft:u-ali', 'Eski qoralama', Date.now() - 3600000); store.at = Date.now() - 3600000;
  await page.evaluate(() => { window.__ssTgDeckPending = true; window.dispatchEvent(new CustomEvent('ss-logged-in')); });
  await page.waitForTimeout(2000);
  await expect(page.locator('.ss-restore-ask')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify(slides.map((s) => s.json)))).not.toContain('Eski qoralama');
});
