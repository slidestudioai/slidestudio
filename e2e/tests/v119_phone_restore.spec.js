// v119: on a phone the AI panel (opened from the bot) covered the «Oldingi taqdimotingiz bor» card — it is now on top.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

test('phone: the restore card is visible over the open AI panel and works', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => toggleAISidebar(true, { noFocus: true }));
  await expect(page.locator('#aiSidebar')).toHaveClass(/open/);
  const res = page.evaluate(() => { window.__ssNoRestoreAsk = false; return ssAskRestore({ slides: [{}, {}, {}], title: 'Eski', savedAt: Date.now() }); });
  const btn = page.locator('.ss-restore-ask .ss-ra-open');
  await expect(btn).toBeVisible();
  // really on top: the element at the button's centre is the button itself, not the AI panel
  await page.waitForTimeout(400);
  const top = await btn.evaluate((b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && e.closest('.ss-ra-open')); });
  expect(top).toBe(true);
  await btn.tap();
  expect(await res).toBe(true);
});
