// v103: on a phone (DPR 3) the 960x540 canvas was drawn at 2880x1620 although it is shown ~0.35x — about 8x more pixels
// than the screen shows. The density now follows the on-screen size (1..2).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

test('phone canvas pixel density is capped', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await expect.poll(() => page.evaluate(() => canvas.lowerCanvasEl.width)).toBeLessThanOrEqual(1920);
  const r = await page.evaluate(() => ({ w: canvas.lowerCanvasEl.width, logical: canvas.getWidth(), dpr: fabric.devicePixelRatio }));
  expect(r.logical).toBe(960);
  expect(r.dpr).toBeGreaterThanOrEqual(1);
  expect(r.dpr).toBeLessThanOrEqual(2);
});
