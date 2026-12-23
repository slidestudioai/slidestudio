// v116: (1) a card title the AI put on its icon moves to the icon's right; (2) the «Oldingi taqdimotingiz bor»
// question goes away as soon as the AI starts building.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('a title on its card icon moves to the right of the icon', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(() => {
    const cv = new fabric.StaticCanvas(null, { width: 960, height: 540 });
    const card = new fabric.Rect({ left: 40, top: 150, width: 420, height: 180, fill: '#1e293b' });
    const icon = new fabric.Rect({ left: 64, top: 174, width: 44, height: 44, fill: '#38bdf8' }); icon.ssIcon = 'lucide:heart-pulse';
    const title = new fabric.Textbox('Tibbiyot', { left: 64, top: 178, width: 372, fontSize: 26 });
    const body = new fabric.Textbox('Tasvirlarni tahlil qilib, kasallikni erta aniqlash', { left: 64, top: 236, width: 372, fontSize: 18 });
    const ok = new fabric.Rect({ left: 520, top: 174, width: 44, height: 44 }); ok.ssIcon = 'lucide:dollar-sign';
    const t2 = new fabric.Textbox('Moliya', { left: 578, top: 178, width: 300, fontSize: 26 });
    cv.add(card, icon, title, body, ok, t2);
    SSIcons.fixOverlaps(cv);
    return { tl: title.left, tr: Math.round(title.left + title.width), bl: body.left, t2: t2.left };
  });
  expect(r.tl).toBeGreaterThanOrEqual(64 + 44 + 14);   // right of the icon
  expect(r.tr).toBe(436);                              // its right edge stays
  expect(r.bl).toBe(64);                               // the text under the icon is not touched
  expect(r.t2).toBe(578);                              // a title already beside its icon is not touched
});

test('the restore question closes when the AI starts', async ({ page }) => {
  await openEditor(page);
  const res = page.evaluate(() => { window.__ssNoRestoreAsk = false; return ssAskRestore({ slides: [{}, {}], title: 'Eski', savedAt: Date.now() }); });
  await expect(page.locator('.ss-restore-ask')).toBeVisible();
  await page.evaluate(() => { isAiStreaming = true; });
  expect(await res).toBe(false);                       // «Yangi taqdimot» — the deck being made is kept
  await expect(page.locator('.ss-restore-ask')).toHaveCount(0);
  await page.evaluate(() => { isAiStreaming = false; });
});
