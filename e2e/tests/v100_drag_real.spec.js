// v100: a REAL drag of a file from the computer (Chrome's own drag, not hand-made events) onto the AI chat:
// the picture is attached for the AI, not put on the slide. Places: chat messages, the input box, the bottom bar.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { openEditor } = require('./helpers');

function picFile() {
  const f = path.join(os.tmpdir(), 'ss-drag-pic.png');
  // 1x1 green PNG
  fs.writeFileSync(f, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  return f;
}

async function realDrop(page, selector, file) {
  const box = await page.locator(selector).boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const data = { items: [], files: [file], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x, y, data });
}

test('a real file drag onto the AI chat attaches it for the AI (messages area and the input box)', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => toggleAISidebar(true));
  const file = picFile();
  const pics = () => page.evaluate(() => canvas.getObjects().filter((o) => o.type === 'image').length);
  const before = await pics();
  await realDrop(page, '#aiChatBody', file);
  await expect(page.locator('#chatPreviewsBar .chat-preview-card')).toHaveCount(1);
  await realDrop(page, '#aiSidebarInput', file);
  await expect(page.locator('#chatPreviewsBar .chat-preview-card')).toHaveCount(2);
  await page.waitForTimeout(500);
  expect(await pics()).toBe(before);
  expect(errors).toEqual([]);
});

test('a real file drag onto the bottom «Shu varoq haqida yozing» bar attaches it for the AI, not the slide', async ({ page }) => {
  const errors = await openEditor(page);
  const file = picFile();
  const pics = () => page.evaluate(() => canvas.getObjects().filter((o) => o.type === 'image').length);
  const before = await pics();
  await realDrop(page, '.bottom-ai-container', file);
  await expect(page.locator('#bottomAiModal')).toHaveClass(/open/);
  await expect(page.locator('#bottomAiPreviews .workspace-preview-card')).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(await pics()).toBe(before);
  expect(errors).toEqual([]);
});
