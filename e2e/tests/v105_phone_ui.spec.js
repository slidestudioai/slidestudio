// v105: phone header / tools / guides. The desktop ribbon duplicated the phone bottom bar, the sidebar had a second
// «Do'st taklif» while the header showed one, and the guide lines were too thin on the scaled-down slide.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

test('phone: no ribbon, its tools are in the bottom bar', async ({ page }) => {
  const errors = await openEditor(page);
  await expect(page.locator('.btn-ribbon-toggle')).toBeHidden();
  await expect(page.locator('#ribbonToolbar')).toBeHidden();
  expect(await page.locator('#mobileActionBar .ss-mab-x').count()).toBe(5);
  expect(errors).toEqual([]);
});

test('phone: a sidebar entry shows only when its header button does not fit', async ({ page }) => {
  const errors = await openEditor(page);
  await page.waitForTimeout(400);
  const st = () => page.evaluate(() => ['btnReferral', 'btnFeedback'].map((id) => {
    const b = document.getElementById(id); const m = document.querySelector('.ss-phone-menu[data-for="' + id + '"]');
    return [!!b && b.offsetParent !== null && !b.classList.contains('ss-hdr-off'), !!m && m.classList.contains('on')];
  }));
  for (const [inHeader, inMenu] of await st()) expect(inHeader).not.toBe(inMenu);
  const hdr = await page.evaluate(() => { const h = document.querySelector('header, .header, #appHeader'); return h ? h.scrollWidth <= h.clientWidth + 1 : true; });
  expect(hdr).toBe(true);
  await page.setViewportSize({ width: 300, height: 740 });
  await page.waitForTimeout(400);
  for (const [inHeader, inMenu] of await st()) expect(inHeader).not.toBe(inMenu);
  expect(errors).toEqual([]);
});

test('phone: the guide line is thick enough to see on the small slide', async ({ page }) => {
  await openEditor(page);
  const w = await page.evaluate(() => {
    const r = new fabric.Rect({ left: 100, top: 100, width: 200, height: 100, fill: '#333' });
    canvas.add(r); canvas.setActiveObject(r);
    r.set({ left: canvas.width / 2 - 100 + 3 }); r.setCoords();
    window.ssSnap.pullNow(); window.ssSnap.move(r, {});
    const g = document.getElementById('guideV'); const k = canvas.upperCanvasEl.getBoundingClientRect().width / canvas.width;
    return { shown: getComputedStyle(g).display !== 'none', screen: g.getBoundingClientRect().width, snapped: Math.round(r.left + 100), mid: Math.round(canvas.width / 2), k };
  });
  expect(w.shown).toBe(true);
  expect(w.snapped).toBe(w.mid);
  expect(w.screen).toBeGreaterThanOrEqual(1.2);
});
