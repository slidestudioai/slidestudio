// v128: a visible «about» link that opens the page of the interface language. v137: it is in the settings window, not in the sidebar
const { test, expect } = require('@playwright/test');

for (const [lang, href, text, w] of [['uz', '/about.html', 'Sayt haqida', 1280], ['ru', '/ru', 'О сервисе', 390], ['en', '/en', 'About', 1280]]) {
  test(`settings: about link (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto('/?lang=' + lang);
    await expect(page.locator('#sidebarTermsLink')).toHaveCount(1);
    await expect(page.locator('#sidebarAboutLink')).toHaveCount(0);
    await page.waitForFunction(() => window.openSettingsV47 && window.openSettingsPanel);
    await page.evaluate(() => openSettingsPanel());
    const a = page.locator('#ssSet #ssAbout');
    await expect(a).toBeVisible();
    await expect(a).toHaveAttribute('href', href);
    await expect(a).toContainText(text);
    const [b, c] = await Promise.all([a.boundingBox(), page.locator('#ssSet #ssHelp').boundingBox()]);      // it looks like its neighbours
    expect(Math.abs(b.width - c.width)).toBeLessThan(1); expect(Math.abs(b.height - c.height)).toBeLessThan(3);
    if (process.env.SHOW) await page.screenshot({ path: `${process.env.SHOW}/ab_${lang}.png` });
  });
}
