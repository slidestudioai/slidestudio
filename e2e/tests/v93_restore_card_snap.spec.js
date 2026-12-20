// v93: the restore question is a card inside the loaded editor (not a full-screen window over a half-loaded page);
// the magnet pulls each line once per drag (it lets go when dragged past) and resizing snaps a side to a line.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('restore card: the editor is ready behind it, «Ochish» puts the old deck in place', async ({ page }) => {
  const errors = await openEditor(page);
  const rec = { v: 2, title: 'Eski', activeIndex: 0, savedAt: Date.now() - 86400000, slides: [1, 2, 3].map((i) => ({
    json: JSON.stringify({ background: '#fff', objects: [{ type: 'textbox', text: 'Eski ' + i, left: 60, top: 60, width: 500, fontSize: 40 }] }),
    thumb: '', imageNumbers: [] })) };
  const p = page.evaluate((r) => window.ssAskRestore(r), rec);
  const card = page.locator('.ss-restore-ask');
  await expect(card).toBeVisible();
  expect(await card.evaluate((el) => el.parentElement.id)).toBe('canvasWrapper');      // inside the page
  expect(await page.evaluate(() => slides.length)).toBeGreaterThan(0);                  // the editor is there
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/v93-restore-card.png' });
  await card.locator('.ss-ra-open').click();
  expect(await p).toBe(true);
  await page.evaluate((r) => window.ssOpenSavedDeck(r), rec);
  expect(await page.evaluate(() => slides.length)).toBe(3);
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('magnet: pulls to the edge within the threshold, lets go beyond it, pulls again when brought back', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(() => {
    canvas.getObjects().slice().forEach((x) => canvas.remove(x));   // v104: other objects are guides too — only the slide edges here
    const o = new fabric.Rect({ left: 5, top: 200, width: 100, height: 80, fill: '#f00' });
    canvas.add(o);
    ssSnap.reset();
    ssSnap.move(o, {});                 // 5 px from the left edge -> snapped to 0
    const a = Math.round(o.left);
    o.set({ left: -20 }); ssSnap.move(o, {});   // pushed 20 px past the edge -> released, stays at -20
    const b = Math.round(o.left);
    o.set({ left: 4 }); ssSnap.move(o, {});     // v105: back near the edge in the same drag -> pulled again
    const c = Math.round(o.left);
    ssSnap.reset();                              // a new drag
    o.set({ left: 4 }); ssSnap.move(o, {});
    const d = Math.round(o.left);
    o.set({ left: 4 }); ssSnap.reset(); ssSnap.move(o, { altKey: true });   // Alt = no magnet
    const e = Math.round(o.left);
    return { a, b, c, d, e };
  });
  expect(r).toEqual({ a: 0, b: -20, c: 0, d: 0, e: 4 });
  expect(errors).toEqual([]);
});

test('magnet while resizing: the dragged right side lands on the slide edge', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(() => {
    const W = canvas.getWidth();
    const o = new fabric.Rect({ left: 100, top: 100, width: 100, height: 100, fill: '#00f', scaleX: 1, scaleY: 1 });
    canvas.add(o);
    ssSnap.reset();
    o.set({ scaleX: (W - 100 - 5) / 100 });       // the right side is 5 px before the edge
    ssSnap.scale({ target: o, e: {}, transform: { corner: 'mr', originX: 'left', originY: 'top', original: { scaleX: 1, scaleY: 1 } } });
    o.setCoords();
    const br = o.getBoundingRect(true);
    return { right: Math.round(br.left + br.width), left: Math.round(br.left), W };
  });
  expect(r.right).toBe(r.W);
  expect(r.left).toBe(100);
  expect(errors).toEqual([]);
});
