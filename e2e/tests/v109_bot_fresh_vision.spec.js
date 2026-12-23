// v109: (1) opened from the bot for a NEW deck (topic / pictures), «Oldingi taqdimotingiz bor» is not shown over it;
// (2) uploaded pictures named in the message («#1–#3») are sent to the AI's eyes (before: none, the AI saw 1 and refused).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

async function saveOldDeck(page) {
  await page.evaluate(async () => {
    slides.push({ json: JSON.stringify({ objects: [{ type: 'textbox', text: 'Eski', left: 50, top: 50, width: 300 }], background: '#fef3c7' }), thumb: '', imageNumbers: [] });
    renderSidebar();
    await window.ssPersistNow();
  });
}

test('a topic from the bot: the old deck is not offered', async ({ page }) => {
  await openEditor(page);
  await saveOldDeck(page);
  await page.goto('/?src=tg&topic=' + encodeURIComponent('Kosmos'));
  await page.waitForFunction(() => typeof canvas !== 'undefined' && canvas && Array.isArray(slides) && slides.length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(4000);
  await expect(page.locator('.ss-restore-ask')).toHaveCount(0);
  expect(await page.evaluate(() => slides.length)).toBe(1);
});

test('a normal open still offers the old deck', async ({ page }) => {
  await openEditor(page);
  await saveOldDeck(page);
  await page.reload();
  await expect(page.locator('.ss-restore-ask')).toBeVisible({ timeout: 15000 });
});

test('pictures named as «#1–#3» go to the AI with the message', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 40; c.height = 30;
    const g = c.getContext('2d');
    for (const col of ['red', 'green', 'blue']) { g.fillStyle = col; g.fillRect(0, 0, 40, 30); await addPendingImage(c.toDataURL('image/png')); }
    const nums = pendingImagesStore.map((i) => i.globalNum);
    const p = SSVision.plan({ prompt: 'Mushuklar. Taqdimotni yuklangan 3 ta rasm (#' + nums[0] + '–#' + nums[2] + ') asosida yarat.' });
    const q = SSVision.plan({ prompt: 'Kosmos haqida 5 ta slayd' });
    return { nums, sent: p.want.map((w) => w.key), none: q.want.length, range: SSVision.mentionedImages('#1–#3 va #7') };
  });
  expect(r.sent).toEqual(r.nums.map((n) => 'img:' + n));
  expect(r.none).toBe(0);
  expect(r.range.sort()).toEqual([1, 2, 3, 7]);
});
