// v110: website export window: «✈️ Telegram'ga yuborish» -> format choice -> the file goes to the bot (no download).
// Without Telegram: a short offer + «Telegramni ulash».
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

async function setup(page, canSend) {
  const hits = [];
  await page.route('**/api/telegram/link-status', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ linked: canSend, enabled: true, can_send: canSend }) }));
  await page.route('**/api/telegram/send-file*', (r) => { hits.push({ url: r.request().url(), auth: r.request().headers()['authorization'] }); return r.fulfill({ contentType: 'application/json', body: '{"ok":true}' }); });
  await openEditor(page);
  await page.evaluate(() => {
    supabaseToken = 'devtok'; window.ssFreshToken = async () => 'devtok';
    window.__dl = []; window.__t = [];
    const o = window.showToast; window.showToast = function (m) { window.__t.push(String(m)); return o && o.apply(this, arguments); };
    window.exportHTML = function () { window.downloadBlob(new Blob(['<html></html>'], { type: 'text/html' }), 'Kosmos.html'); };
  });
  // count real downloads
  page.on('download', (d) => page.evaluate(() => window.__dl.push(1)).catch(() => {}));
  return hits;
}

test('Telegram linked: choose a format and the file goes to the bot', async ({ page }) => {
  const hits = await setup(page, true);
  await page.evaluate(() => openExportModal());
  await page.click('#ssTgSendBtn');
  await expect(page.locator('#ssTgSendRow')).toContainText('Qaysi formatda');
  await page.click('#ssTgSendRow [data-f="html"]');
  await expect.poll(() => page.evaluate(() => window.__t.join('|'))).toContain('Telegram botingizga yuborildi');
  expect(hits.length).toBe(1);
  expect(hits[0].url).toContain('name=Kosmos.html');
  expect(hits[0].auth).toBe('Bearer devtok');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__dl.length)).toBe(0);
  expect(await page.evaluate(() => document.getElementById('exportModal').style.display)).toBe('none');
});

test('a normal export still downloads and sends nothing', async ({ page }) => {
  const hits = await setup(page, true);
  const dl = page.waitForEvent('download');
  await page.evaluate(() => exportHTML());
  await dl;
  expect(hits.length).toBe(0);
});

test('only Google: the button offers to link Telegram', async ({ page }) => {
  const hits = await setup(page, false);
  await page.evaluate(() => { window.__linked = 0; window.ssTgLink = () => { window.__linked++; }; openExportModal(); });
  await page.click('#ssTgSendBtn');
  await expect(page.locator('#ssTgSendRow')).toContainText('Telegram akkauntingizni ulang');
  await page.click('#ssTgSendRow button:has-text("Telegramni ulash")');
  expect(await page.evaluate(() => window.__linked)).toBe(1);
  expect(hits.length).toBe(0);
});

test('a guest sees no Telegram button', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => openExportModal());
  await expect(page.locator('#ssTgSendRow')).toBeHidden();
});

test('Mini App: the export window says the file goes to the Telegram chat', async ({ page }) => {
  await page.addInitScript(() => {
    const fake = {
      initData: 'query_id=1', initDataUnsafe: { user: { id: 1, first_name: 'Test' } },
      platform: 'android', version: '8.0', colorScheme: 'light', themeParams: {},
      expand() {}, ready() {}, onEvent() {}, offEvent() {}, setHeaderColor() {}, setBackgroundColor() {}, disableVerticalSwipes() {},
      BackButton: { show() {}, hide() {}, onClick() {} }, MainButton: { show() {}, hide() {}, setText() {}, onClick() {} },
      HapticFeedback: { impactOccurred() {}, selectionChanged() {}, notificationOccurred() {} },
    };
    Object.defineProperty(window, 'Telegram', { configurable: true, get: () => ({ WebApp: fake }), set: () => {} });
  });
  await openEditor(page, '/?src=tg');
  await page.evaluate(() => openExportModal());
  await expect(page.locator('#exportModal p').first()).toContainText('Telegram chatingizga yuboriladi');
  await expect(page.locator('#ssTgSendRow')).toHaveCount(0);             // no second button: every format goes there
});
