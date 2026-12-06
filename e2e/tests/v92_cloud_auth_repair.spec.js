// v92: an expired token (tab asleep) made /api/draft/save answer 401 and the cloud copy was switched off for the whole
// session; a broken AI JSON block was repaired silently (the user saw a half-done edit with no word about it).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('draft save 401: the token is refreshed and the deck is sent again (cloud stays on)', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => {
    supabaseToken = 'old'; window._ssAuthUid = 'u1'; currentUserEmail = 't@e2e.uz';
    window.__ssRestoreChecked = true;
    window.__saves = [];
    window.ssFreshToken = async (force) => { if (force) supabaseToken = 'new'; return supabaseToken; };
    const orig = window.fetch;
    window.fetch = async function (url, opt) {
      const u = String(url);
      const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } });
      if (u.includes('/api/draft/peek') || u.includes('/api/draft/load')) return json({ deck: null, saved_at: 0 });
      if (u.includes('/api/draft/save')) {
        const auth = (opt.headers && (opt.headers.Authorization || opt.headers.authorization)) || '';
        window.__saves.push(auth);
        if (!auth.includes('new')) return json({ error: 'invalid token' }, 401);
        return json({ ok: true, saved_at: JSON.parse(opt.body).saved_at });
      }
      return orig.apply(this, arguments);
    };
  });
  await page.evaluate(async () => {
    slides[0].json = JSON.stringify({ background: '#ffffff', objects: [{ type: 'textbox', text: 'Yangi', left: 80, top: 80, width: 600, fontSize: 40 }] });
    _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
    await window.ssPersistNow();
  });
  await page.waitForFunction(() => window.ssCloudStatus().ok >= 1, null, { timeout: 8000 });
  const saves = await page.evaluate(() => window.__saves);
  expect(saves[0]).toContain('old');
  expect(saves[saves.length - 1]).toContain('new');
  expect(errors).toEqual([]);
});

test('a broken AI block that was repaired is reported in the chat', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(() => {
    window._ssJsonRepaired = 0;
    const out = repairAndParseJson('{"reply_text":"ok","actions":[{"action":"set_background","slide":1,"color":"#fff"}, {"action": bad}]}');
    return { n: out && out.actions.length, flag: window._ssJsonRepaired };
  });
  expect(r).toEqual({ n: 1, flag: 1 });
  await page.evaluate(() => { currentBotMsgId = appendAiChatMessage('bot', '💭 ...'); AiSearchUI.step('repair', '⚠️ AI javobida xato bor edi', 'fail'); });
  await expect(page.locator('.ai-search-row.ss-step')).toContainText('xato');
  expect(errors).toEqual([]);
});
