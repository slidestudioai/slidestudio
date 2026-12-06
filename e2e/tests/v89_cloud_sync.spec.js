// Same account on two devices: an open tab must notice a newer deck saved on the other device (before, the cloud copy
// was read only when the page opened, so the phone and the computer kept showing different slides).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

const deck = (title, n) => ({ v: 2, title, activeIndex: 0, slides: Array.from({ length: n }, (_, i) => ({
  json: JSON.stringify({ background: '#ffffff', objects: [{ type: 'textbox', text: title + ' ' + (i + 1), left: 80, top: 80, width: 600, fontSize: 40 }] }),
  thumb: '', imageNumbers: [] })) });

async function fakeCloud(page) {
  await page.evaluate(() => {
    supabaseToken = 'devtok'; window._ssAuthUid = 'u1'; currentUserEmail = 't@e2e.uz';
    window.__ssRestoreChecked = true;
    window.__cloud = { deck: null, saved_at: 0, saves: 0 };
    const orig = window.fetch;
    window.fetch = async function (url, opt) {
      const u = String(url);
      const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (u.includes('/api/draft/peek')) return json({ saved_at: window.__cloud.saved_at });
      if (u.includes('/api/draft/load')) return json({ deck: window.__cloud.deck, saved_at: window.__cloud.saved_at });
      if (u.includes('/api/draft/save')) {
        const b = JSON.parse(opt.body); window.__cloud.saves++;
        if (b.saved_at < window.__cloud.saved_at) return json({ ok: true, saved_at: window.__cloud.saved_at, kept_newer: true });
        window.__cloud.deck = b.deck; window.__cloud.saved_at = b.saved_at;
        return json({ ok: true, saved_at: b.saved_at });
      }
      return orig.apply(this, arguments);
    };
  });
}
const titles = (page) => page.evaluate(() => slides.map((s) => (JSON.parse(s.json).objects || []).map((o) => o.text).join('')));

test('nothing changed here: the newer deck from the other device opens by itself', async ({ page }) => {
  const errors = await openEditor(page);
  await fakeCloud(page);
  await page.evaluate((d) => { window.__cloud.deck = d; window.__cloud.saved_at = Date.now() + 1000; }, deck('Telefon', 3));
  await page.evaluate(() => window.ssCheckCloudDeck());
  await page.waitForTimeout(1500);
  expect(await titles(page)).toEqual(['Telefon 1', 'Telefon 2', 'Telefon 3']);
  await expect(page.locator('.ss-sync-bar')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('edits on both devices: the user chooses; «keep this one» saves it as the newest', async ({ page }) => {
  const errors = await openEditor(page);
  await fakeCloud(page);
  await page.evaluate(async () => {                                      // an edit made on this device
    slides[0].json = JSON.stringify({ background: '#ffffff', objects: [{ type: 'textbox', text: 'Kompyuter 1', left: 80, top: 80, width: 600, fontSize: 40 }] });
    _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
  });
  await page.evaluate((d) => { window.__cloud.deck = d; window.__cloud.saved_at = Date.now() + 1000; }, deck('Telefon', 2));
  await page.evaluate(() => window.ssCheckCloudDeck());
  const bar = page.locator('.ss-sync-bar');
  await expect(bar).toBeVisible();
  expect(await titles(page)).toEqual(['Kompyuter 1']);                  // nothing was replaced without asking
  await page.screenshot({ path: 'test-results/v89-sync-bar.png' });
  await bar.locator('.ss-sync-keep').click();
  await expect(bar).toHaveCount(0);
  await page.waitForFunction(() => window.__cloud.deck && JSON.stringify(window.__cloud.deck).includes('Kompyuter 1'), null, { timeout: 8000 });
  expect(errors).toEqual([]);
});

test('edits on both devices: «open the newer one» replaces the deck', async ({ page }) => {
  const errors = await openEditor(page);
  await fakeCloud(page);
  await page.evaluate(async () => {
    slides[0].json = JSON.stringify({ background: '#ffffff', objects: [{ type: 'textbox', text: 'Kompyuter 1', left: 80, top: 80, width: 600, fontSize: 40 }] });
    _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
  });
  await page.evaluate((d) => { window.__cloud.deck = d; window.__cloud.saved_at = Date.now() + 1000; }, deck('Telefon', 2));
  await page.evaluate(() => window.ssCheckCloudDeck());
  await page.locator('.ss-sync-bar .ss-sync-open').click();
  await expect(page.locator('.ss-sync-bar')).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(await titles(page)).toEqual(['Telefon 1', 'Telefon 2']);
  expect(errors).toEqual([]);
});

// Start-up after a long pause: this device has a NEWER deck (4 slides) whose upload did not finish; the cloud still has
// the account's own OLDER copy (2 slides). Before, every local save dropped the «synced» mark, the old cloud copy looked
// like «a newer deck from another device» and replaced the 4 slides behind the «Oldingi taqdimotingiz bor» question.
test('restore: the account\'s own older cloud copy never replaces the newer local deck', async ({ page }) => {
  const errors = await openEditor(page);
  await fakeCloud(page);
  const t0 = Date.now() - 2 * 3600 * 1000;                                // 2 h ago -> the question is asked
  await page.evaluate(async ({ old, neu, t0 }) => {
    window.__cloud.deck = old; window.__cloud.saved_at = t0;
    const rec = Object.assign({}, neu, { owner: 'draft:u1', savedAt: t0 + 7 * 60000, cloudAt: t0 });   // no syncedAt
    await new Promise((res, rej) => {
      const rq = indexedDB.open('slide-studio-v40', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('project');
      rq.onsuccess = () => { const tx = rq.result.transaction('project', 'readwrite'); tx.objectStore('project').put(rec, 'draft:u1'); tx.oncomplete = res; tx.onerror = rej; };
    });
  }, { old: deck('Eski', 2), neu: deck('Yangi', 4), t0 });
  await page.evaluate(() => {
    slides = [{ json: JSON.stringify({ objects: [], background: '#ffffff' }), thumb: '', imageNumbers: [] }]; activeIndex = 0;
    const f = window.fetch;                                              // a slow server (Render): the cloud answers late
    window.fetch = async function (url) {
      if (String(url).includes('/api/draft/load')) await new Promise((r) => setTimeout(r, 2500));
      return f.apply(this, arguments);
    };
  });
  const done = page.evaluate(() => initProjectFromUrl());
  const ask = page.locator('.ss-restore-ask');
  await expect(ask).toBeVisible({ timeout: 10000 });
  await expect(ask).toContainText('4');
  await page.waitForTimeout(1800);                                        // the old code started loading the cloud deck here
  await ask.locator('.ss-ra-open').click();
  await done;
  await page.waitForTimeout(5000);                                        // …and put it over the opened deck here
  expect(await titles(page)).toEqual(['Yangi 1', 'Yangi 2', 'Yangi 3', 'Yangi 4']);
  await expect(page.locator('.ss-sync-bar')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// A reload on the SAME computer: the cloud copy was saved from this browser (newer than the local copy, e.g. the local
// write failed). Before: «На другом устройстве есть более новая презентация» about this computer's own save.
test('restore: a cloud copy saved from this same browser — only the restore card, no «other device» question', async ({ page }) => {
  const errors = await openEditor(page);
  await fakeCloud(page);
  const now = Date.now();
  await page.evaluate(async ({ old, neu, now }) => {
    const dev = window.ssDeviceId();
    window.__cloud.deck = Object.assign({}, neu, { device: dev }); window.__cloud.saved_at = now - 60000;
    const rec = Object.assign({}, old, { owner: 'draft:u1', savedAt: now - 120000, cloudAt: now - 300000, device: dev });
    await new Promise((res, rej) => {
      const rq = indexedDB.open('slide-studio-v40', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('project');
      rq.onsuccess = () => { const tx = rq.result.transaction('project', 'readwrite'); tx.objectStore('project').put(rec, 'draft:u1'); tx.oncomplete = res; tx.onerror = rej; };
    });
    slides = [{ json: JSON.stringify({ objects: [], background: '#ffffff' }), thumb: '', imageNumbers: [] }]; activeIndex = 0;
    await initProjectFromUrl();
  }, { old: deck('Eski', 2), neu: deck('Yangi', 3), now });
  await page.locator('.ss-restore-ask .ss-ra-open').click({ timeout: 15000 });   // v93: asked on every open
  await page.waitForTimeout(3000);
  await expect(page.locator('.ss-restore-ask')).toHaveCount(0);
  await expect(page.locator('.ss-sync-bar')).toHaveCount(0);
  expect(await titles(page)).toEqual(['Yangi 1', 'Yangi 2', 'Yangi 3']);
  expect(errors).toEqual([]);
});
