// v133: simple slides — white page, black text, one editable body; the table and the picture do not touch the text
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

const PIC = "(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#fbe9e7'; x.fillRect(0, 0, 600, 600); x.fillStyle = '#c0392b'; x.beginPath(); x.arc(300, 300, 220, 0, 7); x.fill(); return c.toDataURL('image/png'); })()";

async function build(page) {
  await page.evaluate(async (picCode) => {
    const src = eval(picCode), K = (item, d) => Object.assign({ type: 'kit', item, plain: true, left: 0, top: 0, width: 960, height: 540 }, d);
    const S = [
      [K('hand_cover', { title: 'Inson yuragi va qon aylanish tizimi', text: 'Tibbiyot talabalari uchun', author: 'Bajardi: Talaba' })],
      [K('hand_blocks', { title: 'Yurakning 4 kamerasi', items: [{ title: "O'ng bo'lmacha", text: "Tanadan kelgan venoz qonni yuqori va pastki kovak venalar orqali qabul qiladi. Devori yupqa bo'ladi." }, { title: "O'ng qorincha", text: "Venoz qonni o'pka arteriyasi orqali o'pkaga haydaydi. Kichik qon aylanish doirasi shu yerdan boshlanadi." }, { title: "Chap bo'lmacha", text: "O'pkadan kelgan arterial qonni o'pka venalari orqali qabul qiladi. Kichik doira shu yerda tugaydi." }, { title: 'Chap qorincha', text: "Arterial qonni aorta orqali butun tanaga haydaydi. Uning devori eng qalin, chunki bosim yuqori." }] })],
      [K('hand_blocks', { title: 'Ikki qon aylanish doirasi', items: [{ title: 'Kichik doira', text: "O'ng qorinchadan boshlanadi va chap bo'lmachada tugaydi. Qon o'pkada karbonat angidridni beradi va kislorod bilan to'yinadi. Bu doirada arteriyada venoz qon, venada esa arterial qon oqadi." }, { title: 'Katta doira', text: "Chap qorinchadan boshlanadi va o'ng bo'lmachada tugaydi. Qon aorta orqali barcha a'zolarga boradi, kislorod va oziq moddalarni to'qimalarga beradi. Keyin kovak venalar orqali yurakka qaytadi." }] })],
      [K('hand_text', { title: 'Yurak kameralari', items: ["Yurak ikki bo'lmacha va ikki qorinchadan iborat, ular orasida to'siq bor.", "O'ng bo'lmacha tanadan kelgan venoz qonni qabul qiladi.", "O'ng qorincha venoz qonni o'pkaga haydaydi.", "Chap bo'lmacha o'pkadan kelgan arterial qonni qabul qiladi.", "Chap qorincha arterial qonni aorta orqali butun tanaga haydaydi, shuning uchun uning devori eng qalin."] })],
      [K('hand_photo', { title: 'Yurak anatomiyasi', items: ["Yurak ko'krak qafasida, ikki o'pka orasida joylashgan.", "Devori uch qavatdan iborat: endokard, miokard va epikard.", "Yurak perikard xaltasi ichida turadi."], image: src, kind: 'diagram' })],
      [K('hand_text', { title: 'Tomirlarning farqi' }), { type: 'table', left: 48, top: 130, width: 864, height: 300, rows: [['Belgisi', 'Arteriya', 'Vena', 'Kapillyar'], ['Devori', 'Qalin', 'Yupqa', 'Bir qavat hujayra'], ['Bosimi', 'Yuqori', 'Eng past', "O'rtacha"]], header: true, stripe: false, fontSize: 24, headerFill: '#E7E6E6', headerColor: '#111111', bodyColor: '#111111' }],
      [K('hand_text', { title: "Juda uzun sarlavha: yurak siklining barcha bosqichlari va ularning davomiyligi haqida batafsil ma'lumot", numbered: true, items: Array(8).fill("Bo'lmachalar qisqaradi va qon ochiq klapanlar orqali qorinchalarga o'tadi, bu taxminan 0,1 soniya davom etadi.") })],
    ];
    await executeAiCommands([{ action: 'replace_slide', slide: 1, background: '#FFFFFF', elements: S[0] }]);
    for (let i = 1; i < S.length; i++) await executeAiCommands([{ action: 'insert_slide', after: i, background: '#FFFFFF', elements: S[i] }]);
    await new Promise((k) => setTimeout(k, 1500));
  }, PIC);
}

test('simple slides are plain, readable and stay inside the page', async ({ page }) => {
  const errors = await openEditor(page);
  await build(page);
  const r = await page.evaluate(() => slides.map((s) => {
    const j = typeof s.json === 'string' ? JSON.parse(s.json) : s.json;
    return { bg: String(j.background || '').toLowerCase(), objs: (j.objects || []).map((o) => ({ t: o.type, k: o.ssTable || o.ssSpec ? 'table' : '', text: o.text || '', fs: o.fontSize, fill: o.fill, l: o.left, y: o.top, r: o.left + o.width * (o.scaleX || 1), b: o.top + o.height * (o.scaleY || 1) })) };
  }));
  if (process.env.SHOW) {
    for (let i = 0; i < 7; i++) { await page.evaluate((n) => switchSlide(n), i); await page.waitForTimeout(500); await page.locator('.canvas-container').first().screenshot({ path: `${process.env.SHOW}/s${i}.png` }); }
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.evaluate(() => exportPPTX())]);
    await dl.saveAs(`${process.env.SHOW}/out.pptx`);
  }
  expect(r.length).toBe(7);
  for (const s of r) {
    expect(['#ffffff', 'white']).toContain(s.bg);
    for (const o of s.objs) { expect(o.b).toBeLessThanOrEqual(530); expect(o.r).toBeLessThanOrEqual(930); }
    for (const o of s.objs.filter((x) => x.text)) expect(['#111111', '#222222', '#333333']).toContain(o.fill);
  }
  const four = r[1].objs.slice(1), heads = four.filter((o, i) => i % 2 === 0), txt = four.filter((o, i) => i % 2);
  expect(four.length).toBe(8);
  expect(new Set(txt.map((o) => o.fs)).size).toBe(1); expect(txt[0].fs).toBeGreaterThanOrEqual(20);
  expect(heads[0].y).toBe(heads[1].y); expect(heads[0].l).toBe(heads[2].l);        // tidy: 2 × 2
  expect(heads[2].y).toBeGreaterThanOrEqual(Math.max(txt[0].b, txt[1].b));
  expect(r[2].objs.length).toBe(5); expect(r[2].objs[2].fs).toBeGreaterThanOrEqual(20);
  expect(r[3].objs.length).toBe(2);                                   // a title and ONE body box
  expect(r[3].objs[1].text.split('\n').length).toBe(5);
  expect(r[3].objs[1].fs).toBeGreaterThanOrEqual(26);
  const pic = r[4].objs.find((o) => /image/i.test(o.t)), body = r[4].objs.find((o) => o.text.startsWith('•'));
  expect(body.r).toBeLessThanOrEqual(pic.l + 1);
  expect(r[6].objs[1].y).toBeGreaterThanOrEqual(r[6].objs[0].b);      // a long title pushes the text down
  expect(errors).toEqual([]);
});

test('the first names of the hand-made items (decks of v133) still work', async ({ page }) => {
  await openEditor(page);
  const n = await page.evaluate(() => ['cover', 'text', 'blocks', 'photo'].map((k) => {
    const f = (item) => JSON.stringify(ssFixCardLayout([{ type: 'kit', item, left: 0, top: 0, width: 960, height: 540, title: 'Mavzu', items: ['Bir', 'Ikki'] }]).map((o) => [o.text, o.left, o.top, o.fontSize]));
    return f('simple_' + k) === f('hand_' + k) && f('hand_' + k).includes('Mavzu');
  }));
  expect(n).toEqual([true, true, true, true]);
});

test('the user picks a dark design for hand-made slides: every text can be read, also in a deck saved with black letters', async ({ page }) => {
  test.setTimeout(120000);
  await openEditor(page);
  await build(page);
  const run = (id, black) => page.evaluate(async ([id, black]) => {
    if (black) {                                        // a deck saved before the fix: dark page, black letters
      slides.forEach((s) => { const j = JSON.parse(s.json); j.objects.forEach((o) => { if (/text/i.test(o.type) && o.ssKit) o.fill = '#111111'; }); s.json = JSON.stringify(j); });
      await loadSlideCanvasAsync(activeIndex);
    }
    await SS_THEMES.apply(id, 'all');
    return slides.map((s) => JSON.parse(s.json).objects.filter((o) => /text/i.test(o.type) && /^hand_/.test(o.ssKitItem || '')).map((o) => o.ssRole + ' ' + o.fill));
  }, [id, black]);
  for (const black of [false, true]) {
    const r = await run('city', black);
    expect(r.length).toBe(7);
    for (const x of r) { expect(x.length).toBeGreaterThan(0); for (const t of x) expect(['title #FFFFFF', 'body #BAC4D4']).toContain(t); }
  }
  if (process.env.SHOW) for (let i = 0; i < 7; i++) {
    await page.evaluate(async (i) => { switchSlide(i); await new Promise((k) => setTimeout(k, 900)); }, i);
    const png = await page.evaluate(() => canvas.toDataURL({ format: 'png', multiplier: 1 / canvas.getZoom() }));
    require('fs').writeFileSync(process.env.SHOW + '/dark' + i + '.png', Buffer.from(png.split(',')[1], 'base64'));
  }
  const w = await run('clean', false);
  for (const t of w.flat()) expect(['title #1F1F1F', 'body #444746']).toContain(t);
});

test('a dark photo on a light theme has a clean edge, no grey fog; a dark theme keeps the soft edge', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 1080; const x = c.getContext('2d'); x.fillStyle = '#1a0f0a'; x.fillRect(0, 0, 900, 1080);
    const src = c.toDataURL('image/png'), out = {};
    const alphas = () => { const f = canvas.getObjects().find((o) => o.ssRole === 'fade'); return f.fill.colorStops.map((s) => +(/,\s*([\d.]+)\)$/.exec(s.color) || [0, 1])[1]); };
    // wait until the slide has the background of the theme
    const themed = async (st) => { for (let i = 0; i < 60 && String(canvas.backgroundColor).toUpperCase() !== SS_THEMES.THEMES[st].bg.toUpperCase(); i++) await new Promise((k) => setTimeout(k, 100)); await new Promise((k) => setTimeout(k, 150)); };
    for (const [item, st] of [['photo_side', 'labor'], ['photo_top', 'labor'], ['photo_full', 'labor'], ['photo_side', 'orbit'], ['photo_top', 'orbit']]) {
      executedActionSignatures.clear();          // each step is its own AI reply (a repeated command in one reply is skipped)
      await executeAiCommands([{ action: 'replace_slide', slide: 1, elements: [{ type: 'kit', item, style: st, left: 0, top: 0, width: 960, height: 540, title: 'Uilyam Garvey: qon aylanishini kashf etgan olim', items: [{ title: '1628', text: 'Asar' }, { title: '1657', text: 'Vafot' }], image: src }] }, { action: 'set_theme', theme: st, target: 'all' }]);
      for (let i = 0; i < 60 && !canvas.getObjects().some((o) => o.ssRole === 'fade' && o.ssKitItem === item); i++) await new Promise((k) => setTimeout(k, 100));
      await themed(st);
      out[item + '/' + st] = alphas();
      const b = canvas.getObjects().map((o) => ({ r: o.ssRole, t: o.type, fs: o.fontSize, l: o.left, y: o.top, w: o.width * o.scaleX, h: o.height * o.scaleY })), ph = b.find((o) => o.r === 'photo');
      if (item === 'photo_top') (out.top = out.top || []).push(b.find((o) => o.t === 'textbox' && o.r === 'title' && o.w > 800).fs);
      if (st === 'labor') out.over = (out.over || 0) + b.filter((o) => o.t === 'textbox' && (o.fs < 17 || (o.l < ph.l + ph.w - 1 && ph.l < o.l + o.w - 1 && o.y < ph.y + ph.h - 1 && ph.y < o.y + o.h - 1))).length;
    }
    await SS_THEMES.aiSetTheme({ theme: 'labor', target: 'all' }); await themed('labor');
    out.toLight = alphas();
    await SS_THEMES.aiSetTheme({ theme: 'orbit', target: 'all' }); await themed('orbit');
    out.toDark = alphas();
    return out;
  });
  expect(r['photo_side/labor']).toEqual([0, 0]); expect(r['photo_top/labor']).toEqual([0, 0]); expect(r.toLight).toEqual([0, 0]);
  for (const fs of r.top) expect(fs).toBeGreaterThanOrEqual(28);
  expect(r.over).toBe(0);                                            // no text stands on the clean photo
  expect(r['photo_full/labor']).toEqual([1, 1, 0, 0]);
  expect(r['photo_side/orbit']).toEqual([1, 0.72, 0]); expect(r['photo_top/orbit']).toEqual([1, 0.72, 0]); expect(r.toDark).toEqual([1, 0.72, 0]);
  if (process.env.SHOW) {
    await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 900; c.height = 1080; const x = c.getContext('2d'); x.fillStyle = '#1a0f0a'; x.fillRect(0, 0, 900, 1080); x.fillStyle = '#d9a27a'; x.beginPath(); x.arc(450, 420, 200, 0, 7); x.fill();
      const K = (item) => ({ type: 'kit', item, style: 'labor', left: 0, top: 0, width: 960, height: 540, title: 'Uilyam Garvey: qon aylanishini kashf etgan olim', items: [{ title: '1628-yil', text: 'Asari nashr etildi' }, { title: '1657-yil', text: 'Londonda vafot etdi' }], image: c.toDataURL('image/png') });
      executedActionSignatures.clear();
      await executeAiCommands([{ action: 'replace_slide', slide: 1, elements: [K('photo_side')] }, { action: 'insert_slide', after: 1, elements: [K('photo_full')] }, { action: 'insert_slide', after: 2, elements: [K('photo_top')] }, { action: 'insert_slide', after: 3, elements: [K('cover')] }, { action: 'set_theme', theme: 'labor', target: 'all' }]);
      await new Promise((k) => setTimeout(k, 1000));
    });
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.evaluate(() => exportPPTX())]);
    await dl.saveAs(`${process.env.SHOW}/edge.pptx`);
  }
});

test('the example of the AI prompt is drawn in big letters; one word of a block can be changed', async ({ page }) => {
  const txt = require('fs').readFileSync(require('path').join(__dirname, '../../default_system_prompt.txt'), 'utf8');
  const sec = txt.slice(txt.indexOf('### 0E5.'), txt.indexOf('### 0F.')), i = sec.indexOf('{"action":"insert_slide"');
  const cmd = JSON.parse(sec.slice(i, sec.indexOf('\n', i)));
  delete cmd.elements[0].style; cmd.elements[0].plain = true;            // the example names no template: «<id>»
  await openEditor(page);
  const look = () => page.evaluate(() => (JSON.parse(slides[1].json).objects || []).map((o) => ({ id: o._oid, text: o.text, fs: o.fontSize, role: o.ssRole })));
  await page.evaluate(async (c) => { await executeAiCommands([Object.assign({}, c, { after: 1 })]); await new Promise((k) => setTimeout(k, 600)); }, cmd);
  const a = await look();
  expect(a.length).toBe(9);
  for (const o of a.filter((x) => x.role === 'body')) expect(o.fs).toBeGreaterThanOrEqual(20);
  const id = a.find((o) => o.text === "Chap qorincha").id;
  await page.evaluate(async (d) => { executedActionSignatures.clear(); await executeAiCommands([{ action: 'update_element', slide: 2, id: d, props: { text: 'Chap qorincha (LV)' } }]); await new Promise((k) => setTimeout(k, 500)); }, id);
  const b = await look();
  expect(b.filter((o) => o.text === 'Chap qorincha (LV)').length).toBe(1);
  expect(b.length).toBe(9);
  expect(await page.evaluate(() => canvas.getObjects().filter((o) => o.text === 'Chap qorincha (LV)').length)).toBe(1);
});
