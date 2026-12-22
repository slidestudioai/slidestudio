// v106: opened from the bot («🆕 Yangi slayd»: ?new=1) on a phone, the AI panel opened and then closed by itself a
// moment later (the app start closed it). It must stay open.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });

test('phone, opened from the bot: the AI panel stays open', async ({ page }) => {
  const errors = await openEditor(page, '/?new=1');
  await page.waitForTimeout(3000);
  await expect(page.locator('#aiSidebar')).toHaveClass(/open/);
  expect(errors).toEqual([]);
});

test('phone, opened normally: the AI panel stays closed', async ({ page }) => {
  await openEditor(page);
  await page.waitForTimeout(1500);
  await expect(page.locator('#aiSidebar')).not.toHaveClass(/open/);
});
