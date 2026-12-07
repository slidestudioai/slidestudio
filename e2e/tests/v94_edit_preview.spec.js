// v94: «✏️ Tahrirlash» on the user's message shows the slides as they were when it was sent. The banner said «choose
// Save or Cancel» with no buttons in sight, and the autosave could store this OLD view over the newest slides.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

const card = (t) => ({ json: JSON.stringify({ background: '#fff', objects: [{ type: 'textbox', text: t, left: 60, top: 60, width: 500, fontSize: 40 }] }), thumb: '', imageNumbers: [] });

test('edit preview: banner has its own buttons, the old view is never saved, «Bekor qilish» brings the newest slides back', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(async (c) => {
    window._preAiSlidesSnapshot = JSON.stringify({ slides: [c.old], activeIndex: 0 });
    slides = [c.n1, c.n2]; activeIndex = 0; _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0); renderSidebar();
    appendAiChatMessage('user', 'Kosmos haqida slayd');
  }, { old: card('Eski'), n1: card('Yangi 1'), n2: card('Yangi 2') });
  await page.evaluate(() => {
    const u = [...document.querySelectorAll('#aiChatBody .ai-msg')].filter((m) => m.dataset.sender === 'user').pop();
    editUserMessage(u);
  });
  const banner = page.locator('#editPreviewBanner');
  await expect(banner).toBeVisible();
  await expect(banner.locator('.epb-cancel')).toBeVisible();
  await expect(banner.locator('.epb-go')).toBeVisible();
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => slides.length)).toBe(1);                   // the temporary view
  expect(await page.evaluate(() => window.ssInEditPreview())).toBe(true);
  await page.screenshot({ path: 'test-results/v94-edit-banner.png' });
  await banner.locator('.epb-cancel').click();
  await expect(banner).toHaveCount(0);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => slides.length)).toBe(2);
  expect(await page.evaluate(() => window.ssInEditPreview())).toBe(false);
  expect(errors).toEqual([]);
});

test('edit preview: the autosave does not store the temporary view', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(async (c) => {
    window.__ssRestoreChecked = true;
    slides = [c.n1, c.n2]; activeIndex = 0; _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
    await window.ssPersistNow();
    window._preAiSlidesSnapshot = JSON.stringify({ slides: [c.old], activeIndex: 0 });
    appendAiChatMessage('user', 'x');
    const u = [...document.querySelectorAll('#aiChatBody .ai-msg')].filter((m) => m.dataset.sender === 'user').pop();
    editUserMessage(u);
    await new Promise((res) => setTimeout(res, 600));
    await window.ssPersistNow();
    window.__ssNoRestoreAsk = true;
    const saved = await window.ssLoadSavedProject();
    return saved && saved.slides.length;
  }, { old: card('Eski'), n1: card('Yangi 1'), n2: card('Yangi 2') });
  expect(r).toBe(2);                                    // the newest deck stays saved
  expect(errors).toEqual([]);
});
