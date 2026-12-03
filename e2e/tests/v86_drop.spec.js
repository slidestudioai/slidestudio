// Dropping a picture file: on the slide -> one picture on the slide; on the AI panel -> attached for the AI only.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

async function dropPng(page, selector) {
  await page.evaluate(async (sel) => {
    const cv = document.createElement('canvas'); cv.width = 300; cv.height = 200;
    const g = cv.getContext('2d'); g.fillStyle = '#16a34a'; g.fillRect(0, 0, 300, 200);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const file = new File([blob], 'drop.png', { type: 'image/png' });
    const dt = new DataTransfer(); dt.items.add(file);
    const el = document.querySelector(sel); const r = el.getBoundingClientRect();
    const opt = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    el.dispatchEvent(new DragEvent('dragenter', opt));
    el.dispatchEvent(new DragEvent('dragover', opt));
    el.dispatchEvent(new DragEvent('drop', opt));
  }, selector);
  await page.waitForTimeout(2500);
}
const count = (page) => page.evaluate(() => ({
  onSlide: canvas.getObjects().filter((o) => o.type === 'image').length,
  forAi: uploadedImagesStore.filter((i) => i.type === 'ai').length,
  pending: pendingImagesStore.length,
}));

test('a picture file dropped on the slide lands on the slide once', async ({ page }) => {
  const errors = await openEditor(page);
  await dropPng(page, '#canvasWrapper');
  expect(await count(page)).toEqual({ onSlide: 1, forAi: 0, pending: 0 });
  expect(errors).toEqual([]);
});

test('a picture file dropped on the AI panel is attached for the AI only', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => toggleAISidebar(true));
  await page.waitForTimeout(500);
  await dropPng(page, '#aiSidebar .ai-sidebar-footer');
  expect(await count(page)).toEqual({ onSlide: 0, forAi: 1, pending: 0 });
  expect(errors).toEqual([]);
});

test('a picture file dropped on another slide in the list goes to that slide', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => { addSlide('title_body'); renderSidebar(); });
  await page.waitForTimeout(800);
  await page.evaluate(() => switchSlide(0));
  await page.waitForTimeout(800);
  await page.evaluate(() => { document.querySelectorAll('#sidebar .slide-item')[1].id = 'ssDropT'; });
  await dropPng(page, '#ssDropT');
  const r = await page.evaluate(() => ({ active: activeIndex,
    imgs: slides.map((s, i) => i === activeIndex ? canvas.getObjects().filter((o) => o.type === 'image').length
      : (JSON.parse(s.json || '{}').objects || []).filter((o) => o.type === 'image').length) }));
  expect(r).toEqual({ active: 1, imgs: [0, 1] });
  expect(errors).toEqual([]);
});

test('a picture sent to the AI earlier is still known in the next message («endi shuni qo\'y»)', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => {
    supabaseToken = 'devtok'; currentUserEmail = 't@e2e.uz';
    window.ensureValidToken = async () => true;
    window.clientAiSearch = function (req) { socket.send(JSON.stringify({ type: 'search_result', id: req.id, results: [] })); };
    toggleAISidebar(true);
    window.__sent = [];
    const s0 = socket.send.bind(socket);
    socket.send = function (t) { try { window.__sent.push(JSON.parse(t)); } catch (e) {} return s0(t); };
  });
  await page.waitForFunction(() => socket && socket.readyState === 1);
  const num = await page.evaluate(async () => {
    const cv = document.createElement('canvas'); cv.width = 200; cv.height = 150;
    cv.getContext('2d').fillRect(0, 0, 200, 150);
    await addImageToAiContext(cv.toDataURL('image/png'));
    return globalImageCounter;
  });
  const ask = async (text) => {
    await page.fill('#aiSidebarInput', text);
    await page.evaluate(() => sendSidebarAiPrompt());
    await page.waitForFunction(() => isAiStreaming, null, { timeout: 5000 }).catch(() => {});
    await page.waitForFunction(() => !isAiStreaming, null, { timeout: 60_000 });
    await page.waitForTimeout(600);
    const p = await page.evaluate(() => window.__sent.filter((x) => 'prompt' in x && !x.type).slice(-1)[0]);
    return JSON.parse(p.deck_state).slide_images_pending.filter((x) => x.number === num);
  };
  expect(await ask('bu nima?')).toHaveLength(1);
  await expect(page.locator('#aiChatBody .ai-msg.user').last().locator('.chat-img-num')).toHaveText('#' + num);
  const second = await ask("endi shuni qo'y");
  expect(second).toHaveLength(1);
  expect(second[0].attached_earlier).toBe(true);
  expect(errors).toEqual([]);
});
