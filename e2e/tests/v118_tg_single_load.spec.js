// v118: the Telegram Mini App opened, then looked like it loaded a second time:
// (1) after the Telegram sign-in («ss-logged-in») the empty deck was built again from zero when there was no saved
//     deck to open; (2) moving to the right account at start reloaded the whole page.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('sign-in with nothing saved: the empty deck is not built again', async ({ page }) => {
  await openEditor(page);
  const before = await page.evaluate(() => { window.__mark = slides[0]; return { n: slides.length, pristine: ssIsPristineDeck() }; });
  expect(before).toEqual({ n: 1, pristine: true });
  await page.evaluate(() => { window.ssLoadSavedProject = async () => null; window.dispatchEvent(new CustomEvent('ss-logged-in')); });
  await page.waitForTimeout(1200);
  expect(await page.evaluate(() => slides.length === 1 && slides[0] === window.__mark)).toBe(true);   // same slide object
});

test('sign-in with a saved deck still opens it', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => {
    const json = JSON.stringify({ background: '#ffffff', objects: [{ type: 'textbox', text: 'Saqlangan slayd', left: 50, top: 50, width: 400 }] });
    window.ssLoadSavedProject = async () => ({ title: 'X', activeIndex: 0, slides: [{ json }] });
    window.dispatchEvent(new CustomEvent('ss-logged-in'));
  });
  await expect.poll(() => page.evaluate(() => JSON.stringify(slides.map((s) => s.json)))).toContain('Saqlangan slayd');
});

test('Mini App: the account switch at start does not reload the page while the deck is empty', async ({ page }) => {
  await openEditor(page);
  const src = await page.evaluate(() => fetch('js/03_auth_project.js?x=' + Date.now()).then((r) => r.text()));
  // the guard sits before the reload and needs the Telegram app + an empty, not restored deck
  const i = src.indexOf('_tgApp && _clean'), j = src.indexOf('location.reload()');
  expect(i).toBeGreaterThan(0);
  expect(i).toBeLessThan(j);
});
