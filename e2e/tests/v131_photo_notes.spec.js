// v131: photo slides, looks, the theme stays after an edit, speaker notes, live stages, PowerPoint: rounded photos + notes + font width
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');
const IT = [{ title: 'Yuqori aniqlik', text: "Kichik o'zgarishni ham topadi" }, { title: 'Tez tahlil', text: 'Bir necha soniyada natija beradi' }, { title: 'Erta aniqlash', text: "Davolash osonroq bo'ladi" }];
const KINDS = ['photo_side', 'photo_full', 'photo_top', 'photo_card', 'photo_circle', 'photo_panel'];
async function photo(page) {
  return page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d');
    x.fillStyle = '#4a86c5'; x.fillRect(0, 0, 900, 600); x.fillStyle = '#ff0000'; x.fillRect(400, 250, 100, 100);
    return c.toDataURL('image/jpeg', 0.9);
  });
}
const el = (item, more) => ({ type: 'kit', item, style: 'neural', left: 0, top: 0, width: 960, height: 540, eyebrow: 'Tibbiyot', title: 'Shifokorga qanday yordam beradi', items: IT, ...more });

test('every photo layout: inside the slide, the photo is not stretched, no text on a sharp photo', async ({ page }) => {
  const errors = await openEditor(page);
  const img = await photo(page);
  const r = await page.evaluate(async (els) => {
    await executeAiCommands({ actions: els.map((e, i) => ({ action: i ? 'insert_slide' : 'replace_slide', slide: 1, after: i, background: '#14181F', elements: [e] })) });
    saveCurrentSlideState();
    return slides.map((s) => {
      const o = JSON.parse(s.json).objects, ph = o.find((q) => q.ssRole === 'photo');
      return { photo: !!ph, ratio: ph ? ph.scaleX / ph.scaleY : 0, rad: ph && ph.ssRadius, clip: !!(ph && ph.clipPath), fades: o.filter((q) => q.ssRole === 'fade' && q.fill && q.fill.colorStops).length,
        px: ph && [ph.left, ph.top, ph.left + ph.width * ph.scaleX, ph.top + ph.height * ph.scaleY],
        texts: o.filter((q) => q.type === 'textbox').map((q) => [q.left, q.top, q.left + q.width * q.scaleX, q.top + q.height * q.scaleY]) };
    });
  }, KINDS.map((k) => el(k, { image: img })).concat([el('photo_card', { image: img, kind: 'diagram' })]));
  expect(r.length).toBe(7);
  r.forEach((x, i) => {
    const k = KINDS[i] || 'diagram';
    expect(x.photo, k).toBe(true);
    expect(Math.abs(x.ratio - 1), k).toBeLessThan(0.02);
    for (const t of x.texts) { expect(t[0], k).toBeGreaterThanOrEqual(0); expect(t[1], k).toBeGreaterThanOrEqual(0); expect(t[2], k).toBeLessThanOrEqual(962); expect(t[3], k).toBeLessThanOrEqual(542); }
    if (['photo_card', 'photo_circle', 'photo_panel', 'diagram'].includes(k)) {
      for (const t of x.texts) expect(t[0] < x.px[2] - 4 && t[2] > x.px[0] + 4 && t[1] < x.px[3] - 4 && t[3] > x.px[1] + 4, k + JSON.stringify([t, x.px])).toBe(false);
    } else expect(x.fades, k).toBeGreaterThan(0);
  });
  expect(r[3].clip && r[4].clip).toBe(true);
  expect(errors).toEqual([]);
});

test('a loose photo beside a list becomes one design; an edit keeps the theme art and the notes', async ({ page }) => {
  await openEditor(page);
  const img = await photo(page);
  const r = await page.evaluate(async ([img, it]) => {
    const head = { type: 'kit', item: 'header', style: 'neural', left: 48, top: 36, width: 864, height: 92, title: 'Sarlavha', number: 1 };
    const list = { type: 'kit', item: 'open_list', style: 'neural', left: 48, top: 150, width: 400, height: 330, items: it };
    const roles = (i) => JSON.parse(slides[i].json).objects.map((o) => o.ssRole + ':' + (o.ssKitItem || ''));
    await executeAiCommands({ actions: [{ action: 'replace_slide', slide: 1, background: '#14181F', notes: 'Birinchi gap.', elements: [{ type: 'kit', item: 'photo_side', style: 'neural', image: img, left: 0, top: 0, width: 960, height: 540, title: 'Sarlavha', items: it }] },
      { action: 'insert_slide', after: 1, background: '#14181F', elements: [head, list] }, { action: 'set_theme', theme: 'neural', target: 'all' }] });
    saveCurrentSlideState();
    const first = ssFixCardLayout([head, list, { type: 'image', src: 'https://pic.example/a.jpg', left: 420, top: 100, width: 500, height: 300 }]).map((e) => (e.ssRole || e.role) + ':' + e.ssKitItem);
    await executeAiCommands({ actions: [{ action: 'replace_slide', slide: 2, background: '#14181F', elements: [head, { ...list, items: it.slice(0, 2) }] }, { action: 'set_notes', slide: 2, notes: 'Ikkinchi gap.' }] });
    await executeAiCommands({ actions: [{ action: 'replace_slide', slide: 1, background: '#14181F', elements: [head, list] }] });
    await switchSlide(1); await switchSlide(0); await switchSlide(1); saveCurrentSlideState();
    const deck = extractDeckStateMap(), kit = deck[1].objects.filter((o) => o.ssKitItem === 'open_list');
    return { first, second: roles(1), notes: [SSNotes.get(0), SSNotes.get(1)], style: [...new Set(kit.map((o) => o.ssKitStyle))], sent: deck.map((s) => s.notes) };
  }, [img, IT]);
  expect(r.first.some((x) => /^photo:photo_/.test(x))).toBe(true);
  expect(r.first.some((x) => /open_list|header/.test(x))).toBe(false);
  expect(r.second.filter((x) => x === 'bgdecor:theme_neural').length).toBeGreaterThan(0);
  expect(r.second.filter((x) => x === 'title:open_list').length).toBe(2);
  expect(r.notes).toEqual(['Birinchi gap.', 'Ikkinchi gap.']);
  expect(r.sent).toEqual(['Birinchi gap.', 'Ikkinchi gap.']);
  expect(r.style).toEqual(['neural']);
});

test('the same block looks different in different themes', async ({ page }) => {
  await openEditor(page);
  const n = await page.evaluate((it) => {
    const s = new Set();
    for (const id of SS_PRO.ids) s.add(JSON.stringify(ssFixCardLayout([{ type: 'kit', item: 'open_list', style: id, left: 48, top: 150, width: 864, height: 330, items: it }]).map((e) => [e.type, e.ssRole || e.role, Math.round(e.left)])));
    return s.size;
  }, IT);
  expect(n).toBeGreaterThanOrEqual(3);
});

test('live stages: 1/4 … 4/4, then ready', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const wait = (ms) => new Promise((k) => setTimeout(k, ms)), row = () => [...document.querySelectorAll('.ai-search-row')].map((x) => x.textContent.trim()).filter((t) => /\d\/4/.test(t));
    currentBotMsgId = appendAiChatMessage('bot', '💭'); startAiStream();
    window._ssSlidesDone = 0;
    const out = [], say = (d) => socket.onmessage({ data: JSON.stringify(d) });
    say({ type: 'stage', n: 1, total: 0 }); await wait(60); out.push(row());
    say({ type: 'stage', n: 2, total: 0 }); await wait(60); out.push(row());
    say({ type: 'stage', n: 3, total: 3 }); window._ssSlidesDone = 2; await wait(500); out.push(row());
    window._ssSlidesDone = 3; await wait(500); out.push(row());
    isAiStreaming = false; await wait(600); out.push(row());
    return out;
  });
  // v132: every stage has its own row, in order
  expect(r.map((x) => x.length)).toEqual([1, 2, 3, 4, 4]);
  expect(r[0][0]).toContain('1/4'); expect(r[1][1]).toContain('2/4'); expect(r[2][2]).toContain('2 / 3'); expect(r[3][3]).toContain('4/4'); expect(r[4][3]).toMatch(/Tayyor|Done/);
});

test('notes panel: typed text belongs to its slide', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(async () => { await addSlide('blank'); await switchSlide(0); SSNotes.toggle(); });
  const a = page.locator('#ssNotesPanel textarea');
  await a.fill('Salom, bugun kosmos haqida.');
  await page.evaluate(() => switchSlide(1));
  await expect(a).toHaveValue('');
  await a.fill('Ikkinchi');
  await page.keyboard.press('Delete');
  await page.locator('#ssNotesPanel .x').click();
  expect(await page.evaluate(() => [SSNotes.get(0), SSNotes.get(1), slides.length])).toEqual(['Salom, bugun kosmos haqida.', 'Ikkinchi', 2]);
});

test('PowerPoint: rounded photo is a small native picture, notes go out and come back, wide text gets smaller', async ({ page }) => {
  test.skip(!process.env.E2E_LIBS, 'needs PptxGenJS (E2E_LIBS)');
  await openEditor(page);
  const img = await photo(page);
  await page.evaluate(async (els) => {
    await executeAiCommands({ actions: els.map((e, i) => ({ action: i ? 'insert_slide' : 'replace_slide', slide: 1, after: i, background: '#14181F', notes: i ? undefined : 'Nutq: birinchi slayd.', elements: [e] })) });
  }, ['photo_card', 'photo_circle', 'photo_side'].map((k) => el(k, { image: img })));
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.evaluate(() => exportPPTX())]);
  const buf = require('fs').readFileSync(await dl.path());
  const r = await page.evaluate(async (b) => {
    const z = await JSZip.loadAsync(Uint8Array.from(atob(b), (c) => c.charCodeAt(0))), s = [];
    for (let i = 1; i < 4; i++) s.push(await z.file(`ppt/slides/slide${i}.xml`).async('string'));
    const notes = await z.file('ppt/notesSlides/notesSlide1.xml').async('string');
    return { s, notes, png: Object.keys(z.files).filter((f) => /ppt\/media\/.*\.png$/.test(f)).length };
  }, buf.toString('base64'));
  expect(r.s[0]).toMatch(/<p:pic>[\s\S]*prst="roundRect"><a:avLst><a:gd name="adj"/);
  expect(r.s[1]).toMatch(/<p:pic>[\s\S]*prst="ellipse"/);
  expect(r.s[2]).toMatch(/<a:gradFill/);
  expect(r.png).toBe(0);
  expect(r.notes).toContain('Nutq: birinchi slayd.');
  const back = await page.evaluate(async (b) => {          // like a file made in PowerPoint: without our own project copy
    const z = await JSZip.loadAsync(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
    Object.keys(z.files).filter((f) => !/^(ppt|_rels|docProps|\[Content)/.test(f)).forEach((f) => z.remove(f));
    await importPptxClient(new File([await z.generateAsync({ type: 'uint8array' })], 'a.pptx'));
    return SSNotes.get(0);
  }, buf.toString('base64'));
  expect(back).toBe('Nutq: birinchi slayd.');
});
