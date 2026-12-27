// v130: Pro designs, ready slides, background photo + theme, colours follow the theme, a server restart does not lose the question
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('every Pro theme draws its art: strong on the cover, faint on a content slide', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(async () => {
    const out = [];
    for (const id of SS_PRO.ids) {
      const t = async (text, n) => { const a = []; for (let i = 0; i < n; i++) a.push((await parseElementToFabric({ type: 'text', text, left: 60, top: 60 + i * 60, width: 400, height: 50, fontSize: 30 })).toObject(SERIALIZE_PROPS)); return a; };
      slides = [{ json: JSON.stringify({ objects: await t('Muqova', 1) }) }, { json: JSON.stringify({ objects: await t('Matn', 3) }) }];
      for (const i of [0, 1]) await SS_THEMES.applyToSlideJson(i, SS_THEMES.THEMES[id]);
      const art = slides.map((s) => JSON.parse(s.json).objects.filter((o) => o.ssRole === 'bgdecor'));
      out.push({ id, n: art.map((a) => a.length), op: art.map((a) => Math.max(...a.map((o) => o.opacity))), kb: Math.max(...slides.map((s) => s.json.length)) / 1024, bad: /NaN|undefined/.test(slides[0].json + slides[1].json) });
    }
    return out;
  });
  expect(r.length).toBe(32);
  for (const x of r) {
    expect(x.n[0], x.id).toBeGreaterThan(0);
    expect(x.op[0], x.id).toBeGreaterThan(x.op[1]);
    expect(x.op[1], x.id).toBeLessThanOrEqual(0.3);
    expect(x.kb, x.id).toBeLessThan(45);
    expect(x.bad, x.id).toBe(false);
  }
  expect(errors).toEqual([]);
});

test("the AI's background photo stays when set_theme comes last, with a thin sheet and a panel under the text", async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async (png) => {
    const bg = () => slides.map((s) => { const j = JSON.parse(s.json); return { photo: !!j.backgroundImage, veil: (j.objects || []).filter((o) => o.ssRole === 'bgdecor').map((o) => o.opacity), fill: j.background }; });
    const el = [{ type: 'text', text: 'Matn', left: 60, top: 60, width: 400, height: 50, fontSize: 30 }];
    await executeAiCommands([{ action: 'replace_slide', slide: 1, background: '#14181F', elements: el }, { action: 'insert_slide', after: 1, background: '#14181F', elements: el },
      { action: 'set_background_url', slide: 2, url: png }, { action: 'set_background_url', slide: 1, url: png }, { action: 'set_theme', theme: 'neural', target: 'all' }]);
    saveCurrentSlideState();
    const last = bg();
    await executeAiCommands([{ action: 'set_theme', theme: 'market', target: 'all' }, { action: 'insert_slide', after: 2, background: '#F6F8FC', elements: el }, { action: 'set_theme', theme: 'market', target: 'all' }, { action: 'set_background_url', slide: 3, url: png }]);
    saveCurrentSlideState();
    const after = bg();
    await SS_THEMES.apply('clean', 'all');                 // the user picks a theme by hand: the theme's own background
    return { last, after, hand: bg() };
  }, PNG);
  expect(r.last.map((x) => x.photo)).toEqual([true, true]);
  expect(r.last[0].veil.length).toBe(1); expect(r.last[0].veil[0]).toBeGreaterThan(0.6);       // the cover: a colour that melts away
  expect(r.last[1].veil).toEqual([0.18, 0.86]);          // v137: a thin sheet and a panel under the text only
  expect(r.after[2].photo).toBe(true);
  expect(r.after[2].veil).toEqual([0.18, 0.86]);
  expect(r.hand.every((x) => !x.photo)).toBe(true);
});

test('ready slides: one tap adds a finished slide in the theme of the deck', async ({ page }) => {
  test.setTimeout(150_000);                                // 34 slides are built one after another
  const errors = await openEditor(page);
  await page.evaluate(() => SS_THEMES.apply('chip', 'all'));
  const n = await page.evaluate(() => slides.length);
  await page.evaluate(() => SS_KIT.openMenu());
  await page.locator('#ssKitMenu [data-tab="slides"]').click();
  await expect(page.locator('#ssKitMenu [data-layout]')).toHaveCount(34);
  await page.locator('#ssKitMenu [data-layout="flow4"]').click();
  await page.waitForFunction((n) => slides.length === n + 1 && canvas.getObjects().length > 12, n);
  const all = await page.evaluate(async () => {
    const res = [];
    for (const l of SS_PRO.LAYOUTS) {
      await SS_PRO.insertSlide(l[0]);
      const o = canvas.getObjects().filter((x) => x.ssRole !== 'bgdecor');
      const box = o.map((x) => x.getBoundingRect(true, true));
      res.push({ id: l[0], n: o.length, out: box.filter((b) => b.left < -2 || b.top < -2 || b.left + b.width > 962 || b.top + b.height > 542).length, bg: canvas.backgroundColor });
    }
    return res;
  });
  for (const x of all) { expect(x.n, x.id).toBeGreaterThan(1); expect(x.out, x.id).toBe(0); expect(x.bg, x.id).toBe('#0A1124'); }
  expect(errors).toEqual([]);
});

test('cards, their text and a grouped card take the colours of the new theme', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    await SS_THEMES.apply('neural', 'one');
    await SS_PRO.insertSlide('three');
    await SS_KIT.insert('feature_card');
    await SS_THEMES.apply('market', 'one');
    const flat = []; canvas.getObjects().forEach((o) => (o.type === 'group' && o.ssKit ? o.getObjects() : [o]).forEach((x) => flat.push(x)));
    return { frames: flat.filter((o) => o.ssRole === 'frame').map((o) => o.fill), titles: flat.filter((o) => o.ssRole === 'title').map((o) => o.fill), body: flat.filter((o) => o.ssRole === 'body').map((o) => o.fill) };
  });
  expect(r.frames.length).toBe(4);
  expect(new Set(r.frames)).toEqual(new Set(['#FFFFFF']));
  expect(new Set(r.titles)).toEqual(new Set(['#0B2145']));
  expect(new Set(r.body)).toEqual(new Set(['#475A78']));
});

test('the server restarts before the first word: the question is sent again once, nothing spins', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    supabaseToken = 'devtok';
    const sent = [];
    window._ssAiReq = { id: 'r9' };
    window._ssLastAiPayload = { type: 'chat', request_id: 'r9', prompt: 'Kosmos haqida' };
    _streamCtx = { id: 'c9', prompt: 'Kosmos haqida' };
    currentBotMsgId = appendAiChatMessage('bot', '💭');
    startAiStream();
    AiSearchUI.start && AiSearchUI.start('mars rover', 'photo');
    socket.onclose();
    const spin = document.querySelectorAll('.ai-search-row.searching').length, st = !!window._ssResumeState();
    const real = socket;
    socket = { readyState: 1, send: (s) => sent.push(JSON.parse(s)), close() {} };
    const none = () => _ssOnResumeMessage({ type: 'resume_none', request_id: 'r9' });
    none(); none();                                          // another worker may still know it: asked again, not sent again
    const early = sent.filter((x) => x.type === 'chat').length;
    none();
    const streaming = isAiStreaming;
    socket.onclose = real.onclose; real.onclose = null;
    socket.onclose();                                       // it goes down again: no second automatic try
    socket = { readyState: 1, send: (s) => sent.push(JSON.parse(s)), close() {} };
    none(); none(); none();
    return { early, spin, st, streaming, chats: sent.filter((x) => x.type === 'chat').length };
  });
  expect(r).toEqual({ early: 0, spin: 0, st: true, streaming: true, chats: 1 });
});

test('PowerPoint file: the art, the cards and the links are native shapes', async ({ page }) => {
  test.skip(!process.env.E2E_LIBS, 'needs PptxGenJS (E2E_LIBS)');
  await openEditor(page);
  await page.evaluate(async () => { await SS_THEMES.apply('girih', 'one'); await SS_PRO.insertSlide('mind4'); });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.evaluate(() => exportPPTX())]);
  const b64 = require('fs').readFileSync(await dl.path()).toString('base64');
  const xml = await page.evaluate(async (b) => {
    const z = await JSZip.loadAsync(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
    return z.file('ppt/slides/slide2.xml').async('string');
  }, b64);
  expect((xml.match(/<a:custGeom>/g) || []).length).toBeGreaterThanOrEqual(8);     // 4 art layers + 4 links
  expect((xml.match(/<p:pic>/g) || []).length).toBe(0);
  expect(xml).toContain('Georgia');
});

test('one tap: the AI gets a request for the open slide only and the typed draft stays', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => { document.getElementById('aiSidebarInput').value = 'mening matnim'; window.sent = []; window.__o = window.sendSidebarAiPrompt;
    window.sendSidebarAiPrompt = async () => { const i = document.getElementById('aiSidebarInput'); window.sent.push(i.value); i.value = ''; }; });
  await page.evaluate(() => SS_KIT.openMenu());
  await page.locator('#ssKitMenu [data-tab="slides"]').click();
  await expect(page.locator('#ssKitMenu [data-morph]')).toHaveCount(5);
  await page.locator('#ssKitMenu [data-morph="table"]').click();
  const r = await page.evaluate(() => ({ sent: window.sent, draft: document.getElementById('aiSidebarInput').value, open: document.getElementById('aiSidebar').classList.contains('open') }));
  expect(r.sent.length).toBe(1);
  expect(r.sent[0]).toMatch(/^1-slaydning .*jadval/);
  expect(r.draft).toBe('mening matnim');
  expect(r.open).toBe(true);
});

test('a 4:3 background photo is cut to the slide, not stretched', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, 400, 300); x.fillStyle = '#ff0000'; x.fillRect(150, 100, 100, 100);       // a square
    await executeAiCommands([{ action: 'set_background_url', slide: 1, url: c.toDataURL('image/png') }]);
    const b = JSON.parse(slides[0].json).backgroundImage;
    return { ratio: b.scaleX / b.scaleY };
  });
  expect(r.ratio).toBeGreaterThan(0.97);
  expect(r.ratio).toBeLessThan(1.03);
});
