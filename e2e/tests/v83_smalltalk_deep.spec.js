// v83: (1) hello / thanks / «what can you do» are answered on the page itself — no AI call, no balance, no sign-in;
//      the same standard answer every time (like the bot), typed out like the AI; a real topic still goes to the AI.
//      (2) Deep AI is locked for a free user: the select shows 🔒, switches back to Fast and explains why.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('small talk is answered without the AI, topics still go to the AI', async ({ page }) => {
  await openEditor(page);
  await page.waitForFunction(() => window.SSSmallTalk && window.SSSmallTalk.classify('salom'));
  await page.evaluate(() => { toggleAISidebar(true); window.__sent = []; const ws = window.socket;
    if (ws) { const o = ws.send.bind(ws); ws.send = (d) => { window.__sent.push(d); return o(d); }; } });
  const botTexts = () => page.$$eval('#aiChatBody .ai-msg.bot .msg-text', (els) => els.map((e) => e.innerText.trim()));
  const ask = async (t) => {
    await page.fill('#aiSidebarInput', t);
    // v83: the answer is streamed like the AI: «💭 ...» first, then it grows piece by piece
    const seen = await page.evaluate(() => new Promise((res) => {
      sendSidebarAiPrompt();
      const els = document.querySelectorAll('#aiChatBody .ai-msg.bot .msg-text');
      const span = els[els.length - 1], lens = new Set([span.innerText]);
      const t = setInterval(() => { lens.add(span.innerText); if (!window.SSSmallTalk.busy()) { clearInterval(t); res(Array.from(lens)); } }, 10);
    }));
    expect(['', '💭 ...']).toContain(seen[0]);                              // the same «thinking» start as the AI
    expect(seen.length).toBeGreaterThan(4);                               // then it grew in several steps
  };

  await ask('salom');
  await ask('Assalomu alaykum, qalaysiz?');
  await ask('privt');
  await ask('sen nima qila olasan?');
  const t = await botTexts();
  const last4 = t.slice(-4);
  // v83.1: the site answers THIS message, in the person's language (the bot keeps one standard text)
  expect(last4[0]).toMatch(/^Salom! 👋\n/);
  expect(last4[1]).toMatch(/^Va alaykum assalom! Yaxshi, rahmat!/);
  expect(last4[2]).toMatch(/^Привет! 👋/);
  expect(last4[3]).toContain('PPTX');
  expect(last4.join('')).not.toContain('💭');
  expect(await page.evaluate(() => window.__sent.length)).toBe(0);        // nothing went to the server / AI
  expect(await page.inputValue('#aiSidebarInput')).toBe('');
  // a guest who writes a real topic is asked to sign in as before (it is NOT answered locally)
  await page.fill('#aiSidebarInput', 'Salom, kosmos haqida 5 ta slayd');
  const before = (await botTexts()).length;
  await page.evaluate(() => sendSidebarAiPrompt());
  await page.waitForTimeout(400);
  expect((await botTexts()).length).toBe(before);
});

test('Deep AI is locked for a free user (🔒, back to Fast, explanation)', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => {
    supabaseToken = 'devtok'; currentUserEmail = 'free@e2e.uz';
    Monitoring.applyServerUsage({ free_credits: 200, paid_credits: 0, deep_allowed: false, deep_min_paid_pages: 10, unlimited: false });
    toggleAISidebar(true);
  });
  await expect.poll(() => page.$eval('#aiModelSelect option[value="deep"]', (o) => o.textContent)).toContain('🔒');
  await page.selectOption('#aiModelSelect', 'deep');
  await expect(page.locator('.swal2-popup')).toContainText('10');
  expect(await page.inputValue('#aiModelSelect')).toBe('fast');
  // a paid user above the limit: the lock is gone
  await page.evaluate(() => { Swal.close(); Monitoring.applyServerUsage({ free_credits: 0, paid_credits: 400, deep_allowed: true, deep_min_paid_pages: 10 }); });
  await expect.poll(() => page.$eval('#aiModelSelect option[value="deep"]', (o) => o.textContent)).not.toContain('🔒');
  await page.selectOption('#aiModelSelect', 'deep');
  expect(await page.inputValue('#aiModelSelect')).toBe('deep');
});

test('the guide has 5 features, 4 steps and the 3-day rule; there is no help button in the header', async ({ page }) => {
  await openEditor(page);
  await expect(page.locator('#ssHelpBtn')).toHaveCount(0);              // owner: not in the header, only in settings
  await page.evaluate(() => window.ssShowAbout());
  const pop = page.locator('.swal2-popup');
  await expect(pop).toContainText('3');
  await expect(pop).toContainText('PPTX');
  await expect(pop.locator('.ss-guide li')).toHaveCount(9);             // 5 features + 4 steps
});

test('«ℹ️ Yordam / Imkoniyatlar» is in the settings panel (guest and signed in)', async ({ page }) => {
  await openEditor(page);
  for (const signedIn of [false, true]) {
    if (signedIn) await page.evaluate(() => { supabaseToken = 'devtok'; currentUserEmail = 'a@e2e.uz'; });
    await page.evaluate(() => window.openSettingsV47());
    await expect(page.locator('#ssHelp')).toBeVisible();
    await page.click('#ssHelp');
    await expect(page.locator('.swal2-popup .ss-guide')).toBeVisible();
    await expect(page.locator('#ssHelp')).toHaveCount(0);                  // the settings panel closed
    await page.evaluate(() => Swal.close());
  }
});
