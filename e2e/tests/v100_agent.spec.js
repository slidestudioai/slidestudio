// v100: the AI works like an agent — pictures fill their box without stretching (cover / contain), no «Tuzat» bar,
// and after a build the AI checks the finished slides once by itself (js/62_auto_check.js).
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
  await page.waitForTimeout(600);
}

const turns = (page) => page.evaluate(() => window.__sent.filter((p) => 'prompt' in p && !p.type));
const wide = (page) => page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = 800; cv.height = 200;          // 4:1 picture
  const g = cv.getContext('2d'); g.fillStyle = '#0ea5e9'; g.fillRect(0, 0, 800, 200);
  return cv.toDataURL('image/png');
});

test('a picture fills its box without stretching: cover crops the edges, contain keeps it whole and centred', async ({ page }) => {
  const errors = await openEditor(page);
  const src = await wide(page);
  const boxes = await page.evaluate(async (src) => {
    await executeAiCommands({ actions: [{ action: 'replace_slide', slide: 1, background: '#ffffff', elements: [
      { type: 'image', src, left: 100, top: 100, width: 300, height: 300, focus: 'left' },
      { type: 'image', src, left: 500, top: 100, width: 300, height: 300, fit: 'contain' },
    ] }] });
    await new Promise((r) => setTimeout(r, 800));
    return canvas.getObjects().filter((o) => o.type === 'image').map((o) => ({
      sx: o.scaleX, sy: o.scaleY, w: o.width * o.scaleX, h: o.height * o.scaleY, cropX: o.cropX || 0, left: o.left, top: o.top }));
  }, src);
  expect(boxes.length).toBe(2);
  const [cover, contain] = boxes;
  expect(Math.abs(cover.sx - cover.sy)).toBeLessThan(1e-6);              // same scale both ways = not stretched
  expect(Math.round(cover.w)).toBe(300);
  expect(Math.round(cover.h)).toBe(300);
  expect(cover.cropX).toBeGreaterThan(0);                                // edges cropped…
  expect(cover.cropX).toBeLessThan(100);                                 // …near the left (focus:left), centre would be 300
  expect(Math.abs(contain.sx - contain.sy)).toBeLessThan(1e-6);
  expect(Math.round(contain.w)).toBe(300);
  expect(Math.round(contain.h)).toBe(75);                                // the whole 4:1 picture…
  expect(contain.top).toBeCloseTo(100 + 112.5, 1);                      // …centred in the 300x300 box
  expect(errors).toEqual([]);
});

test('no «Tuzatishlarni qo\'llash» bar: an edit after the AI looked is applied at once', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  await page.evaluate(() => { SSReview.begin(false, 'profisnal dizyn qilb ber'); SSReview.lookedNow(); });
  expect(await page.evaluate(() => SSReview._state().on)).toBe(false);
  await ask(page, 'yaxshimi? 1 ta slayd');
  await expect(page.locator('#aiChatBody .ss-rv-bar')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(slides[0].json).objects.some((o) => o.text === 'Sarlavha 1'))).toBe(true);
  expect(errors).toEqual([]);
});

test('after a build the AI checks the finished slides once (pictures of the slides) and fixes what is wrong', async ({ page }) => {
  const errors = await openEditor(page, '/', { autoCheck: true });
  await login(page);
  await ask(page, '3 ta slayd yasa');
  // the check starts by itself once the slides are on screen
  await page.waitForFunction(() => window.__sent.some((p) => p.auto_check), null, { timeout: 30_000 });
  await page.waitForFunction(() => !isAiStreaming && !isAiApplyingCommands, null, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const all = await turns(page);
  const checks = all.filter((p) => p.auto_check);
  expect(checks.length).toBe(1);                                         // once — a check never starts another
  expect(checks[0].review_only).toBeUndefined();                          // it may edit
  expect((checks[0].vision || []).map((v) => v.key)).toEqual(['sheet:1.2.3']);
  expect(await page.evaluate(() => JSON.parse(slides[1].json).objects.some((o) => o.text === 'Tuzatilgan 2'))).toBe(true);
  // a small edit afterwards (1 slide) starts no check
  await ask(page, '1 ta slayd');
  await page.waitForTimeout(4500);
  expect((await turns(page)).filter((p) => p.auto_check).length).toBe(1);
  expect(errors).toEqual([]);
});
