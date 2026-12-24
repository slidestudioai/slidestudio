// v124: phone — (1) the AI field keeps the keyboard (the tap's own late events no longer take the focus away);
// (2) one clear «✨ AI» button (v125: in the header, it fits any phone width); (3) a logout stops the AI answer that is building slides.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

test('one AI button: in the header, with its word, and it opens the panel', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => toggleAISidebar(false));
  await expect(page.locator('#ssAiFab')).toHaveCount(0);                      // v125: no second button bottom right
  const ai = page.locator('.header-actions > .btn-ai-toggle');
  await expect(ai.locator('.ai-label')).toBeVisible();
  await ai.tap();
  await expect(page.locator('#aiSidebar')).toHaveClass(/open/);
});

for (const w of [280, 320, 344, 360, 390, 430]) {
  test(`width ${w}: the whole header fits, the AI button is always there`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 700 });
    await openEditor(page);
    for (const signedIn of [false, true]) {
      if (signedIn) await page.evaluate(() => { supabaseToken = 'devtok'; currentUserEmail = 't@e2e.uz'; try { updateAuthUI(); } catch (e) {} });
      await page.waitForTimeout(700);
      const r = await page.evaluate(() => {
        const acts = document.querySelector('.header-actions'), ai = acts.querySelector('.btn-ai-toggle').getBoundingClientRect();
        const xs = [document.querySelector('.btn-hamburger'), ...acts.children].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0).sort((a, b) => a.left - b.left);
        return { cut: acts.scrollWidth - acts.clientWidth, right: xs[xs.length - 1].right, ai: [ai.left, ai.right, ai.width],
                 overlap: xs.some((b, i) => i && b.left < xs[i - 1].right - 1) };
      });
      expect(r.cut).toBeLessThanOrEqual(1);
      expect(r.right).toBeLessThanOrEqual(w);
      expect(r.overlap).toBe(false);
      expect(r.ai[2]).toBeGreaterThanOrEqual(30);
      expect(r.ai[0]).toBeGreaterThanOrEqual(0);
      expect(r.ai[1]).toBeLessThanOrEqual(w);
    }
  });
}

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
