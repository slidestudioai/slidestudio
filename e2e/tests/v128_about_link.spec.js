// v128: the sidebar has a visible «about» link, and it opens the page of the interface language
const { test, expect } = require('@playwright/test');

for (const [lang, href, text, w] of [['uz', '/about.html', 'Sayt haqida', 1280], ['ru', '/ru', 'О сервисе', 1280], ['en', '/en', 'About', 1280]]) {
  test(`sidebar: about link (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto('/?lang=' + lang);
    const a = page.locator('#sidebarAboutLink');
    await expect(a).toHaveCount(1);
    await expect(a).toHaveAttribute('href', href);
    await expect(a).toContainText(text);
    await expect(page.locator('#sidebarTermsLink')).toHaveCount(1);
  });
}
