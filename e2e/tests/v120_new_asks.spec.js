// v120: the bot's «🆕 Yangi slayd» (?new=1) opens the AI panel AND offers the old deck over it (phone);
// a topic from the bot still starts fresh (v109).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

async function saveOldDeck(page) {
  await page.evaluate(async () => {
    slides.push({ json: JSON.stringify({ objects: [{ type: 'textbox', text: 'Eski', left: 50, top: 50, width: 300 }], background: '#fef3c7' }), thumb: '', imageNumbers: [] });
    renderSidebar();
    await window.ssPersistNow();
  });
}

test('«Yangi slayd» from the bot on a phone: the AI panel opens and the old deck is offered over it', async ({ page }) => {
  await openEditor(page);
  await saveOldDeck(page);
  await page.goto('/?src=tg&new=1');
  const btn = page.locator('.ss-restore-ask .ss-ra-open');
  await expect(btn).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#aiSidebar')).toHaveClass(/open/, { timeout: 15000 });
  await page.waitForTimeout(500);
  const onTop = await btn.evaluate((b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && e.closest('.ss-ra-open')); });
  expect(onTop).toBe(true);
  await btn.tap();
  await expect.poll(() => page.evaluate(() => JSON.stringify(slides.map((s) => s.json)))).toContain('Eski');
});

test('«Yangi taqdimot» keeps the new deck', async ({ page }) => {
  await openEditor(page);
  await saveOldDeck(page);
  await page.goto('/?src=tg&new=1');
  await page.locator('.ss-restore-ask .ss-ra-new').tap({ timeout: 15000 });
  await expect(page.locator('.ss-restore-ask')).toHaveCount(0);
  expect(await page.evaluate(() => slides.length)).toBe(1);
});
