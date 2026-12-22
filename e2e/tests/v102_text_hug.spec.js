// v102: the frame around a text fits the text — it was a fixed 400x120 box even for two words.
// Typing more grows the frame (the font stays), a smaller font shrinks it, and a new text box
// does not land on top of the title.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

const info = (page) => page.evaluate(() => {
  const o = canvas.getActiveObject();
  return { w: o.width, h: o.height, textH: o.calcTextHeight(), fs: o.fontSize, lines: o._textLines.length,
    maxLine: Math.max(...o._textLines.map((_, i) => o.getLineWidth(i))) };
});

test('a new text box hugs its text and sits below the title', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await page.evaluate(() => addTextBox());
  const a = await info(page);
  expect(a.lines).toBe(1);
  expect(a.w).toBeLessThan(a.maxLine + 20);
  expect(a.h).toBeLessThan(a.textH + 6);
  const overlap = await page.evaluate(() => {
    const o = canvas.getActiveObject(); const r = o.getBoundingRect(true, true);
    return canvas.getObjects().filter((x) => x !== o && x.type === 'textbox').some((x) => {
      const q = x.getBoundingRect(true, true);
      return r.left < q.left + q.width && r.left + r.width > q.left && r.top < q.top + q.height && r.top + r.height > q.top;
    });
  });
  expect(overlap).toBe(false);
});

test('typing grows the frame without shrinking the font; a smaller font shrinks the frame', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await page.evaluate(() => addTextBox());
  const p = await page.evaluate(() => {
    const o = canvas.getActiveObject(); const r = o.getBoundingRect(); const c = canvas.upperCanvasEl.getBoundingClientRect();
    return [c.left + (r.left + r.width / 2) * c.width / canvas.width, c.top + (r.top + r.height / 2) * c.height / canvas.height];
  });
  await page.mouse.dblclick(p[0], p[1]);
  await expect.poll(() => page.evaluate(() => !!canvas.getActiveObject().isEditing)).toBe(true);
  await page.keyboard.press('End');
  await page.keyboard.type(' and a much longer sentence that has to wrap onto a few more lines', { delay: 2 });
  const t = await info(page);
  expect(t.fs).toBe(28);
  expect(t.lines).toBeGreaterThan(1);
  expect(t.h).toBeGreaterThanOrEqual(t.textH - 1);
  await page.evaluate(() => canvas.getActiveObject().exitEditing());
  await page.evaluate(() => { for (let i = 0; i < 8; i++) changeFontSize(-1); });
  const s = await info(page);
  expect(s.fs).toBe(20);
  expect(s.h).toBeLessThan(s.textH + 6);
  expect(s.w).toBeLessThan(s.maxLine + 20);
});

// v106: the title (a box from the layout, not a new «Matn» box) keeps its width after editing — before, the frame
// shrank to the words and the left / right handles came right up to the letters.
test('editing the title keeps the width of its frame; a frame shrunk by an older version gets its width back', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  const box = () => page.evaluate(() => { const o = canvas.getObjects().find((x) => x.type === 'textbox'); return { w: Math.round(o.width), left: Math.round(o.left) }; });
  const before = await box();
  const p = await page.evaluate(() => {
    const o = canvas.getObjects().find((x) => x.type === 'textbox'); canvas.setActiveObject(o); canvas.requestRenderAll();
    const r = o.getBoundingRect(); const c = canvas.upperCanvasEl.getBoundingClientRect(); const k = c.width / canvas.width;
    return [c.left + (r.left + r.width / 2) * k, c.top + (r.top + r.height / 2) * k];
  });
  for (let i = 0; i < 2; i++) {
    await page.mouse.dblclick(p[0], p[1]);
    await expect.poll(() => page.evaluate(() => !!canvas.getActiveObject().isEditing)).toBe(true);
    await page.mouse.click(p[0], p[1] + 200);
    await page.waitForTimeout(1000);
    expect(await box()).toEqual(before);
  }
  const r = await page.evaluate(() => {
    const o = canvas.getObjects().find((x) => x.type === 'textbox');
    const w = o.width; o.set({ _ssWideW: w, width: 240 }); o.initDimensions();
    canvas.discardActiveObject(); canvas.setActiveObject(o); canvas.fire('selection:created', { selected: [o] });
    return [Math.round(o.width), Math.round(w), o._ssWideW];
  });
  expect(r[0]).toBe(r[1]);
  expect(r[2]).toBeUndefined();
});
