// v124: phone — (1) the AI field keeps the keyboard (the tap's own late events no longer take the focus away);
// (2) a clear «✨ AI» button bottom right; (3) a logout stops the AI answer that is building slides.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

test('«✨ AI» button opens the AI panel and hides while it is open', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => toggleAISidebar(false));
  const fab = page.locator('#ssAiFab');
  await expect(fab).toBeVisible();
  await fab.tap();
  await expect(page.locator('#aiSidebar')).toHaveClass(/open/);
  await expect(fab).toBeHidden();
});

test('a tap that lands in the chat right after the field got the focus does not close the keyboard', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => toggleAISidebar(true, { noFocus: true }));
  await page.waitForTimeout(500);
  const inp = page.locator('#aiSidebarInput');
  const box = await inp.boundingBox();
  const chat = await page.locator('#aiSidebar').boundingBox();
  await inp.tap();
  await page.touchscreen.tap(chat.x + chat.width / 2, chat.y + 120);       // the same tap, moved by the keyboard
  expect(await page.evaluate(() => document.activeElement.id)).toBe('aiSidebarInput');
  await expect(page.locator('#aiSidebar')).toHaveClass(/open/);
  await page.waitForTimeout(1100);                                             // later a real tap elsewhere works
  await page.touchscreen.tap(chat.x + chat.width / 2, chat.y + 120);
  expect(await page.evaluate(() => document.activeElement.id)).not.toBe('aiSidebarInput');
  expect(box).toBeTruthy();
});

test('logout stops an AI answer that is still running', async ({ page }) => {
  await openEditor(page);
  const stopped = await page.evaluate(async () => {
    let n = 0;
    window.stopAiStream = function () { n++; window._ssAiReq = null; };
    window._ssAiReq = { id: 'req-1' };
    await handleLogout({ confirmed: true });
    return n;
  });
  expect(stopped).toBe(1);
});
