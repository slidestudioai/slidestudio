// v91: «5 ta varoq qilib» = 5 in total; a picture already on a slide can be placed on other slides; after the AI looks
// at the slides on its own, its edits wait for «✅ Tuzat» unless the user asked for a change; the agent log rows.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

const card = (t) => ({ json: JSON.stringify({ background: '#0f172a', objects: [{ type: 'textbox', text: t, left: 60, top: 40, width: 600, fontSize: 36 }] }), thumb: '', imageNumbers: [] });

test('slide count: «5 ta varoq qilib» on a 2-slide deck means 5 in total, «yana 5 ta qo\'sh» means 7', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate((cards) => {
    slides = cards; activeIndex = 0;
    const total = SlideGuard.beforeSend('uni nusxlab hamma varoqqa qoyb ber 5ta varoq qilib', false);
    const more = SlideGuard.beforeSend("yana 5 ta varoq qo'sh", false);
    const fewer = SlideGuard.beforeSend('2 ta varoqdagi matnni qisqartir', false);
    return { total, more, fewer };
  }, [card('Bir'), card('Ikki')]);
  expect(r.total).toContain('JAMI 5 ta');
  expect(r.more).toContain('JAMI 7 ta');
  expect(r.fewer).toBe('');
  expect(errors).toEqual([]);
});

test('place_image with the number of a picture already on a slide puts a copy on the other slides', async ({ page }) => {
  const errors = await openEditor(page);
  const res = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 80; c.height = 60;
    const g = c.getContext('2d'); g.fillStyle = '#16a34a'; g.fillRect(0, 0, 80, 60);
    const src = c.toDataURL('image/png');
    slides = [0, 1, 2].map(() => ({ json: JSON.stringify({ background: '#ffffff', objects: [] }), thumb: '', imageNumbers: [] }));
    const p = JSON.parse(slides[0].json);
    p.objects.push({ type: 'image', src, left: 100, top: 100, width: 80, height: 60, scaleX: 1, scaleY: 1, imageNumber: 2, _oid: 900 });
    slides[0].json = JSON.stringify(p); slides[0].imageNumbers = [2];
    activeIndex = 0; _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
    pendingImagesStore = [];
    await executeAiCommands({ actions: [
      { action: 'place_image', slide: 2, image_number: 2, left: 500, top: 200, width: 300, height: 200 },
      { action: 'place_image', slide: 3, image_number: 2, left: 500, top: 200, width: 300, height: 200 },
    ] });
    try { saveCurrentSlideState(); } catch (e) {}
    const pics = (i) => (JSON.parse(slides[i].json).objects || []).filter((o) => o.type === 'image');
    return { s1: pics(0).length, s2: pics(1).length, s3: pics(2).length, n1: pics(0)[0] && pics(0)[0].imageNumber };
  });
  expect(res).toEqual({ s1: 1, s2: 1, s3: 1, n1: 2 });        // the original stays where it was, with its number
  expect(errors).toEqual([]);
});

test('the AI looked at the slides on its own and the user asked nothing to change: edits wait for «✅ Tuzat»', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(async () => {
    const before = slides.length;
    SSReview.begin(false, '3-rasm nima haqida');
    SSReview.lookedNow();                                       // what 60_vision.js does on vision_request / vision_start
    await executeAiCommands({ actions: [{ action: 'insert_slide', after: 1, title: 'X' }] });
    const held = SSReview._state().list.length;
    const asked = SSReview.editIntent('2-varoqdagi rasmni kattalashtir');
    const looked = SSReview.editIntent('3-rasm nima haqida');
    return { held, same: slides.length === before, asked, looked };
  });
  expect(r).toEqual({ held: 1, same: true, asked: true, looked: false });
  expect(errors).toEqual([]);
});

test('agent log: a step row is shown and updated in the AI message', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => {
    currentBotMsgId = appendAiChatMessage('bot', '💭 ...');
    AiSearchUI.step('vision', "👁 Ko'ryapman: varoq 1-4…", 'run');
  });
  const row = page.locator('.ai-search-row.ss-step');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Ko'ryapman");
  await page.evaluate(() => AiSearchUI.step('vision', "👁 Ko'rdim: 1 ta rasm", 'ok'));
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Ko'rdim");
  await expect(row).toHaveClass(/ok/);
  expect(errors).toEqual([]);
});
