// v107: a message sent while the server connection is not open yet (the page has just opened from the Telegram bot
// with a topic, or the server is waking up) waits and goes out when the connection opens. Before, it was dropped
// with «Server bilan aloqa yo'q».
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

async function login(page) {
  await page.evaluate(() => {
    supabaseToken = 'devtok'; currentUserEmail = 't@e2e.uz';
    window.ensureValidToken = async () => true;
    window.clientAiSearch = function (req) { socket.send(JSON.stringify({ type: 'search_result', id: req.id, results: [] })); };
    window.__toasts = [];
    const o = window.showToast; window.showToast = function (msg, k) { window.__toasts.push(String(msg)); return o && o.apply(this, arguments); };
    toggleAISidebar(true);
  });
  await page.waitForFunction(() => socket && socket.readyState === 1);
}

test('a message sent before the connection opens is sent when it opens', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  await page.evaluate(() => { window.__real = socket; socket = { readyState: 0, send() { throw new Error('not open'); } }; });
  await page.fill('#aiSidebarInput', '3 ta slayd');
  await page.evaluate(() => sendSidebarAiPrompt());
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => slides.length)).toBe(1);                       // nothing went out yet
  await page.evaluate(() => { socket = window.__real; window._ssFlushSendQueue(); });  // the connection opens
  await page.waitForFunction(() => !isAiStreaming && slides.length === 3, null, { timeout: 30000 });
  const t = await page.evaluate(() => window.__toasts);
  expect(t.some((x) => /aloqa yo/.test(x))).toBe(false);
  expect(errors).toEqual([]);
});

test('no connection for a long time: one clear message and the send button comes back', async ({ page }) => {
  await openEditor(page);
  await login(page);
  await page.clock.install();
  await page.evaluate(() => { window.__real = socket; window.__real.onclose = null; socket = { readyState: 0, send() { throw new Error('not open'); } }; });
  await page.fill('#aiSidebarInput', '3 ta slayd');
  await page.evaluate(() => sendSidebarAiPrompt());
  await page.clock.runFor(61000);
  expect(await page.evaluate(() => window.__toasts.some((x) => /aloqa yo/.test(x)))).toBe(true);
  expect(await page.evaluate(() => isAiStreaming)).toBe(false);
});
