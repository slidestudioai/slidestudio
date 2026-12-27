// v135: 32 Pro designs in sections, five calm blocks (compare, bento, metrics, roadmap, cycle)
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('the sections show only their designs; one tap applies one', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => SS_KIT.openMenu());
  await page.locator('#ssKitMenu [data-tab="themes"]').click();
  await expect(page.locator('#ssKitMenu [data-section]')).toHaveCount(8);
  const r = await page.evaluate(() => { const g = SS_PRO.groups.flatMap((x) => x[2]); return { lost: SS_PRO.ids.filter((i) => !g.includes(i)), bad: g.filter((i) => !SS_THEMES.THEMES[i]), lays: SS_PRO.LAYOUTS.map((l) => l[0]).filter((i) => SS_PRO.layoutGroups.filter((x) => x[1].includes(i)).length !== 1) }; });
  expect(r).toEqual({ lost: [], bad: [], lays: [] });
  await page.locator('#ssKitMenu [data-section="culture"]').click();
  await expect(page.locator('#ssKitMenu [data-theme]')).toHaveCount(6);
  await page.locator('#ssKitMenu [data-theme="atlas"]').click();
  await page.waitForFunction(() => SS_THEMES.current() === 'atlas');
  await expect(page.locator('#ssKitMenu [data-section="culture"]')).toHaveClass(/on/);
  expect(errors).toEqual([]);
});

test('new blocks: long and short texts stay inside the block and do not lie on each other', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(() => {
    const out = [], long = "Venoz qon o'pkaga boradi, kislorod bilan to'yinadi va yurakka qaytadi", side = (k, t) => ({ title: 'An\'anaviy ta\'lim usuli', items: Array(k).fill(t) });
    for (const style of ['glass', 'atom', 'arch', 'matrix']) for (const [item, max, min] of [['compare', 2, 2], ['bento', 5, 1], ['metrics', 4, 1], ['roadmap', 6, 2], ['cycle', 6, 2]]) for (let k = min; k <= max; k++) for (const t of ['Qisqa.', long]) {
      const items = item === 'compare' ? [side(5, t), side(3, t)] : Array(k).fill({ title: t === long ? 'Yurak qisqarishi bosqichi' : 'Yurak', text: t, number: item === 'metrics' ? '1 250 000' : undefined });
      const o = { type: 'kit', item, style, left: 48, top: 150, width: 864, height: item === 'metrics' ? 250 : 340, title: 'Yurak sikli', items };
      const p = SS_KIT.expand(o), tx = p.filter((q) => q.type === 'text'), hit = [];
      p.forEach((q) => { if (q.type === 'text' && (q.left < 47 || q.top < 149 || q.left + q.width > 913 || q.top + q.height > o.top + o.height + 3)) hit.push('out ' + q.text.slice(0, 12) + ' ' + Math.round(q.top + q.height)); });
      tx.forEach((a, i) => tx.slice(i + 1).forEach((b) => { if (a.left + 2 < b.left + b.width && b.left + 2 < a.left + a.width && a.top + 3 < b.top + b.height && b.top + 3 < a.top + a.height) hit.push('over ' + a.text.slice(0, 10) + '/' + b.text.slice(0, 10)); }));
      const small = Math.min(...tx.filter((q) => q.ssRole === 'body').map((q) => q.fontSize), 99);
      if (hit.length || /NaN|undefined/.test(JSON.stringify(p)) || small < 11) out.push([item, k, style, t.length, small, hit.slice(0, 3)]);
    }
    return out;
  });
  expect(r).toEqual([]);
  expect(errors).toEqual([]);
});

test('the AI path keeps the numbers of a road and a ring readable; a new design recolours the blocks', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const items = ['Reja', 'Loyiha', 'Sinov', 'Natija'].map((t) => ({ title: t, text: 'Qisqa izoh matni.' })), out = {};
    const el = (item) => [{ type: 'kit', item, style: 'reef', left: 48, top: 145, width: 864, height: 350, title: 'Ish', items }];
    await executeAiCommands([{ action: 'replace_slide', slide: 1, background: '#06283A', elements: el('roadmap') }, { action: 'insert_slide', after: 1, background: '#06283A', elements: el('cycle') }, { action: 'set_theme', theme: 'reef', target: 'all' }]);
    const get = (role, k) => slides.map((s) => JSON.parse(s.json).objects.filter((o) => o.ssRole === role && /text/i.test(o.type)).map((o) => o[k]));
    out.fs = Math.min(...get('number', 'fontSize').flat());
    await SS_THEMES.apply('medic', 'all'); saveCurrentSlideState();
    out.titles = [...new Set(get('title', 'fill').flat())];
    return out;
  });
  expect(r.fs).toBeGreaterThanOrEqual(17);
  expect(r.titles).toEqual(['#4A1020']);
});
