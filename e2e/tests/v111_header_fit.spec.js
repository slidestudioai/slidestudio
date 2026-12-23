// v111: on a medium window the right-hand buttons went over the menu («O'tish», «Ko'rinish»). The bar now fits itself.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

async function measure(page) {
  return page.evaluate(() => {
    const items = [...document.querySelectorAll('.top-menu-bar > .top-menu-item')].filter((e) => e.offsetParent);
    const acts = [...document.querySelector('.header-actions').children].filter((e) => e.offsetParent);
    const lvl = [1, 2, 3, 4, 5].filter((k) => document.body.classList.contains('ss-hfit-' + k)).length;
    return { menuRight: items[items.length - 1].getBoundingClientRect().right, actsLeft: acts[0].getBoundingClientRect().left, lvl,
             actsRight: acts[acts.length - 1].getBoundingClientRect().right };
  });
}
async function login(page) {
  await page.evaluate(() => { supabaseToken = 'devtok'; currentUserEmail = 't@e2e.uz'; try { updateAuthUI(); } catch (e) {} });
}

for (const w of [1000, 1100, 1192, 1280]) {
  test(`width ${w}: the buttons do not cover the menu`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 820 });
    await openEditor(page);
    await login(page);
    await page.waitForTimeout(600);
    const m = await measure(page);
    expect(m.menuRight).toBeLessThanOrEqual(m.actsLeft);
    expect(m.actsRight).toBeLessThanOrEqual(w);
  });
}

test('a wide window keeps every word', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 900 });
  await openEditor(page);
  await login(page);
  await page.waitForTimeout(600);
  expect((await measure(page)).lvl).toBe(0);
  await expect(page.locator('#btnReferral .cm-label')).toBeVisible();
});

test('it fits again when the window gets narrower and the bar fills up', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 900 });
  await openEditor(page);
  await login(page);
  await page.setViewportSize({ width: 1000, height: 820 });
  // a tight bar (as with bigger fonts / a longer balance): a wide extra button on the right
  await page.evaluate(() => { const x = document.createElement('div'); x.id = 'wideX'; x.style.cssText = 'width:120px;height:30px;flex:0 0 auto';
    document.querySelector('.header-actions').appendChild(x); });
  await page.waitForTimeout(400);
  const m = await measure(page);
  expect(m.lvl).toBeGreaterThan(0);
  expect(m.menuRight).toBeLessThanOrEqual(m.actsLeft);
});
