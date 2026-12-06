// Tablet with the on-screen keyboard: the text being typed must stay visible from its FIRST line, and the AI panel
// must end above the keyboard (before: only phones up to 768 px had that).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true });

test('editing a text box low on the slide: with the keyboard open the whole box is visible, then the slide goes back', async ({ page }) => {
  const errors = await openEditor(page);
  const before = await page.evaluate(async () => {
    slides[0].json = JSON.stringify({ background: '#ffffff', objects: [
      { type: 'textbox', text: 'Birinchi qator\nIkkinchi qator\nUchinchi qator\nTo\'rtinchi qator', left: 80, top: 300, width: 700, fontSize: 40 }] });
    _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
    return canvas.upperCanvasEl.getBoundingClientRect().top;
  });
  const box = () => page.evaluate(() => {
    const t = canvas.getObjects().find((o) => o.type === 'textbox');
    const el = canvas.upperCanvasEl.getBoundingClientRect(), k = el.width / canvas.getWidth(), b = t.getBoundingRect(true, true);
    return { top: el.top + b.top * k, bottom: el.top + (b.top + b.height) * k };
  });
  // the keyboard takes the lower part of the screen: 520 px are left
  await page.evaluate(() => { window.__ssViewOverride = () => ({ top: 0, height: 520, full: 1280 }); });
  expect((await box()).bottom).toBeGreaterThan(520);                    // hidden under the keyboard before
  await page.evaluate(() => { const t = canvas.getObjects().find((o) => o.type === 'textbox'); canvas.setActiveObject(t); startTextEditing(t, false); });
  await page.waitForTimeout(900);
  const r = await box();
  const bars = await page.evaluate(() => Math.max(...['.top-header', '#ribbonToolbar', '#mobileActionBar'].map((s) => {
    const el = document.querySelector(s); return el && el.offsetParent ? el.getBoundingClientRect().bottom : 0; })));
  expect(r.top).toBeGreaterThanOrEqual(bars);                           // the first line is below the top bars…
  expect(r.bottom).toBeLessThanOrEqual(520);                            // …and the last one above the keyboard
  await page.evaluate(() => { const t = canvas.getActiveObject(); t.exitEditing(); window.__ssViewOverride = null; });
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => canvas.upperCanvasEl.getBoundingClientRect().top);
  expect(Math.abs(after - before)).toBeLessThan(2);                     // the slide is back where it was
  expect(errors).toEqual([]);
});

test('tablet: the AI panel ends above the keyboard', async ({ page }) => {
  const errors = await openEditor(page);
  const h = await page.evaluate(async () => {
    toggleAISidebar(true);
    await new Promise((r) => setTimeout(r, 400));
    const ai = document.getElementById('aiSidebar');
    // what 09_editor_ui.js sets when the keyboard leaves 520 px of the screen
    document.documentElement.style.setProperty('--ai-panel-h', '520px');
    document.documentElement.style.setProperty('--ai-panel-avail', Math.floor(520 - ai.getBoundingClientRect().top - 6) + 'px');
    ai.classList.add('keyboard-open');
    await new Promise((r) => setTimeout(r, 500));
    const foot = ai.querySelector('.ai-sidebar-footer').getBoundingClientRect();
    return { panel: Math.round(ai.getBoundingClientRect().height), footBottom: Math.round(foot.bottom) };
  });
  expect(h.footBottom).toBeLessThanOrEqual(520);
  expect(errors).toEqual([]);
});
