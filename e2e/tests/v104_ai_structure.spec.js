// v104: the AI plans with the deck's STRUCTURE.
//  - every slide in the deck map has title / role (cover · agenda · body · conclusion) / layout;
//  - an insert_slide aimed at the END of a deck that ends with a closing slide goes BEFORE it (the slide numbers the
//    AI used later in the same reply follow it); «oxiriga» in the request keeps the end;
//  - a picture the AI drops over a text moves into free space;
//  - {"type":"icon"} renders a light SVG vector (Iconify) in the asked colour; the «Shakllar» menu has an icon search.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

const T = (text, top, size, extra) => Object.assign({ type: 'text', text, left: 48, top, width: 864, height: Math.round(size * 1.4), fontSize: size, fill: '#111827' }, extra || {});
const card = (left) => ({ type: 'rect', left, top: 150, width: 270, height: 300, fill: '#EEF2FF', rx: 16, ry: 16 });

async function deck(page) {
  await page.evaluate(async ([T1, T2, T3, T4]) => {
    await executeAiCommands({ actions: [
      { action: 'replace_slide', slide: 1, background: '#ffffff', elements: [T1] },
      { action: 'insert_slide', after: 1, background: '#ffffff', elements: T2 },
      { action: 'insert_slide', after: 2, background: '#ffffff', elements: T3 },
      { action: 'insert_slide', after: 3, background: '#ffffff', elements: [T4] },
    ] });
    // a NEW reply: the deck above was made by an earlier one
    window._aiTurnId = (window._aiTurnId || 0) + 1;
  }, [T('Quyosh energiyasi', 200, 56),
      [T('Afzalliklari', 40, 40), card(48), Object.assign(card(345), {}), card(642)],
      [T('Qanday ishlaydi', 40, 40), T('Panel quyosh nurini elektrga aylantiradi. Invertor tok turini o\u2018zgartiradi. Akkumulyator energiyani saqlaydi.', 130, 22)],
      T('Xulosa', 220, 52)]);
}
const titles = (page) => page.evaluate(() => extractDeckStateMap().map((s) => s.title));

test('the deck map carries title / role / layout of every slide', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await deck(page);
  const m = await page.evaluate(() => extractDeckStateMap().map((s) => ({ t: s.title, r: s.role, l: s.layout })));
  expect(m.map((x) => x.r)).toEqual(['cover', 'body', 'body', 'conclusion']);
  expect(m[0]).toEqual({ t: 'Quyosh energiyasi', r: 'cover', l: 'hero' });
  expect(m[1].l).toBe('cards_3');
  expect(m[2].l).toBe('text_list');
  expect(m[3].t).toBe('Xulosa');
});

test('«add 2 slides» aimed at the end goes before «Xulosa»; media for the new slide follows it', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await deck(page);
  await page.evaluate(async () => {
    window._ssLastAiPayload = { prompt: '2 ta slayd qo\u2018sh' };
    await executeAiCommands({ actions: [
      { action: 'insert_slide', after: 4, background: '#ffffff', elements: [{ type: 'text', text: 'Narxi', left: 48, top: 40, width: 864, height: 56, fontSize: 40 }] },
      { action: 'insert_slide', after: 5, background: '#ffffff', elements: [{ type: 'text', text: 'Kelajagi', left: 48, top: 40, width: 864, height: 56, fontSize: 40 }] },
      { action: 'set_background', slide: 5, color: '#FEF3C7' },   // the AI's slide 5 = its 1st new slide («Narxi»)
      { action: 'set_background', slide: 6, color: '#DCFCE7' },   // the AI's slide 6 = «Kelajagi»
    ] });
  });
  expect(await titles(page)).toEqual(['Quyosh energiyasi', 'Afzalliklari', 'Qanday ishlaydi', 'Narxi', 'Kelajagi', 'Xulosa']);
  // the numbers the AI used follow the moved slides; «Xulosa» kept its own background
  const bg = await page.evaluate(() => slides.map((s) => JSON.parse(s.json).background));
  expect(bg[3]).toBe('#FEF3C7');
  expect(bg[4]).toBe('#DCFCE7');
  expect(bg[5]).toBe('#ffffff');
});

test('«oxiriga qo\u2018sh» keeps the end', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await deck(page);
  await page.evaluate(async () => {
    window._ssLastAiPayload = { prompt: 'oxiriga savollar slaydini qo\u2018sh' };
    await executeAiCommands({ actions: [{ action: 'insert_slide', after: 4, background: '#ffffff', elements: [{ type: 'text', text: 'Savollar?', left: 48, top: 200, width: 864, height: 70, fontSize: 52 }] }] });
  });
  expect((await titles(page)).slice(-2)).toEqual(['Xulosa', 'Savollar?']);
});

test('a new deck built in one reply keeps its own order', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  await page.evaluate(async () => {
    window._aiTurnId = (window._aiTurnId || 0) + 1;
    window._ssLastAiPayload = { prompt: '4 ta slayd' };
    const t = (s) => [{ type: 'text', text: s, left: 48, top: 200, width: 864, height: 70, fontSize: 52 }];
    await executeAiCommands({ actions: [
      { action: 'replace_slide', slide: 1, background: '#ffffff', elements: t('Mavzu') },
      { action: 'insert_slide', after: 1, background: '#ffffff', elements: t('Kirish') },
      { action: 'insert_slide', after: 2, background: '#ffffff', elements: t('Xulosa') },
      { action: 'insert_slide', after: 3, background: '#ffffff', elements: t('Rahmat') },
    ] });
  });
  expect(await titles(page)).toEqual(['Mavzu', 'Kirish', 'Xulosa', 'Rahmat']);
});

test('a picture over a text moves into free space', async ({ page }) => {
  expect(await openEditor(page)).toEqual([]);
  const r = await page.evaluate(() => {
    const objs = [
      { type: 'textbox', text: 'Sarlavha', left: 48, top: 40, width: 864, height: 56, fontSize: 40 },
      { type: 'textbox', text: 'Uzun matn '.repeat(20), left: 48, top: 130, width: 420, height: 330, fontSize: 20 },
    ];
    const el = { type: 'image', left: 100, top: 160, width: 800, height: 600, scaleX: 0.5, scaleY: 0.5 };
    const moved = SSLayout.avoidText(objs, el);
    const w = el.width * el.scaleX, h = el.height * el.scaleY;
    return { moved, l: el.left, t: el.top, w, h, ratio: w / h };
  });
  expect(r.moved).toBe(true);
  expect(r.l).toBeGreaterThanOrEqual(468);             // right of the body text
  expect(r.t).toBeGreaterThanOrEqual(96);              // under the title
  expect(r.l + r.w).toBeLessThanOrEqual(960);
  expect(r.t + r.h).toBeLessThanOrEqual(540);
  expect(r.ratio).toBeCloseTo(800 / 600, 2);           // shape kept
  expect(r.w).toBeGreaterThan(300);
});

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" d="M4 12h16M12 4v16"/></svg>';
test('icon element: light SVG vector in the asked colour; a wrong name falls back to search; menu search', async ({ page }) => {
  const hits = [];
  await page.route('https://api.iconify.design/**', (route) => {
    const u = route.request().url(); hits.push(u);
    if (u.includes('/search?')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ icons: ['lucide:rocket', 'tabler:rocket'] }) });
    if (u.includes('/lucide/nope-x.svg')) return route.fulfill({ status: 404, body: '404' });
    return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: SVG });
  });
  expect(await openEditor(page)).toEqual([]);
  const r = await page.evaluate(async () => {
    const a = await parseElementToFabric({ type: 'icon', icon: 'lucide:rocket', left: 100, top: 120, width: 48, height: 48, fill: '#ff0000' });
    const b = await parseElementToFabric({ type: 'icon', icon: 'lucide:nope-x', left: 10, top: 10, width: 40, height: 40 });
    canvas.add(a);
    const parts = a.type === 'group' ? a.getObjects() : [a];
    const json = JSON.stringify(a.toObject(['ssIcon']));
    return { name: a.ssIcon, w: Math.round(a.getScaledWidth()), stroke: parts[0].stroke, left: a.left, b: b && b.ssIcon, kb: json.length / 1024,
      map: extractDeckStateMap()[0].objects.find((o) => o.type === 'icon') };
  });
  expect(r.name).toBe('lucide:rocket');
  expect(Math.abs(r.w - 48)).toBeLessThanOrEqual(3);    // 48 + the stroke
  expect(r.stroke).toBe('#ff0000');
  expect(r.b).toBe('lucide:rocket');                     // the wrong name was found by search
  expect(r.kb).toBeLessThan(4);                          // a few KB, not a picture
  expect(r.map).toMatchObject({ type: 'icon', icon: 'lucide:rocket', fill: '#ff0000' });
  await expect(page.locator('#shapesMenu .ss-icons input')).toHaveCount(1);
});
