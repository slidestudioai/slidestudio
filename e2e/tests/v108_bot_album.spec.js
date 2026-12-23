// v108: several pictures sent to the bot (+ a topic) open in the editor numbered #1, #2, … in the AI panel's picture
// bar, and the topic tells the AI to use them.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

// 1×1 PNGs (red, green)
const PNG = [
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==',
];

async function mockBot(page) {
  await page.route('**/api/telegram/album*', (r) => r.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ files: [{ t: 'f0', name: 'foto.jpg' }, { t: 'f1', name: 'foto.jpg' }] }),
  }));
  await page.route('**/api/telegram/file*', (r) => {
    const i = new URL(r.request().url()).searchParams.get('t') === 'f1' ? 1 : 0;
    return r.fulfill({ contentType: 'application/octet-stream', body: Buffer.from(PNG[i], 'base64') });
  });
}

test('pictures + topic from the bot: #1 and #2 in the picture bar, the topic asks the AI to use them', async ({ page }) => {
  await mockBot(page);
  const errors = await openEditor(page, '/?src=tg&tgalbum=TOK&topic=' + encodeURIComponent('Manshu rasmlar haquda'));
  await expect.poll(() => page.evaluate(() => pendingImagesStore.map((i) => i.globalNum)), { timeout: 20000 }).toEqual([1, 2]);
  await expect(page.locator('#pendingImagesCards .pending-card-badge')).toHaveText(['#1', '#2']);
  await expect.poll(() => page.evaluate(() => document.getElementById('aiSidebarInput').value)).toContain('Manshu rasmlar haquda. Taqdimotni yuklangan 2 ta rasm (#1–#2) asosida yarat');
  expect(page.url()).not.toContain('tgalbum');
  expect(errors).toEqual([]);
});

test('pictures without a topic: they wait in the AI panel and the box asks for a topic', async ({ page }) => {
  await mockBot(page);
  const errors = await openEditor(page, '/?src=tg&tgalbum=TOK');
  await expect.poll(() => page.evaluate(() => pendingImagesStore.length), { timeout: 20000 }).toBe(2);
  await expect(page.locator('#aiSidebar')).toHaveClass(/open/);
  await expect.poll(() => page.evaluate(() => document.getElementById('aiSidebarInput').placeholder)).toMatch(/^(Matn kiriting|Введите текст|Enter text)\.\.\.$/);   // v123: one short word in every case
  expect(errors).toEqual([]);
});

test('an old link: a clear message, no pictures', async ({ page }) => {
  await page.route('**/api/telegram/album*', (r) => r.fulfill({ status: 410, contentType: 'application/json', body: '{"error":"expired"}' }));
  await openEditor(page);
  await page.goto('/?src=tg&tgalbum=OLD');
  await page.evaluate(() => { window.__t = []; const o = window.showToast; window.showToast = function (m) { window.__t.push(String(m)); return o && o.apply(this, arguments); }; });
  await expect.poll(() => page.evaluate(() => (window.__t || []).join('|')), { timeout: 20000 }).toContain('eskirgan');
  expect(await page.evaluate(() => pendingImagesStore.length)).toBe(0);
});
