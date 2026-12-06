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
