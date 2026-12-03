// Picture actions on slides whose objects have no _oid (decks made by the Telegram bot, imports, older drafts).
// Before: «_oid === found._oid» was undefined === undefined -> the FIRST object (the big background card) was resized /
// moved («the slide squeezed into a corner»), and «delete / move picture #7» removed EVERY object of the slide.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

async function botDeck(page) {
  await page.evaluate(async () => {
    const mk = (c) => { const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 400, 300); return cv.toDataURL('image/png'); };
    slides.length = 0;
    slides.push({ json: JSON.stringify({ background: '#ffffff', objects: [
      { type: 'rect', left: 40, top: 40, width: 880, height: 460, fill: '#f1f5f9' },
      { type: 'image', src: mk('#16a34a'), left: 520, top: 140, width: 400, height: 300, scaleX: 0.9, scaleY: 0.9, imageNumber: 7 },
      { type: 'textbox', text: 'Sarlavha', left: 72, top: 64, width: 400, fontSize: 40 }] }), thumb: '', imageNumbers: [7] });
    slides.push({ json: JSON.stringify({ background: '#ffffff', objects: [
      { type: 'rect', left: 40, top: 40, width: 880, height: 460, fill: '#fee2e2' },
      { type: 'textbox', text: 'Ikkinchi', left: 72, top: 64, width: 400, fontSize: 40 }] }), thumb: '', imageNumbers: [] });
    // the deck is opened on slide 2: slide 1 keeps its JSON exactly as the bot wrote it
    activeIndex = 1; _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(1); renderSidebar();
  });
}
const run = (page, a) => page.evaluate(async (a) => {
  await executeAiCommands({ actions: [a] });
  await new Promise((r) => setTimeout(r, 500));
  saveCurrentSlideState();
  return slides.map((s) => (JSON.parse(s.json).objects || []).map((o) =>
    [o.type, o.imageNumber != null ? o.imageNumber : null, Math.round(o.left), Math.round(o.top),
      Math.round((o.width || 0) * (o.scaleX || 1)), Math.round((o.height || 0) * (o.scaleY || 1))]));
}, a);

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test('resize / move picture #7: the picture changes, the background card stays', async ({ page }) => {
  const errors = await openEditor(page);
  await botDeck(page);
  let d = await run(page, { action: 'resize_image', image_number: 7, width: 300, height: 200 });
  expect(d[0][0]).toEqual(['rect', null, 40, 40, 880, 460]);
  expect(d[0][1].slice(4)).toEqual([300, 200]);
  d = await run(page, { action: 'move_image', image_number: 7, left: 600, top: 300 });
  expect(d[0][0]).toEqual(['rect', null, 40, 40, 880, 460]);
  expect(d[0][1].slice(2, 4)).toEqual([600, 300]);
  expect(errors).toEqual([]);
});

test('delete picture #7 removes only the picture; moving it to slide 2 keeps slide 1', async ({ page }) => {
  const errors = await openEditor(page);
  await botDeck(page);
  let d = await run(page, { action: 'delete_image', image_number: 7 });
  expect(d[0].map((o) => o[0])).toEqual(['rect', 'textbox']);
  await botDeck(page);
  d = await run(page, { action: 'move_image_to_slide', image_number: 7, to_slide: 2 });
  expect(d[0].map((o) => o[0])).toEqual(['rect', 'textbox']);
  expect(d[1].some((o) => o[0] === 'image' && o[1] === 7)).toBe(true);
  expect(errors).toEqual([]);
});

test('update_object without an id changes nothing (before: the first object without an _oid)', async ({ page }) => {
  const errors = await openEditor(page);
  await botDeck(page);
  const before = await page.evaluate(() => slides[0].json);
  await run(page, { action: 'update_object', props: { scaleX: 0.3, scaleY: 0.3 } });
  expect(await page.evaluate(() => slides[0].json)).toBe(before);
  expect(errors).toEqual([]);
});
