// Android Chrome resets a canvas 2D context when the tab goes to the background (context lost / restored): the
// retina scale set once by fabric is gone and the slide is drawn in the top-left corner only (seen on a phone:
// the slide «squeezed» into ~57%, the rest dark). The editor must put the scale back by itself.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1.75, isMobile: true, hasTouch: true });

const corner = (page) => page.evaluate(() => {
  // a pixel near the bottom-right corner of the slide, in the backing store of the canvas
  const el = canvas.lowerCanvasEl, g = el.getContext('2d');
  const d = g.getImageData(el.width - 8, el.height - 8, 1, 1).data;
  return d[3];                                                          // 0 = nothing drawn there
});

test('after the context is reset (tab in the background), the slide is drawn over the whole canvas again', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => { canvas.setBackgroundColor('#ff0000', () => {}); canvas.renderAll(); });
  expect(await corner(page)).toBe(255);
  // what Chrome does to a restored 2D context: the state (the retina scale) is back to the identity
  await page.evaluate(() => {
    const g = canvas.getContext(); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.restore();
    g.setTransform(1, 0, 0, 1, 0, 0);
    canvas.contextTop.setTransform(1, 0, 0, 1, 0, 0);
    canvas.lowerCanvasEl.dispatchEvent(new Event('contextrestored'));
    canvas.renderAll();
  });
  await page.waitForTimeout(300);
  expect(await corner(page)).toBe(255);
  // and also without the event (older Chrome): the next render fixes it
  await page.evaluate(() => {
    const g = canvas.getContext(); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.restore();
    g.setTransform(1, 0, 0, 1, 0, 0); canvas.renderAll();
  });
  expect(await corner(page)).toBe(255);
  expect(errors).toEqual([]);
});

test('a thumbnail / screenshot of the main canvas does not shrink it (the slide went blank after #109)', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(async () => {
    canvas.setBackgroundColor('#ff0000', () => {}); canvas.renderAll();
    const w0 = canvas.lowerCanvasEl.width;
    canvas.toDataURL({ format: 'png', multiplier: 0.3 });              // fabric renders into another canvas meanwhile
    canvas.toDataURL({ format: 'jpeg', multiplier: 1 });
    canvas.renderAll();
    const el = canvas.lowerCanvasEl, g = el.getContext('2d');
    return { w0, w1: el.width, corner: g.getImageData(el.width - 8, el.height - 8, 1, 1).data[3] };
  });
  expect(r.w1).toBe(r.w0);
  expect(r.corner).toBe(255);
  expect(errors).toEqual([]);
});
