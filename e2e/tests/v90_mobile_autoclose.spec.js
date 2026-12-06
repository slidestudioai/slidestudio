// Phone: the AI panel closes by itself 1 s after the AI starts building slides (the slides are visible while they are made).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test('the AI panel closes by itself when the slides start being built', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => {
    supabaseToken = 'devtok'; currentUserEmail = 't@e2e.uz';
    window.ensureValidToken = async () => true;
    window.clientAiSearch = function (req) { socket.send(JSON.stringify({ type: 'search_result', id: req.id, results: [] })); };
    toggleAISidebar(true);
  });
  await page.waitForFunction(() => socket && socket.readyState === 1);
  await page.fill('#aiSidebarInput', 'Quyosh tizimi, 4 ta slayd, sekin');
  await page.evaluate(() => sendSidebarAiPrompt());
  await page.waitForFunction(() => isAiStreaming, null, { timeout: 5000 });
  await expect(page.locator('#aiSidebar')).not.toHaveClass(/\bopen\b/, { timeout: 15000 });
  expect(await page.evaluate(() => isAiStreaming)).toBe(true);           // closed while the slides are still being made
  await page.waitForFunction(() => !isAiStreaming, null, { timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('a chat answer without slides does not close the panel', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => { isAiStreaming = true; toggleAISidebar(true); });
  await page.evaluate(() => executeAiCommands({ actions: [{ action: 'set_transition', target: 'all', transition: 'fade' }] }));
  await page.waitForTimeout(1500);
  await expect(page.locator('#aiSidebar')).toHaveClass(/\bopen\b/);
  await page.evaluate(() => { isAiStreaming = false; });
  expect(errors).toEqual([]);
});
