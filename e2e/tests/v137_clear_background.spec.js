// v137: a photo behind a slide stays clear; a soft panel lies only under the letters («rasmni juda xiralashtirib yuboryapti»)
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('the background photo is clear, every text on it stands on a panel', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await openEditor(page);
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 960; c.height = 540; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 540);
    g.addColorStop(0, '#3b82c4'); g.addColorStop(0.5, '#d9e6ee'); g.addColorStop(0.5, '#3f7d3a'); g.addColorStop(1, '#1f4a1d'); x.fillStyle = g; x.fillRect(0, 0, 960, 540);
    for (let i = 0; i < 9; i++) { x.fillStyle = i % 2 ? '#7a2f1f' : '#e0b05a'; x.fillRect(40 + i * 105, 150 + (i % 3) * 30, 70, 160); } return c.toDataURL('image/jpeg', 0.9);
  });
  const li = ["Model qanchalik ko'p va xilma-xil ma'lumot ko'rsa, shunchalik aniqroq ishlaydi.", "Bir xil turdagi ma'lumot yetarli emas: rasmlar, matnlar va raqamlar aralash bo'lishi kerak.", "Ma'lumot sifatsiz bo'lsa, model ham noto'g'ri xulosa chiqaradi."];
  for (const [id, item] of [['tidy_blue', 'hand_text'], ['tidy_dark', 'hand_text'], ['market', 'big_quote'], ['chip', 'open_list']]) {
    const r = await page.evaluate(async ([id, item, li, png]) => {
      const K = (o) => Object.assign({ type: 'kit', style: id }, o), full = { left: 0, top: 0, width: 960, height: 540 };
      const el = item === 'hand_text' ? [K({ item, ...full, title: "O'qitish uchun ma'lumot kerak", items: li })] : item === 'big_quote' ? [K({ item, left: 80, top: 110, width: 800, height: 320, text: li[2], author: 'Tadqiqotchi' })]
        : [K({ item: 'header', left: 48, top: 36, width: 864, height: 92, eyebrow: 'XULOSA', title: "Uchta asosiy fikr", number: 2 }), K({ item, left: 48, top: 150, width: 864, height: 330, items: li.map((t, i) => ({ title: 'Fikr ' + (i + 1), text: t })) })];
      slides.length = 1; executedActionSignatures.clear(); switchSlide(0);
      await executeAiCommands([{ action: 'insert_slide', after: 1, background: '#FFFFFF', elements: el }, { action: 'set_background_url', slide: 2, url: png }, { action: 'set_theme', theme: id, target: 'all' }]);
      switchSlide(1); await new Promise((k) => setTimeout(k, 900));
      const objs = JSON.parse(slides[1].json).objects, veil = objs.filter((o) => o.ssRole === 'bgdecor'), panels = veil.slice(1).map((o) => ({ l: o.left, t: o.top, r: o.left + o.width, b: o.top + o.height }));
      const area = panels.reduce((s, p) => s + (p.r - p.l) * (p.b - p.t), 0) / (960 * 540);
      const bare = objs.filter((o) => /text/i.test(o.type) && !objs.some((q) => ['accent', 'dot', 'frame'].includes(q.ssRole) && o.left >= q.left - 60 && o.top >= q.top - 4 && o.top < q.top + q.height && q.height > 30));
      const lost = bare.filter((o) => { const x = o.textAlign === 'center' ? o.left + o.width / 2 : o.left + 4; return !panels.some((p) => x > p.l && x < p.r && o.top > p.t - 8 && o.top + o.height < p.b + 8); }).map((o) => o.text.slice(0, 15));
      return { photo: !!JSON.parse(slides[1].json).backgroundImage, sheet: veil[0].opacity, n: panels.length, area, lost };
    }, [id, item, li, png]);
    if (process.env.SHOW) await page.locator('.canvas-container').first().screenshot({ path: `${process.env.SHOW}/bg_${id}.png` });
    expect(r.photo, id).toBe(true); expect(r.sheet, id).toBeLessThan(0.3); expect(r.n, id).toBeGreaterThan(0);
    expect(r.area, id).toBeLessThan(0.8); expect(r.lost, id).toEqual([]);
  }
  expect(errors).toEqual([]);
});
