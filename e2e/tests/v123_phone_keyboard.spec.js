// v123: (1) the «Oldingi taqdimotingiz bor» card never takes the focus from the AI input (the phone keyboard closed 1 s
// after it opened); (2) the AI input hint is one short word in every case and language.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

test('the restore card does not take the focus from the AI input', async ({ page }) => {
  await openEditor(page);
  const ae = await page.evaluate(async () => {
    toggleAISidebar(true, { noFocus: true });
    const inp = document.getElementById('aiSidebarInput');
    inp.focus();
    window.ssAskRestore({ slides: [{ json: '{}' }], savedAt: Date.now(), title: 'Eski' });
    await new Promise((r) => setTimeout(r, 300));
    return document.activeElement && document.activeElement.id;
  });
  await expect(page.locator('.ss-restore-ask')).toBeVisible();
  expect(ae).toBe('aiSidebarInput');
});

test('the AI input hint is short in uz / ru / en, also from the bot', async ({ page }) => {
  await openEditor(page, '/?src=tg&new=1');
  const ph = () => page.evaluate(() => document.getElementById('aiSidebarInput').placeholder);
  await expect.poll(ph).toBe('Enter text...');            // the tests' default language is English
  await page.evaluate(() => SSI18n.set('uz'));
  await expect.poll(ph).toBe('Matn kiriting...');
  await page.evaluate(() => SSI18n.set('ru'));
  await expect.poll(ph).toBe('Введите текст...');
  await page.evaluate(() => SSI18n.set('en'));
  await expect.poll(ph).toBe('Enter text...');
});
