// v103: phone touch bugs. fabric.js does not listen to `touchcancel`, so a cancelled touch left it «still pressed»:
// the guide line stayed, the object was held and the next finger was ignored. Two fingers selected the object under the
// first finger and scaled it (also right after Undo) instead of zooming the slide.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

async function touch(page) {
  const cdp = await page.context().newCDPSession(page);
  const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p) => ({ x: p[0], y: p[1], id: p[2] })) });
  const sleep = (ms) => page.waitForTimeout(ms);
  return {
    async drag(a, b, id, cancel) {
      await T('touchStart', [[a[0], a[1], id]]); await sleep(30);
      for (let i = 1; i <= 8; i++) { await T('touchMove', [[a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8, id]]); await sleep(16); }
      if (cancel) await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      else await T('touchEnd', []);
      await sleep(80);
    },
    async tap(p, id) { await T('touchStart', [[p[0], p[1], id]]); await sleep(40); await T('touchEnd', []); await sleep(120); },
    async pinch(c, d0, d1) {
      await T('touchStart', [[c[0] - d0, c[1], 1]]); await sleep(40);
      await T('touchStart', [[c[0] - d0, c[1], 1], [c[0] + d0, c[1], 2]]); await sleep(30);
      for (let i = 1; i <= 8; i++) { const d = d0 + (d1 - d0) * i / 8; await T('touchMove', [[c[0] - d, c[1], 1], [c[0] + d, c[1], 2]]); await sleep(20); }
      await T('touchEnd', [[c[0] - d1, c[1], 1]]); await sleep(20);
      await T('touchEnd', []); await sleep(150);
    },
  };
}

async function addRect(page, left, top, w, h) {
  await page.evaluate(([left, top, w, h]) => {
    const r = new fabric.Rect({ left, top, width: w, height: h, fill: '#3b82f6', id: 'r1' });
    canvas.add(r); canvas.discardActiveObject(); canvas.requestRenderAll(); saveCurrentSlideState(); recordGlobalState();
  }, [left, top, w, h]);
}
const center = (page) => page.evaluate(() => {
  const o = canvas.getObjects().find((x) => x.id === 'r1'); const r = o.getBoundingRect(); const c = canvas.upperCanvasEl.getBoundingClientRect();
  const k = c.width / canvas.width; return [c.left + (r.left + r.width / 2) * k, c.top + (r.top + r.height / 2) * k];
});
const state = (page) => page.evaluate(() => {
  const o = canvas.getObjects().find((x) => x.id === 'r1');
  return { left: o.left, scale: o.scaleX, main: canvas.mainTouchId, held: !!canvas._currentTransform, active: !!canvas.getActiveObject(),
    zoom: getCanvasZoom(), guides: ['guideV', 'guideH'].filter((id) => document.getElementById(id).style.display === 'block').length };
});

test('a cancelled touch is cleaned up: no guide left, the next finger moves the object', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await addRect(page, 600, 300, 160, 110);
  const t = await touch(page);
  let p = await center(page);
  await t.tap(p, 1);                                                  // select
  await t.drag(p, [p[0] - 40, p[1] - 10], 2, true);                   // the phone cancels the touch mid-drag (near the centre line)
  let s = await state(page);
  expect(s.main).toBeNull();
  expect(s.held).toBe(false);
  expect(s.guides).toBe(0);
  const x0 = s.left;
  p = await center(page);
  await t.drag(p, [p[0] + 50, p[1]], 3, false);                        // a new finger (new touch id)
  s = await state(page);
  expect(s.left).toBeGreaterThan(x0 + 60);
});

test('after Undo, two fingers zoom the slide and never select or scale an object', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await addRect(page, 330, 160, 300, 220);
  const t = await touch(page);
  let p = await center(page);
  await t.tap(p, 1);
  await t.drag(p, [p[0] + 20, p[1]], 2, false);
  await page.evaluate(() => canvas.discardActiveObject());
  await page.evaluate(() => undo());
  await page.waitForTimeout(600);
  p = await center(page);
  await t.pinch(p, 30, 80);
  const s = await state(page);
  expect(s.scale).toBe(1);
  expect(s.active).toBe(false);
  expect(s.zoom).toBeGreaterThan(1.5);
  // the canvas takes touches again after the pinch
  expect(await page.evaluate(() => canvas.selection && !canvas.skipTargetFind)).toBe(true);
});

test('two fingers on a selected object zoom the slide; the selection stays', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await addRect(page, 330, 160, 300, 220);
  const t = await touch(page);
  const p = await center(page);
  await t.tap(p, 1);
  await t.pinch(p, 30, 70);
  const s = await state(page);
  expect(s.scale).toBe(1);
  expect(s.active).toBe(true);
  expect(s.zoom).toBeGreaterThan(1.5);
});

test('header buttons take a tap after canvas touches were cancelled', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await addRect(page, 600, 300, 160, 110);
  const t = await touch(page);
  const p = await center(page);
  await t.tap(p, 1);
  await t.drag(p, [p[0] - 30, p[1]], 2, true);
  await page.evaluate(() => { window.__hdr = 0; document.getElementById('googleLoginBtn').addEventListener('click', (e) => { window.__hdr++; e.stopImmediatePropagation(); e.preventDefault(); }, true); });
  const b = await page.evaluate(() => { const r = document.getElementById('googleLoginBtn').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await t.tap(b, 5);
  expect(await page.evaluate(() => window.__hdr)).toBe(1);
  // the ribbon toggle (a second, desktop toolbar) is not shown on a phone
  await expect(page.locator('.btn-ribbon-toggle')).toBeHidden();
  await expect(page.locator('#ribbonToolbar')).toBeHidden();
});
