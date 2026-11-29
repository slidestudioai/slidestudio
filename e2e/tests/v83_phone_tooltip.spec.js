// v83: on a phone the «#1-rasm | 400×400 | slide 1» hover label stayed stuck in the top-left corner after a tap.
const { test, expect, devices } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ ...devices['Pixel 7'] });

test('tapping an image on a phone does not leave the hover label on screen', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = c.height = 200;
    const g = c.getContext('2d'); g.fillStyle = '#5b3df0'; g.fillRect(0, 0, 200, 200);
    await new Promise((res) => fabric.Image.fromURL(c.toDataURL(), (img) => {
      img.set({ left: 300, top: 150, imageNumber: 1 }); canvas.add(img); canvas.requestRenderAll(); res();
    }));
  });
  const box = await page.evaluate(() => {
    const o = canvas.getObjects().find((x) => x.imageNumber === 1), r = canvas.upperCanvasEl.getBoundingClientRect();
    const p = fabric.util.transformPoint({ x: o.left + 50, y: o.top + 50 }, canvas.viewportTransform);
    return { x: r.left + p.x * r.width / canvas.getWidth(), y: r.top + p.y * r.height / canvas.getHeight() };
  });
  await page.touchscreen.tap(box.x, box.y);
  // Android Chrome follows a tap with a compatibility «mousemove» at the same point — that is what showed the label
  await page.evaluate(({ x, y }) => {
    canvas.upperCanvasEl.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true }));
  }, box);
  await page.waitForTimeout(400);
  expect(await page.$eval('#imageHoverTooltip', (t) => getComputedStyle(t).display)).toBe('none');
});
