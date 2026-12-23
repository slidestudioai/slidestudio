// v115: (1) a new text box follows the text while typing (it did not stay 400 px wide / 2 lines high);
// (2) a language switch translates ONLY the sample text the app put and the user did not touch.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('a new text box stays fitted to the text while typing', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(() => {
    addTextBox();
    const o = canvas.getActiveObject();
    o.isEditing = true;
    let t = '';
    for (const ch of 'Sarlavha Kiriting') { t += ch; o.text = t; o.initDimensions(); canvas.fire('text:changed', { target: o }); }
    o.isEditing = false;
    return { w: Math.round(o.width), h: Math.round(o.height), lines: o._textLines.length };
  });
  expect(r.lines).toBe(1);
  expect(r.w).toBeLessThan(300);
  expect(r.h).toBeLessThan(45);
});

test('language switch: only the untouched sample text is translated', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => SSI18n.set('uz'));
  const ids = await page.evaluate(() => {
    canvas.clear();
    const sample = new fabric.Textbox(ssPh('titleMain'), { left: 10, top: 10, width: 400 }); sample._ssPh = 'titleMain';
    const typed = new fabric.Textbox('Sarlavha Kiriting', { left: 10, top: 100, width: 400 });   // typed by hand
    const edited = new fabric.Textbox(ssPh('body'), { left: 10, top: 200, width: 400 }); edited._ssPh = 'body';
    canvas.add(sample, typed, edited);
    canvas.fire('text:changed', { target: edited });            // the user typed in it (same words stay)
    return canvas.getObjects().length;
  });
  expect(ids).toBe(3);
  await page.evaluate(() => SSI18n.set('en'));
  const t = await page.evaluate(() => canvas.getObjects().map((o) => o.text));
  expect(t).toEqual(['Enter title', 'Sarlavha Kiriting', 'Matn kiriting...']);
  // the flag is saved with the slide
  expect(await page.evaluate(() => canvas.getObjects()[0].toObject()._ssPh)).toBe('titleMain');
  await page.evaluate(() => SSI18n.set('uz'));
});
