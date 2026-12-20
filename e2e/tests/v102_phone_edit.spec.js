// v102: hand editing on a phone — a selected object gets a toolbar at the bottom; the settings panel no longer
// covers the slide on a touch, it opens from «Sozlash» as a short sheet and the object stays visible above it.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

async function addPicture(page) {
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 300;
    const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 400, 300);
    await new Promise((r) => fabric.Image.fromURL(c.toDataURL(), (img) => { img.set({ left: 520, top: 260, scaleX: 0.8, scaleY: 0.8 }); canvas.add(img); r(); }));
    canvas.discardActiveObject(); canvas.requestRenderAll();
  });
}

function center(page, type) {
  return page.evaluate((type) => {
    const o = canvas.getObjects().filter((x) => x.type === type).pop();
    const r = o.getBoundingRect(); const c = canvas.upperCanvasEl.getBoundingClientRect();
    return [c.left + (r.left + r.width / 2) * c.width / canvas.width, c.top + (r.top + r.height / 2) * c.height / canvas.height];
  }, type);
}

test.describe('phone', () => {
  test.use({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });

  test('a picture: toolbar instead of the covering panel; «Sozlash» opens a sheet and the picture stays visible', async ({ page }) => {
    expect(await openEditor(page)).toEqual([]);
    await addPicture(page);
    const p = await center(page, 'image');
    await page.touchscreen.tap(p[0], p[1]);
    await expect(page.locator('#ssPhoneBar')).toBeVisible();
    expect(await page.evaluate(() => document.getElementById('mediaEditBar').classList.contains('open'))).toBe(false);
    await page.tap('#ssPhoneBar [data-fn="settings"]');
    await expect(page.locator('#mediaEditBar')).toHaveClass(/open/);
    await page.waitForTimeout(400);
    const v = await page.evaluate(() => {
      const o = canvas.getActiveObject(); const up = canvas.upperCanvasEl.getBoundingClientRect(); const r = o.getBoundingRect();
      const z = up.width / canvas.getWidth();
      return { bottom: up.top + (r.top + r.height) * z, sheet: document.getElementById('mediaEditBar').getBoundingClientRect().top };
    });
    expect(v.bottom).toBeLessThanOrEqual(v.sheet);
    await page.evaluate(() => MediaFx.hide());
    await expect(page.locator('#ssPhoneBar')).toBeVisible();
    await page.tap('#ssPhoneBar [data-fn="del"]');
    expect(await page.evaluate(() => canvas.getObjects().some((o) => o.type === 'image'))).toBe(false);
    await expect(page.locator('#ssPhoneBar')).toBeHidden();
    expect(await page.evaluate(() => document.getElementById('canvasWrapper').style.transform)).toBe('');
  });

  test('a text: colour, size, bold and edit from the toolbar', async ({ page }) => {
    await openEditor(page);
    const p = await center(page, 'textbox');
    await page.touchscreen.tap(p[0], p[1]);
    await expect(page.locator('#ssPhoneBar')).toBeVisible();
    const size0 = await page.evaluate(() => canvas.getActiveObject().fontSize);
    await page.tap('#ssPhoneBar [data-fn="color"]');
    await page.tap('#ssPhoneSub [data-color="#ef4444"]');
    await page.tap('#ssPhoneBar [data-fn="size"]');
    await page.tap('#ssPhoneSub [data-fn="bigger"]');
    const st = await page.evaluate(() => { const o = canvas.getActiveObject(); return { fill: o.fill, size: o.fontSize }; });
    expect(st.fill).toBe('#ef4444');
    expect(st.size).toBeGreaterThan(size0);
    await expect(page.locator('#ssPhoneSub .pb-size')).toHaveText(String(Math.round(st.size)));
    await page.tap('#ssPhoneBar [data-fn="edit"]');
    expect(await page.evaluate(() => canvas.getActiveObject().isEditing)).toBe(true);
    await expect(page.locator('#ssPhoneBar')).toBeHidden();
  });

  test('the signed-in header fits a 360 px phone; «Izohlar» moves into the slide menu', async ({ page }) => {
    await openEditor(page);
    await page.evaluate(() => { supabaseToken = 'devtok'; currentUserEmail = 't@e2e.uz'; });
    await page.waitForTimeout(300);
    const over = await page.evaluate(() => [...document.querySelectorAll('.top-header button')]
      .filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none')
      .filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.id || e.className));
    expect(over).toEqual([]);
    await expect(page.locator('#sidebar .ss-phone-menu')).toHaveCount(2);
  });
});

test('desktop: the settings panel still opens when a picture is clicked, no phone toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openEditor(page);
  await addPicture(page);
  await page.evaluate(() => { const o = canvas.getObjects().filter((x) => x.type === 'image').pop(); canvas.setActiveObject(o); canvas.requestRenderAll(); });
  await expect(page.locator('#mediaEditBar')).toHaveClass(/open/);
  expect(await page.locator('#ssPhoneBar.on').count()).toBe(0);
});

test.describe('phone precise moves', () => {
  test.use({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true });

  test('«Joylash» arrows move the picture in small steps; «Yaqinlash» zooms to it and back', async ({ page }) => {
    expect(await openEditor(page)).toEqual([]);
    await addPicture(page);
    const p = await center(page, 'image');
    await page.touchscreen.tap(p[0], p[1]);
    await expect(page.locator('#ssPhoneBar')).toHaveClass(/on/);
    const pos = () => page.evaluate(() => { const o = canvas.getActiveObject(); return { l: o.left, t: o.top, s: o.scaleX }; });
    const a = await pos();
    await page.tap('#ssPhoneBar [data-fn="move"]');
    await page.tap('#ssPhoneSub [data-nudge="r"]');
    await page.tap('#ssPhoneSub [data-nudge="d"]');
    const m = await pos();
    expect(m.l).toBe(a.l + 1);                 // v104: exact 1 px steps
    expect(m.t).toBe(a.t + 1);
    await page.tap('#ssPhoneSub [data-nudge="b"]');
    const b = await pos();
    expect(b.s).toBeGreaterThan(a.s);
    // all move buttons fit on a 360px screen
    const right = await page.evaluate(() => Math.max(...[...document.querySelectorAll('#ssPhoneSub button')].map((x) => x.getBoundingClientRect().right)));
    expect(right).toBeLessThanOrEqual(360);
    await page.tap('#ssPhoneBar [data-fn="more"]');
    await page.tap('#ssPhoneSub [data-fn="zoom"]');
    await expect.poll(() => page.evaluate(() => getCanvasZoom())).toBeGreaterThan(1.4);
    await page.tap('#ssPhoneBar [data-fn="more"]');
    await page.tap('#ssPhoneSub [data-fn="zoom"]');
    await expect.poll(() => page.evaluate(() => getCanvasZoom())).toBe(1);
    expect(await page.evaluate(() => !!canvas.getActiveObject())).toBe(true);
  });
});
