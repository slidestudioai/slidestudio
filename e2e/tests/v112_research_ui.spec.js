// v112: (1) a picture search done again (nothing fitted) is shown in the chat like the first ones;
// (2) the «👁 AI … ko'ryapti» line goes away when the look ends.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('a search done again is shown: spinning row, then green with «Qayta qidiruv»', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => {
    toggleAISidebar(true);
    currentBotMsgId = appendAiChatMessage('bot', '💭 ...');
    isAiStreaming = true;
    AiSearchUI.reset();
    AiSearchUI.start('lizard on window', 'photo', 1, true);
  });
  const row = page.locator('.ai-search-row[data-again="1"]');
  await expect(row).toContainText('qayta qidirilmoqda: «lizard on window»');
  await expect(row).toHaveClass(/searching/);
  await page.evaluate(() => AiSearchUI.done('lizard on window', 'photo', 7, true));
  await expect(row).toHaveClass(/ok/);
  await expect(row).toContainText('Qayta qidiruv: «lizard on window» — 7 ta natija');
  await page.evaluate(() => { isAiStreaming = false; });
});

test('the «AI rasmni ko\'ryapti» line goes away when the look ends', async ({ page }) => {
  await openEditor(page);
  const txt = () => page.evaluate(() => document.getElementById(currentBotMsgId).querySelector('.msg-text').innerText.trim());
  await page.evaluate(() => {
    toggleAISidebar(true);
    currentBotMsgId = appendAiChatMessage('bot', '💭 ...');
    SSVision.onMessage({ type: 'vision_start', count: 1 });
  });
  expect(await txt()).toBe("👁 AI rasmni ko'ryapti…");
  await page.evaluate(() => SSVision.onMessage({ type: 'vision_notes', notes: [] }));
  expect(await txt()).toBe('💭 ...');
});

test('site: unlinking asks where the paid pages stay and sends the choice', async ({ page }) => {
  const bodies = [];
  await page.route('**/api/telegram/link-status', (r) => r.fulfill({ contentType: 'application/json', body: '{"linked":true,"enabled":true,"can_send":true}' }));
  await page.route('**/api/telegram/unlink', (r) => { bodies.push(JSON.parse(r.request().postData() || '{}')); return r.fulfill({ contentType: 'application/json', body: '{"ok":true,"moved_pages":25,"move_failed":false}' }); });
  await openEditor(page);
  await page.evaluate(() => {
    supabaseToken = 'devtok'; window.ssFreshToken = async () => 'devtok';
    window.__t = []; const o = window.showToast; window.showToast = function (m) { window.__t.push(String(m)); return o && o.apply(this, arguments); };
  });
  page.on('popup', (p) => p.close().catch(() => {}));
  const done = page.evaluate(() => window.ssTgLink());
  await expect(page.locator('.swal2-popup')).toContainText('qayerda qolsin');
  await page.click(".swal2-deny");                                  // «💎 Telegram'ga o'tsin»
  await done;
  expect(bodies).toEqual([{ token: 'devtok', keep: 'telegram' }]);
  await expect.poll(() => page.evaluate(() => window.__t.join('|'))).toContain("Telegram akkauntiga o'tkazildi");
});
