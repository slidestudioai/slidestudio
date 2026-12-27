// v136: the simple templates of hand-made slides: colours, tidy blocks, readable letters
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

const deck = (id, extra) => [id, extra || {}];
async function build(page, a) {
  await page.evaluate(async ([id, extra]) => {
    const K = (item, d) => Object.assign({ type: 'kit', item, left: 0, top: 0, width: 960, height: 540 }, id ? { style: id } : {}, extra, d);
    const t = "Bitta aniq vazifani bajarishga moslashgan tizim. Tarjimon, tavsiya tizimlari va chat-botlar shu turga kiradi.", four = ['Tor intellekt', 'Umumiy intellekt', 'Super intellekt', 'Gibrid tizimlar'].map((q, i) => ({ title: q, text: [t, t.slice(0, 60), t + ' Ular har kuni ishlatiladi.', t.slice(0, 80)][i] }));
    const S = [K('hand_cover', { title: "Sun'iy intellekt va uning jamiyatdagi o'rni", text: 'Mustaqil ish', author: 'Bajardi: talaba' }), K('hand_text', { title: 'Reja', numbered: true, items: ['1. Kirish', 'Tarixi', 'Turlari', 'Xulosa'] }),
      K('hand_text', { title: 'Kirish', items: Array(6).fill(t) }), K('hand_blocks', { title: 'Turlari', items: four }), K('hand_blocks', { title: 'Juda uzun sarlavha: ' + t.slice(0, 90), items: four.slice(0, 2) })];
    const cmd = S.map((e, i) => i ? { action: 'insert_slide', after: i, background: '#FFFFFF', elements: [e] } : { action: 'replace_slide', slide: 1, background: '#FFFFFF', elements: [e] });
    if (id) cmd.push({ action: 'set_theme', theme: id, target: 'all' });
    await executeAiCommands(cmd); await new Promise((r) => setTimeout(r, 700)); saveCurrentSlideState();
  }, a);
}
// the contrast of every text with what lies under it, overlaps, the page box
const check = (page) => page.evaluate(() => {
  const lum = (h) => { const c = [1, 3, 5].map((i) => { const v = parseInt(h.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const bad = [];
  slides.forEach((s, n) => {
    const j = JSON.parse(s.json), o = j.objects.filter((x) => x.ssRole !== 'bgdecor'), box = (x) => ({ l: x.left, t: x.top, r: x.left + x.width * x.scaleX, b: x.top + x.height * x.scaleY });
    o.forEach((x, i) => {
      if (!/text/i.test(x.type)) return;
      const b = box(x), cx = (b.l + b.r) / 2, cy = (b.t + b.b) / 2; let under = j.background;
      o.slice(0, i).forEach((q) => { const c = box(q); if (!/text/i.test(q.type) && cx > c.l && cx < c.r && cy > c.t && cy < c.b) under = q.fill; });
      const a = lum(x.fill), d = lum(under), k = (Math.max(a, d) + 0.05) / (Math.min(a, d) + 0.05);
      if (k < 4.3) bad.push([n, x.text.slice(0, 12), x.fill, under, +k.toFixed(1)]);
      if (b.l < 20 || b.r > 940 || b.b > 526) bad.push([n, 'out', x.text.slice(0, 12), Math.round(b.b)]);
      o.slice(i + 1).forEach((q) => { if (!/text/i.test(q.type)) return; const c = box(q); if (b.l + 2 < c.r && c.l + 2 < b.r && b.t + 3 < c.b && c.t + 3 < b.b) bad.push([n, 'over', x.text.slice(0, 10), q.text.slice(0, 10)]); });
    });
  });
  const four = JSON.parse(slides[3].json).objects.filter((x) => x.ssRole === 'hand_body').map((x) => x.fontSize);
  return { bad, sizes: new Set(four).size, min: Math.min(...four), bg: JSON.parse(slides[2].json).background, decor: JSON.parse(slides[2].json).objects.filter((x) => x.ssRole === 'bgdecor').length };
});

for (const part of [['tidy_blue', 'tidy_green', 'tidy_red', 'tidy_teal', 'tidy_violet'], ['tidy_orange', 'tidy_navy', 'tidy_brown', 'tidy_dark', 'tidy_pink']]) {
  test('templates are coloured, readable and tidy: ' + part.join(' '), async ({ page }) => {
    test.setTimeout(120_000);
    const errors = await openEditor(page);
    for (const id of part) {
      await page.evaluate(() => { slides.length = 1; executedActionSignatures.clear(); switchSlide(0); });
      await build(page, deck(id));
      const r = await check(page);
      expect(r.bad, id).toEqual([]);
      expect(r.sizes, id).toBe(1); expect(r.min, id).toBeGreaterThanOrEqual(17);
      expect(r.decor, id).toBeGreaterThan(0);
      expect(r.bg, id).toBe(await page.evaluate((k) => SS_THEMES.THEMES[k].bg, id));
    }
    expect(errors).toEqual([]);
  });
}

test('another template or a Pro design recolours the deck', async ({ page }) => {
  test.setTimeout(90_000);
  await openEditor(page);
  await build(page, deck('tidy_blue'));
  for (const id of ['tidy_dark', 'market', 'atom', 'tidy_pink']) {
    await page.evaluate(async (k) => { await SS_THEMES.apply(k, 'all'); saveCurrentSlideState(); }, id);
    expect((await check(page)).bad.filter((b) => typeof b[4] === 'number'), id).toEqual([]);
  }
});

test('plain: black letters on a white page', async ({ page }) => {
  await openEditor(page);
  await build(page, deck('', { plain: true }));
  const fills = await page.evaluate(() => [...new Set(slides.flatMap((s) => JSON.parse(s.json).objects.map((o) => o.fill)))]);
  expect(fills).toEqual(['#111111']);
});

test('the menu shows the simple templates in their own section; a table of a template fills the page', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => SS_KIT.openMenu());
  await page.locator('#ssKitMenu [data-tab="themes"]').click();
  await page.locator('#ssKitMenu [data-section="simple"]').click();
  await expect(page.locator('#ssKitMenu [data-theme]')).toHaveCount(10);
  const h = await page.evaluate(async () => { const t = (style) => parseElementToFabric({ type: 'table', style, left: 48, top: 130, width: 864, height: 360, fontSize: 24, rows: [['A', 'B'], ['1', '2'], ['3', '4'], ['5', '6'], ['7', '8']] }); return [(await t('tidy_red')).height, (await t('market')).height]; });
  expect(h[0]).toBeGreaterThan(300); expect(h[0]).toBeLessThanOrEqual(364); expect(h[1]).toBeLessThan(h[0]);
});
