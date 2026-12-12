// «Ko'rib chiq / taklif qil» must not change the slides (js/61_review_guard.js), an AI rebuild of a slide must not
// drop its picture, and the slide number on a «several slides» picture sits above the slide, not on it.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.describe.configure({ mode: 'serial' });

async function login(page) {
  await page.evaluate(() => {
    supabaseToken = 'devtok'; currentUserEmail = 't@e2e.uz';
    window.ensureValidToken = async () => true;
    window.clientAiSearch = function (req) { socket.send(JSON.stringify({ type: 'search_result', id: req.id, results: [] })); };
    document.getElementById('aiModelSelect').value = 'fast';
    toggleAISidebar(true);
    window.__sent = [];
    const s0 = socket.send.bind(socket);
    socket.send = function (t) { try { window.__sent.push(JSON.parse(t)); } catch (e) {} return s0(t); };
  });
  await page.waitForFunction(() => socket && socket.readyState === 1);
}

async function ask(page, text) {
  await page.fill('#aiSidebarInput', text);
  await page.evaluate(() => sendSidebarAiPrompt());
  await page.waitForFunction(() => isAiStreaming, null, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => !isAiStreaming, null, { timeout: 60_000 });
  await page.waitForTimeout(900);
}
const lastTurn = (page) => page.evaluate(() => window.__sent.filter((p) => 'prompt' in p && !p.type).slice(-1)[0]);

// slide 1: a title + photo #7
async function deckWithPhoto(page) {
  await page.evaluate(async () => {
    const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300;
    const g = cv.getContext('2d'); g.fillStyle = '#16a34a'; g.fillRect(0, 0, 400, 300);
    const src = cv.toDataURL('image/png');
    slides[0] = { json: JSON.stringify({ background: '#ffffff', objects: [
      { type: 'image', src: src, left: 520, top: 140, width: 400, height: 300, scaleX: 0.9, scaleY: 0.9, imageNumber: 7 },
      { type: 'textbox', text: 'Shaxmat surati', left: 60, top: 50, width: 600, fontSize: 40 },
    ] }), thumb: '', imageNumbers: [7] };
    activeIndex = 0; _lastRenderedSlideIndex = -1;
    await loadSlideCanvasAsync(0);
    renderSidebar();
  });
}
const pics = (page) => page.evaluate(() => (JSON.parse(slides[0].json).objects || []).filter((o) => o.type === 'image').map((o) => o.imageNumber));
const title = (page) => page.evaluate(() => ((JSON.parse(slides[0].json).objects || []).find((o) => /text/i.test(o.type)) || {}).text);

test('the words decide: review / suggest vs. edit', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(() => [
    "Shu varoqlarni ko'rib chiq: xatolarni ayt, keyin tuzatishni taklif qil.",   // the old picker text — only a suggestion
    'dizaynni tekshir', 'посмотри слайд', 'review the slides', "rasm qilib ko'r", "3-varoqni ko'r va sarlavhani qizil qil",
    'tekshir va xatolarni tuzat', "Taklif qilgan tuzatishlaringni qo'lla. Rasmlarni o'chirma.", 'sarlavhani qizil qil', "3-slaydni o'zgartir", 'fix slide 2', 'salom',
  ].map((t) => SSReview.reviewOnly(t)));
  expect(r).toEqual([true, true, true, true, true, false, false, false, false, false, false, false]);
});

test('«ko\'rib chiq … taklif qil»: the slide does not change; «Tuzat» then applies it and keeps the photo', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  await deckWithPhoto(page);
  const before = await page.evaluate(() => slides[0].json);
  await ask(page, "Shu varoqni ko'rib chiq va tuzatishni taklif qil");
  const p = await lastTurn(page);
  expect(p.review_only).toBe(true);
  // the fake AI wrote a plan AND an edits block: the server cut the block, the slide is the same, nothing streamed
  expect(await page.evaluate(() => slides[0].json)).toBe(before);
  const msg = page.locator('#aiChatBody .ai-msg.bot').last();
  await expect(msg).toContainText('Sarlavhani kattalashtirish');
  await expect(msg).not.toContainText('replace_slide');
  await expect(msg).not.toContainText('subject 1');                    // a review does not search pictures (it costs)
  expect(await page.evaluate(() => activeIndex)).toBe(0);
  const bar = msg.locator('.ss-rv-bar');
  await expect(bar).toBeVisible();
  await page.screenshot({ path: 'test-results/v85-review-bar.png', clip: await page.locator('#aiSidebar').boundingBox() });
  await bar.locator('.ss-rv-apply').click();                          // «✅ Tuzat» -> a normal edit turn
  await page.waitForFunction(() => isAiStreaming, null, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => !isAiStreaming, null, { timeout: 60_000 });
  await page.waitForTimeout(900);
  expect((await lastTurn(page)).review_only).toBeUndefined();
  expect(await title(page)).toBe('Sarlavha 1');                       // the AI version is in
  expect(await pics(page)).toContain(7);                              // …and the photo it forgot is kept
  expect(errors).toEqual([]);
});

test('edits that still reach the browser in a review are held behind «Tuzatishlarni qo\'llash»', async ({ page }) => {
  const errors = await openEditor(page);
  await deckWithPhoto(page);
  const before = await page.evaluate(() => slides[0].json);
  await page.evaluate(async () => {
    SSReview.begin(true, "ko'rib chiq");
    isAiStreaming = true;
    currentBotMsgId = appendAiChatMessage('bot', '1. Sarlavhani tuzatish taklifi');
    await executeAiCommands({ actions: [{ action: 'replace_slide', slide: 1, background: '#ffffff',
      elements: [{ type: 'text', text: 'Yangi sarlavha', left: 60, top: 50, width: 600, height: 52, fontSize: 40 }] }] });
    isAiStreaming = false;
  });
  expect(await page.evaluate(() => slides[0].json)).toBe(before);
  const bar = page.locator('#aiChatBody .ss-rv-bar').last();
  await expect(bar).toContainText(/Varoqlar hali o'zgarmadi|not changed yet/);
  await bar.locator('.ss-rv-apply').click();
  await expect(bar).toHaveClass(/done/);
  expect(await title(page)).toBe('Yangi sarlavha');
  expect(await pics(page)).toEqual([7]);
  expect(errors).toEqual([]);
});

test('a normal edit is applied at once and still keeps the photo', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  await deckWithPhoto(page);
  await ask(page, 'sarlavhani qizil qil');
  expect((await lastTurn(page)).review_only).toBeUndefined();
  expect(await title(page)).toBe('Sarlavha 1');
  expect(await pics(page)).toEqual([7]);
  await expect(page.locator('#aiChatBody .ss-rv-bar')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('several slides in one picture: the number is in a band above each slide', async ({ page }) => {
  await openEditor(page);
  const px = await page.evaluate(async () => {
    while (slides.length < 4) slides.push({ json: JSON.stringify({ objects: [], background: '#ffffff' }) });
    const url = await SSVision.renderSheet([1, 2, 3, 4]);
    const im = await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = url; });
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    // 2x2 grid, cell 960*k x 540*k: the top-left corner of slide 1 (just under the band) is the slide's white
    const k = Math.min(1600 / (2 * 960), 1600 / (2 * 540)), ch = Math.round(540 * k), fs = Math.max(16, Math.round(ch * 0.075));
    const band = Math.round(fs * 1.5);
    const at = (x, y) => Array.from(g.getImageData(x, y, 1, 1).data).slice(0, 3);
    return { band: at(12, 6 + band / 2), slide: at(12, 6 + band + 4) };
  });
  expect(px.band.every((v) => v < 60)).toBe(true);                    // dark label band
  expect(px.slide.every((v) => v > 230)).toBe(true);                  // the slide itself is untouched
});

test('chosen slides look like attached pictures: cards with ×, «＋», the limit, the slide menu, sent thumbnails', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  await page.evaluate(() => {
    while (slides.length < 3) slides.push({ json: JSON.stringify({ objects: [{ type: 'textbox', text: 'S' + (slides.length + 1), left: 80, top: 80, width: 600, fontSize: 48 }], background: '#e0f2fe' }) });
    renderSidebar();
  });
  const bar = page.locator('#ssSlidePreviews');
  await expect(bar).toBeHidden();
  await page.click('#eyeBtnSidebar');                                  // one tap: the slide on screen
  await expect(bar.locator('.ss-sp-card')).toHaveCount(1);
  await expect(bar.locator('.ss-sp-info')).toContainText('1/40');
  // the slide list menu «AIga ko'rsatish» adds slide 3
  await page.locator('#sidebar .slide-item').nth(2).click({ button: 'right' });
  await page.locator('#ssCtxShowAi').click();
  await expect(bar.locator('.ss-sp-card')).toHaveCount(2);
  await expect(bar.locator('.ss-sp-num')).toHaveText(['1', '3']);
  await expect(bar.locator('.ss-sp-card img').first()).toHaveAttribute('src', /^data:image\//);
  await page.screenshot({ path: 'test-results/v85-slide-cards.png', clip: await page.locator('#aiSidebar').boundingBox() });
  // × removes one card
  await bar.locator('.ss-sp-card').first().locator('.ss-sp-x').click();
  await expect(bar.locator('.ss-sp-num')).toHaveText(['3']);
  // sending: slide 3 goes as a picture, the cards clear, a thumbnail stays under the message
  await ask(page, 'dizayn qanday?');
  const p = await lastTurn(page);
  expect((p.vision || []).map((v) => v.key)).toEqual(['slide:3']);
  await expect(bar).toBeHidden();
  await expect(page.locator('#aiChatBody .ai-msg.user').last().locator('.ss-sent-slides img')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a picture the AI swapped on purpose is not brought back', async ({ page }) => {
  const errors = await openEditor(page);
  await deckWithPhoto(page);
  await page.evaluate(async () => {
    SSReview.begin(false, 'rasmni boshqasiga almashtir');
    const cv = document.createElement('canvas'); cv.width = 40; cv.height = 30;
    cv.getContext('2d').fillRect(0, 0, 40, 30);
    await executeAiCommands({ actions: [{ action: 'replace_slide', slide: 1, background: '#ffffff', elements: [
      { type: 'image', src: cv.toDataURL('image/png'), left: 520, top: 140, width: 360, height: 270 },
      { type: 'text', text: 'Yangi', left: 60, top: 50, width: 400, height: 52, fontSize: 40 }] }] });
  });
  const n = await page.evaluate(() => (JSON.parse(slides[0].json).objects || []).filter((o) => o.type === 'image').length);
  expect(n).toBe(1);
  expect(await pics(page)).not.toContain(7);
  expect(errors).toEqual([]);
});

test('«✅ Tuzat» may delete a picture only when the AI plan says so', async ({ page }) => {
  const errors = await openEditor(page);
  await deckWithPhoto(page);
  const flags = await page.evaluate(() => [
    SSReview.picDeletePlan('3. Mos kelmagan rasmni olib tashlash'), SSReview.picDeletePlan("2. Rasmni o'ngga surish"),
    SSReview.picDeletePlan("Rasmlarni o'chirma")]);
  expect(flags).toEqual([true, false, false]);
  // a held edit from a plan that removes the photo: applied as the plan says, the photo is NOT brought back
  await page.evaluate(async () => {
    SSReview.begin(true, "ko'rib chiq");
    isAiStreaming = true;
    currentBotMsgId = appendAiChatMessage('bot', '1. Mos kelmagan rasmni olib tashlash');
    await executeAiCommands({ actions: [{ action: 'replace_slide', slide: 1, background: '#ffffff',
      elements: [{ type: 'text', text: 'Rasmsiz', left: 60, top: 50, width: 600, height: 52, fontSize: 40 }] }] });
    isAiStreaming = false;
  });
  const bar = page.locator('#aiChatBody .ss-rv-bar').last();
  await bar.locator('.ss-rv-apply').click();
  await expect(bar).toHaveClass(/done/);
  expect(await title(page)).toBe('Rasmsiz');
  expect(await pics(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('«3-varoqni ko\'rib chiq» without the button: words alone send no slide picture (v97: not bot-like)', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  await page.evaluate(() => {
    while (slides.length < 3) slides.push({ json: JSON.stringify({ objects: [{ type: 'textbox', text: 'S' + (slides.length + 1), left: 80, top: 80, width: 600, fontSize: 48 }], background: '#e0f2fe' }) });
    renderSidebar();
  });
  await ask(page, "3-varoqni ko'rib chiq");
  expect(((await lastTurn(page)).vision || []).filter((v) => /^(slide|sheet):/.test(v.key))).toEqual([]);
  await expect(page.locator('#aiChatBody .ai-msg.user').last().locator('.ss-sent-slides img')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the picture model fails: the AI did not see the slide, so it may not change it', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  await deckWithPhoto(page);
  await page.evaluate(async () => {                                    // a slide the picture model never saw (no cached note)
    const p = JSON.parse(slides[0].json); p.objects[1].text = 'Yangi ' + Date.now(); slides[0].json = JSON.stringify(p);
    _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
  });
  const before = await page.evaluate(() => { saveCurrentSlideState(); return slides[0].json; });
  await page.click('#eyeBtnSidebar');                                  // 👁: the user shows the slide
  await ask(page, "1-varoqni ko'r vision-xato va sarlavhani o'zgartir");
  const p = await lastTurn(page);
  expect(p.vision_ask).toBe(true);
  expect(p.review_only).toBeUndefined();                              // an edit request…
  expect(await page.evaluate(() => slides[0].json)).toBe(before);     // …but without eyes nothing is changed
  await expect(page.locator('#aiChatBody .ai-msg.bot').last()).not.toContainText('replace_slide');
  expect(errors).toEqual([]);
});

test('rebuild first, new picture in a later action: only the new picture stays (the old one is not brought back)', async ({ page }) => {
  const errors = await openEditor(page);
  await deckWithPhoto(page);
  await page.evaluate(async () => {
    SSReview.begin(false, 'rasmni yangisiga almashtir');
    isAiStreaming = true;                                              // the answer is still coming
    await executeAiCommands({ actions: [{ action: 'replace_slide', slide: 1, background: '#ffffff',
      elements: [{ type: 'text', text: 'Yangi', left: 60, top: 50, width: 400, height: 52, fontSize: 40 }] }] });
    const cv = document.createElement('canvas'); cv.width = 40; cv.height = 30; cv.getContext('2d').fillRect(0, 0, 40, 30);
    await executeAiCommands({ actions: [{ action: 'place_image_url', slide: 1, url: cv.toDataURL('image/png'), left: 520, top: 140, width: 360, height: 270 }] });
    isAiStreaming = false;
    await new Promise((r) => setTimeout(r, 1200));
  });
  const imgs = await page.evaluate(() => { saveCurrentSlideState(); return (JSON.parse(slides[0].json).objects || []).filter((o) => o.type === 'image').length; });
  expect(imgs).toBe(1);
  expect(await pics(page)).not.toContain(7);
  expect(errors).toEqual([]);
});

test('rebuild without any picture during an answer: the photo comes back when the answer ends', async ({ page }) => {
  const errors = await openEditor(page);
  await deckWithPhoto(page);
  await page.evaluate(async () => {
    SSReview.begin(false, 'sarlavhani kattalashtir');
    isAiStreaming = true;
    await executeAiCommands({ actions: [{ action: 'replace_slide', slide: 1, background: '#ffffff',
      elements: [{ type: 'text', text: 'Katta', left: 60, top: 50, width: 400, height: 52, fontSize: 48 }] }] });
    isAiStreaming = false;
    await new Promise((r) => setTimeout(r, 1200));
  });
  expect(await pics(page)).toEqual([7]);
  expect(errors).toEqual([]);
});

test('v99: a design request typed fast is an edit, not «only look»; a question is still held', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(() => [
    'salom huddi manshu slydga hechqayrni ozgartrmasdsn profisnal dizyn qilb ber',
    'chiroyli qilib ber',
    "dizaynni ko'rib chiq",
    'dizayn qanday?',
  ].map((t) => [SSReview.editIntent(t), SSReview.reviewOnly(t)]));
  expect(r).toEqual([[true, false], [true, false], [false, true], [false, false]]);
  // the AI looked on its own: an edit request is applied, a plain question is held behind «Tuzat»
  const held = await page.evaluate(() => {
    const out = [];
    for (const t of ['profisnal dizyn qilb ber', 'yaxshimi?', 'salom']) {
      SSReview.begin(false, t); SSReview.lookedNow(); out.push(SSReview._state().on);
    }
    SSReview.begin(false, '');
    return out;
  });
  expect(held).toEqual([false, true, false]);
  expect(errors).toEqual([]);
});
