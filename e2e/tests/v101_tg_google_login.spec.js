// v101: Google refuses sign-in inside Telegram («403 disallowed_useragent»), so the login buttons there failed.
// In the Mini App the site now opens in the phone's real browser and starts the Google sign-in there.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('Google login inside the Telegram Mini App opens the real browser instead', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const opened = [];
    let oauth = 0;
    window.Telegram = window.Telegram || {};
    window.Telegram.WebApp = Object.assign(window.Telegram.WebApp || {}, { initData: 'query_id=1', openLink: (u) => opened.push(u) });
    supabaseClient = { auth: { getSession: async () => ({ data: { session: null } }), signInWithOAuth: async () => { oauth++; return { data: { url: 'about:blank' } }; } } };
    window._ssLoginBusy = 0;
    await handleGoogleLogin();
    return { opened, oauth, href: location.href };
  });
  expect(r.opened.length).toBe(1);
  expect(r.opened[0]).toMatch(/\/\?login=google$/);
  expect(r.oauth).toBe(0);                     // no Google page inside Telegram
});
