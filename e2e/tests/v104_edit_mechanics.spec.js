// v104: editing mechanics.
//  - text box: a corner scales the letters (font size) with the box; the left/right side re-wraps the text at the same
//    size; there is no top/bottom handle and the box height is always the real text height (no empty space);
//  - snapping: lets go after a small pull, other objects' edges/centres are guides too, Ctrl/Alt = no magnet,
//    arrow keys / phone nudge move by exact steps and never snap back onto a line.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

const add = (page, spec) => page.evaluate((spec) => {
  let o;
  if (spec.kind === 'text') {
    o = new fabric.Textbox(spec.text, { left: spec.left, top: spec.top, width: spec.width, fontSize: spec.fontSize, fontFamily: 'Arial', id: spec.id });
    o._boxH = spec.boxH || 0; o._baseFont = spec.fontSize;
    o.initDimensions();
  } else {
    o = new fabric.Rect({ left: spec.left, top: spec.top, width: spec.width, height: spec.height, fill: spec.fill || '#3b82f6', id: spec.id });
  }
  canvas.add(o); canvas.setActiveObject(o); canvas.requestRenderAll();
}, spec);

// a point of the canvas (slide px) → page px
const pagePt = (page, x, y) => page.evaluate(([x, y]) => {
  const r = canvas.upperCanvasEl.getBoundingClientRect(), k = r.width / canvas.getWidth();
  return [r.left + x * k, r.top + y * k];
}, [x, y]);
const corner = (page, id, c) => page.evaluate(([id, c]) => {
  const o = canvas.getObjects().find((x) => x.id === id); o.setCoords();
  const p = o.oCoords[c]; const r = canvas.upperCanvasEl.getBoundingClientRect(), k = r.width / canvas.getWidth();
  return [r.left + p.x * k, r.top + p.y * k];
}, [id, c]);
const info = (page, id) => page.evaluate((id) => {
  const o = canvas.getObjects().find((x) => x.id === id); const r = o.getBoundingRect(true, true);
  let natural = null;
  if (o.type === 'textbox') { const b = o._boxH; o.__ssFitting = true; o._boxH = 0; o.initDimensions(); natural = o.calcTextHeight(); o._boxH = b; o.initDimensions(); o.__ssFitting = false; }
  return { left: o.left, top: o.top, w: o.width, h: o.height, sx: o.scaleX, sy: o.scaleY, fs: o.fontSize, cx: r.left + r.width / 2, natural,
    lines: o._textLines ? o._textLines.length : 0, mt: o.isControlVisible ? o.isControlVisible('mt') : null, mb: o.isControlVisible ? o.isControlVisible('mb') : null,
    gv: document.getElementById('guideV').style.display };
}, id);
async function drag(page, from, to, steps = 12, mods = []) {
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps);
  await page.mouse.up();
  for (const m of mods) await page.keyboard.up(m);
  await page.waitForTimeout(120);
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1400, height: 900 } });

  test('text corner scales the font with the box; height stays the text height', async ({ page }) => {
    expect(await openEditor(page)).toEqual([]);
    await add(page, { kind: 'text', id: 't1', text: 'Salom dunyo matni', left: 100, top: 100, width: 300, fontSize: 30, boxH: 160 });
    await page.evaluate(() => { const o = canvas.getActiveObject(); window.ssTextAutoHeight(o); canvas.requestRenderAll(); });
    const a = await info(page, 't1');
    expect(a.mt).toBe(false);
    expect(a.mb).toBe(false);
    const br = await corner(page, 't1', 'br');
    const d = (await pagePt(page, 150, 0))[0] - (await pagePt(page, 0, 0))[0];
    await drag(page, br, [br[0] + d, br[1] + d * a.h / a.w]);
    const b = await info(page, 't1');
    expect(b.sx).toBe(1);
    expect(b.sy).toBe(1);
    expect(b.fs).toBeGreaterThan(a.fs * 1.25);                       // letters grew with the box
    expect(b.w).toBeGreaterThan(a.w * 1.2);                           // the box grew too
    expect(b.lines).toBe(a.lines);                                    // same wrapping
    expect(Math.abs(b.h - b.natural)).toBeLessThan(3);                // no empty space
  });

  test('text side re-wraps at the same font size; height follows the text', async ({ page }) => {
    expect(await openEditor(page)).toEqual([]);
    await add(page, { kind: 'text', id: 't1', text: 'Bu matn bir nechta qatorga bo\u2018linadigan uzun jumla', left: 100, top: 100, width: 220, fontSize: 24, boxH: 260 });
    const a = await info(page, 't1');
    const mr = await corner(page, 't1', 'mr');
    const d = (await pagePt(page, 380, 0))[0] - (await pagePt(page, 0, 0))[0];
    await drag(page, mr, [mr[0] + d, mr[1]]);
    const b = await info(page, 't1');
    expect(b.fs).toBe(a.fs);
    expect(b.w).toBeGreaterThan(a.w + 300);
    expect(b.lines).toBeLessThan(a.lines);
    expect(Math.abs(b.h - b.natural)).toBeLessThan(3);                // the 260 px box shrank to the text
    expect(b.top).toBeCloseTo(a.top, 0);                              // the top stays put
  });

  test('magnet lets go after a small pull; Ctrl = no magnet; arrow keys move exactly and never snap back', async ({ page }) => {
    expect(await openEditor(page)).toEqual([]);
    await page.evaluate(() => { canvas.getObjects().slice().forEach((o) => canvas.remove(o)); });
    await add(page, { kind: 'rect', id: 'r1', left: 200, top: 300, width: 100, height: 60 });
    const c0 = await pagePt(page, 250, 330);
    // centre 250 → 477: within the pull of the slide centre (480) → snaps
    let to = await pagePt(page, 477, 330);
    await page.mouse.move(c0[0], c0[1]); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(c0[0] + (to[0] - c0[0]) * i / 10, c0[1]);
    expect((await info(page, 'r1')).cx).toBeCloseTo(480, 3);
    expect((await info(page, 'r1')).gv).toBe('block');
    // keep pulling 20 px further — it must follow the mouse (no sticking)
    const to2 = await pagePt(page, 497, 330);
    for (let i = 1; i <= 6; i++) await page.mouse.move(to[0] + (to2[0] - to[0]) * i / 6, c0[1]);
    expect((await info(page, 'r1')).cx).toBeGreaterThan(490);
    await page.mouse.up();
    await page.waitForTimeout(80);
    expect((await info(page, 'r1')).gv).toBe('none');
    // Ctrl held: no magnet at all
    const c1 = await pagePt(page, (await info(page, 'r1')).cx, 330);
    to = await pagePt(page, 478, 330);
    await drag(page, c1, [to[0], c1[1]], 10, ['Control']);
    const k = await info(page, 'r1');
    expect(Math.abs(k.cx - 480)).toBeGreaterThan(0.9);
    // put it exactly on the centre, then arrow keys: 1 px, Shift = 5 px, no snapping back
    await page.evaluate(() => { const o = canvas.getActiveObject(); o.set({ left: 430 }); o.setCoords(); canvas.requestRenderAll(); });
    await page.keyboard.press('ArrowRight');
    expect((await info(page, 'r1')).left).toBe(431);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    expect((await info(page, 'r1')).left).toBe(429);
    await page.keyboard.press('Shift+ArrowDown');
    expect((await info(page, 'r1')).top).toBe(305);
    expect((await info(page, 'r1')).gv).toBe('none');
  });

  test('smart guides: another object\u2019s edge is a guide', async ({ page }) => {
    expect(await openEditor(page)).toEqual([]);
    await page.evaluate(() => { canvas.getObjects().slice().forEach((o) => canvas.remove(o)); });
    await add(page, { kind: 'rect', id: 'a', left: 137, top: 60, width: 120, height: 80, fill: '#f59e0b' });
    await add(page, { kind: 'rect', id: 'b', left: 600, top: 300, width: 100, height: 60 });
    const from = await pagePt(page, 650, 330);
    const to = await pagePt(page, 139 + 50, 330);   // b.left → 139: 2 px from a.left (137)
    await drag(page, from, to, 14);
    expect((await info(page, 'b')).left).toBeCloseTo(137, 3);
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test('primary actions fit the bar; nudge = exact 1 px and never snaps back', async ({ page }) => {
    expect(await openEditor(page)).toEqual([]);
    await page.evaluate(() => { canvas.getObjects().slice().forEach((o) => canvas.remove(o)); });
    await add(page, { kind: 'rect', id: 'r1', left: 430, top: 200, width: 100, height: 80 });   // centre = 480 (slide centre)
    await expect(page.locator('#ssPhoneBar')).toHaveClass(/on/);
    const fit = await page.evaluate(() => { const r = document.querySelector('#ssPhoneBar .pb-row'); return { sw: r.scrollWidth, cw: r.clientWidth, ids: [...r.children].map((b) => b.dataset.fn) }; });
    expect(fit.sw).toBeLessThanOrEqual(fit.cw + 1);
    expect(fit.ids).toEqual(['color', 'move', 'settings', 'dup', 'del', 'more']);
    await page.tap('#ssPhoneBar [data-fn="move"]');
    await page.tap('#ssPhoneSub [data-nudge="r"]');
    await page.tap('#ssPhoneSub [data-nudge="r"]');
    await page.waitForTimeout(80);
    expect((await info(page, 'r1')).left).toBe(432);
    await page.tap('#ssPhoneSub [data-nudge="l"]');
    expect((await info(page, 'r1')).left).toBe(431);
    await page.tap('#ssPhoneBar [data-fn="more"]');
    await expect(page.locator('#ssPhoneSub [data-fn="front"]')).toBeVisible();
    await expect(page.locator('#ssPhoneSub [data-fn="back"]')).toBeVisible();
  });

  test('text: Edit, Position, Font, Size, Colour, Copy, Delete, More — all on screen', async ({ page }) => {
    expect(await openEditor(page)).toEqual([]);
    await add(page, { kind: 'text', id: 't1', text: 'Salom', left: 300, top: 200, width: 200, fontSize: 30, boxH: 50 });
    await expect(page.locator('#ssPhoneBar')).toHaveClass(/on/);
    const r = await page.evaluate(() => { const row = document.querySelector('#ssPhoneBar .pb-row'); return { sw: row.scrollWidth, cw: row.clientWidth,
      ids: [...row.children].map((b) => b.dataset.fn), right: Math.max(...[...row.children].map((b) => b.getBoundingClientRect().right)) }; });
    expect(r.ids).toEqual(['edit', 'move', 'font', 'size', 'color', 'dup', 'del', 'more']);
    expect(r.sw).toBeLessThanOrEqual(r.cw + 1);
    expect(r.right).toBeLessThanOrEqual(360);
  });
});
