// v102 «bot lite»: the bot sends people to the Mini App. «🆕 Yangi slayd» opens /?src=tg&new=1 (a new deck, the AI box
// open); a topic typed in the bot opens /?src=tg&topic=... and the topic lands in the AI box.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('new=1 opens the AI box and cleans the address', async ({ page }) => {
  expect(await openEditor(page, '/?src=tg&new=1')).toEqual([]);
  await expect.poll(() => page.evaluate(() => document.getElementById('aiSidebar').classList.contains('open'))).toBe(true);
  expect(page.url()).not.toContain('new=1');
});

test('a long topic from the bot reaches the AI box', async ({ page }) => {
  const topic = 'Suniy intellekt va uning kelajagi, talabalar uchun, 8 ta slayd, rasmlar bilan, oddiy tilda, ' +
    'har bir slaydda hayotiy misollar bolsin va oxirida xulosa hamda savollar uchun alohida slayd qoshilsin iltimos';
  expect(topic.length).toBeGreaterThan(200);
  expect(await openEditor(page, '/?src=tg&topic=' + encodeURIComponent(topic))).toEqual([]);
  await expect.poll(() => page.evaluate(() => document.getElementById('aiSidebarInput').value)).toContain('xulosa hamda savollar');
  expect(page.url()).not.toContain('topic=');
});
