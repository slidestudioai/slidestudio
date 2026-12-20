// v105: the false «boshqa qurilmada yangiroq taqdimot bor» bar. A save from THIS browser (another tab, a late save of the
// page before a reload) looked like another device, and selecting another slide counted as an edit.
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

const mineStamp = (page, ahead) => page.evaluate((a) => { let t = Date.now() + a; while (!window.ssSaveStampIsMine(t)) t++; return t; }, ahead);

test('a newer deck saved by another tab of this browser opens by itself, no question', async ({ page }) => {
  const errors = await openEditor(page);
  await fakeCloud(page);
  const at = await mineStamp(page, 1000);
  await page.evaluate(([d, at]) => { window.__cloud.deck = d; window.__cloud.saved_at = at; }, [deck('Boshqa oyna', 2), at]);
  await page.evaluate(() => window.ssCheckCloudDeck());
  await page.waitForTimeout(1500);
  expect(await titles(page)).toEqual(['Boshqa oyna 1', 'Boshqa oyna 2']);
  await expect(page.locator('.ss-sync-bar')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('edits here and a newer save from this same browser: no question, the edits here are sent as the newest', async ({ page }) => {
  const errors = await openEditor(page);
  await fakeCloud(page);
  await page.evaluate(async () => {
    slides[0].json = JSON.stringify({ background: '#ffffff', objects: [{ type: 'textbox', text: 'Shu oyna 1', left: 80, top: 80, width: 600, fontSize: 40 }] });
    _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
  });
  const at = await mineStamp(page, 1000);
  await page.evaluate(([d, at]) => { window.__cloud.deck = d; window.__cloud.saved_at = at; }, [deck('Eski sahifa', 2), at]);
  await page.evaluate(() => window.ssCheckCloudDeck());
  await page.waitForFunction(() => JSON.stringify(window.__cloud.deck).includes('Shu oyna 1'), null, { timeout: 10000 });
  await expect(page.locator('.ss-sync-bar')).toHaveCount(0);
  expect(await titles(page)).toEqual(['Shu oyna 1']);
  expect(errors).toEqual([]);
});

test('only another slide was selected here: the newer deck from the other device opens without a question', async ({ page }) => {
  test.setTimeout(60000);
  const errors = await openEditor(page);
  await fakeCloud(page);
  await page.evaluate((d) => { window.__cloud.deck = d; window.__cloud.saved_at = Date.now() - 5000; }, deck('Kompyuter', 3));
  await page.evaluate(() => window.ssCheckCloudDeck());
  await expect.poll(() => titles(page)).toEqual(['Kompyuter 1', 'Kompyuter 2', 'Kompyuter 3']);
  await page.waitForTimeout(9000);                                      // the opened deck has settled
  await page.evaluate(async () => { await switchSlide(2); await window.ssPersistNow(); });
  await page.waitForTimeout(500);
  await page.evaluate((d) => { window.__cloud.deck = d; window.__cloud.saved_at = Date.now() + 1000; }, deck('Telefon', 2));
  await page.evaluate(() => window.ssCheckCloudDeck());
  await expect.poll(() => titles(page)).toEqual(['Telefon 1', 'Telefon 2']);
  await expect(page.locator('.ss-sync-bar')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('save stamps keep the device tag', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(() => { let t = Date.now(); while (!window.ssSaveStampIsMine(t)) t++; return [t % 1000, window.ssSaveStampIsMine(t + 1000), window.ssSaveStampIsMine(t + 1)]; });
  expect(r[1]).toBe(true); expect(r[2]).toBe(false);
});
