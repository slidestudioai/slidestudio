// v132: the chat status is one line that opens; steps in order, one row for all changes; cards and flow boxes are filled
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

async function deck(page) {
  await page.evaluate(async () => {
    const wait = (ms) => new Promise((k) => setTimeout(k, ms)), say = (d) => socket.onmessage({ data: JSON.stringify(d) });
    try { SSI18n.set('uz'); } catch (e) {}
    currentBotMsgId = appendAiChatMessage('bot', '💭'); startAiStream(); window._ssSlidesDone = 0;
    say({ type: 'stage', n: 1 }); await wait(30);
    say({ type: 'stage', n: 2 });
    for (const q of ['milky way', 'earth from space', 'yuri gagarin']) { AiSearchUI.start(q, 'photo'); AiSearchUI.done(q, 'photo', 8); }
    AiSearchUI.step('vision', '👁 Tekshirildi: 18 ta rasm', 'ok');
    say({ type: 'stage', n: 3, total: 4 }); await wait(30);
  });
}

test('status: closed line, ordered steps, one «changed» row', async ({ page }) => {
  const errors = await openEditor(page);
  await deck(page);
  const head = page.locator('.asr-head');
  await expect(head).toHaveCount(1);
  await expect(head).toContainText('3/4');
  await expect(page.locator('.ai-search-row:visible')).toHaveCount(0);
  await page.evaluate(async () => {
    const el = (t) => [{ type: 'text', text: t, left: 60, top: 60, width: 300, height: 40 }];
    await executeAiCommands([{ action: 'replace_slide', slide: 1, elements: el('A') }]);
    for (let i = 1; i < 4; i++) await executeAiCommands([{ action: 'insert_slide', after: i, elements: el('S' + i) }]);
    await executeAiCommands([{ action: 'set_theme', theme: 'orbit', target: 'all' }]);
    isAiStreaming = false;
  });
  await expect(head).toContainText('Tayyor (3 ta qidiruv, 4 slayd)', { timeout: 8000 });
  await expect(page.locator('.ai-search-row:visible')).toHaveCount(0);
  await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  const rows = await page.locator('.ai-search-row .asr-text').allInnerTexts();
  expect(rows.map((t) => (/^(\d)\/4/.exec(t) || [])[1] || (/^«/.test(t) ? 'q' : /Tekshirildi/.test(t) ? 'v' : 'e'))).toEqual(['1', '2', 'q', 'q', 'q', 'v', '3', 'e', '4']);
  expect(rows[7]).toBe("O'zgartirildi: 4 ta varoq");
  const size = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.ai-search-row .asr-text')).fontSize));
  expect(size).toBeGreaterThanOrEqual(12); expect(size).toBeLessThanOrEqual(13);
  await head.click();
  await expect(page.locator('.ai-search-row:visible')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('status: a problem stays visible in the closed line, «stop» is not «ready»', async ({ page }) => {
  await openEditor(page);
  await deck(page);
  await page.evaluate(() => { AiSearchUI.step('repair', '⚠️ AI javobida xato bor edi', 'fail'); AiSearchUI.stopAll(); isAiStreaming = false; AiSearchUI.refresh(); });
  await expect(page.locator('.asr-head')).toContainText("To'xtatildi");
  await expect(page.locator('.ai-search-row:visible')).toHaveCount(1);
  await expect(page.locator('.ai-search-row:visible')).toContainText('xato');
});

test('cards and flow: bigger equal text, no half-empty boxes, nothing goes out', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(() => {
    const st = 'orbit', head = { type: 'kit', item: 'header', style: st, left: 48, top: 36, width: 864, height: 92, title: 'Galaktikalar', number: 7 };
    const cards = (h, long) => [['Somon yo\'li', "Bizning galaktikamiz, diametri 100 ming yorug'lik yili."], ['Turlari', "Spiral, elliptik va noto'g'ri galaktikalar mavjud."], ['Kuzatish', long || 'Hubble va Webb teleskoplari milliardlab galaktikani suratga olgan.']]
      .map((t, i) => ({ type: 'kit', item: 'feature_card', style: st, left: 48 + i * 296, top: 160, width: 272, height: h, title: t[0], text: t[1], icon: 'lucide:star' }));
    const look = (list, frame) => {
      const o = ssFixCardLayout(list), f = o.filter((e) => e.ssRole === frame), tx = o.filter((e) => e.ssRole === 'body' || e.ssRole === 'title' && e.top > 140);
      const fill = f.map((b) => Math.max(...tx.filter((t) => t.left >= b.left && t.left < b.left + b.width).map((t) => t.top + t.height)) - b.top).map((v, i) => v / f[i].height);
      return { fs: [...new Set(o.filter((e) => e.ssRole === 'body').map((e) => e.fontSize))], fill: Math.max(...fill), h: [...new Set(f.map((b) => b.height))].length, bottom: Math.max(...f.map((b) => b.top + b.height)) };
    };
    const flow = { type: 'kit', item: 'flow', style: st, left: 48, top: 160, width: 864, height: 300, items: [['Katta portlash', "13,8 milliard yil avval koinot paydo bo'ldi."], ['Kengayish', 'Fazo doimiy ravishda kengayib bormoqda.'], ['Uzoqlashish', 'Galaktikalar tobora uzoqlashmoqda.'], ['Qizil siljish', 'Hubble qonuni kengayishni isbotlaydi.']].map((x) => ({ title: x[0], text: x[1] })) };
    return { c: look([head, ...cards(300)], 'frame'), long: look([head, ...cards(300, 'Juda uzun matn, unda juda ko\'p tafsilot bor. '.repeat(7))], 'frame'), f: look([head, flow], 'node') };
  });
  expect(r.c.fs.length).toBe(1); expect(r.c.fs[0]).toBeGreaterThan(20); expect(r.c.fill).toBeGreaterThan(0.8);
  expect(r.f.fs.length).toBe(1); expect(r.f.fs[0]).toBeGreaterThan(16); expect(r.f.fill).toBeGreaterThan(0.8);
  for (const x of [r.c, r.f, r.long]) { expect(x.fill).toBeLessThanOrEqual(1.01); expect(x.h).toBe(1); expect(x.bottom).toBeLessThanOrEqual(500); }
});
