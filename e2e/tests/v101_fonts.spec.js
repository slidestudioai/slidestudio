// v101: phones have no Arial / Times New Roman / Courier New / Georgia. Text then used a wider font, lines wrapped
// differently and text boxes ran over each other. js/fonts/metric.css gives these names fonts with the SAME letter
// widths (Arimo, Tinos, Cousine, Gelasio), so a slide wraps the same way on every device.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test('metric-compatible fonts load and measure like the real fonts', async ({ page }) => {
  const fontReqs = [];
  page.on('response', (r) => { if (r.url().includes('/js/fonts/')) fontReqs.push(r.status()); });
  await openEditor(page);
  await page.waitForFunction(() => document.fonts.check('16px "Times New Roman"') && document.fonts.check('16px "Arial"'), null, { timeout: 15000 });
  const r = await page.evaluate(async () => {
    await document.fonts.ready;
    const faces = [...document.fonts].filter((f) => ['Arial', 'Times New Roman'].includes(f.family.replace(/"/g, '')));
    const ctx = document.createElement('canvas').getContext('2d');
    const w = (f) => { ctx.font = f; return ctx.measureText("O'zbekiston tarixi — Amir Temur davri va Xulosa").width; };
    // Liberation fonts on this Linux have the same metrics as Times New Roman / Arial
    return {
      loaded: faces.filter((f) => f.status === 'loaded').length,
      serif: [w('32px "Times New Roman"'), w('32px "Liberation Serif"')],
      sans: [w('bold 32px "Arial"'), w('bold 32px "Liberation Sans"')],
    };
  });
  expect(r.loaded).toBeGreaterThan(0);
  expect(Math.abs(r.serif[0] - r.serif[1])).toBeLessThan(1);
  expect(Math.abs(r.sans[0] - r.sans[1])).toBeLessThan(1);
  expect(fontReqs.length).toBeGreaterThan(0);
  expect(fontReqs.every((s) => s === 200 || s === 304)).toBe(true);
});
