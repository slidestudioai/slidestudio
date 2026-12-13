// AI «ko'zi» (js/60_vision.js): 👁 button, slide screenshots, uploaded pictures, notes memory, picture layout actions.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test.describe.configure({ mode: 'serial' });

async function login(page) {
  await page.evaluate(() => {
    supabaseToken = 'devtok'; currentUserEmail = 't@e2e.uz';
    window.ensureValidToken = async () => true;
    window.clientAiSearch = function (req) { socket.send(JSON.stringify({ type: 'search_result', id: req.id, results: [] })); };
    document.getElementById('aiModelSelect').value = 'fast';
    toggleAISidebar(true);
    window.__sent = [];
    const s0 = socket.send.bind(socket);
    socket.send = function (t) { try { window.__sent.push(JSON.parse(t)); } catch (e) {} return s0(t); };
    window.__vis = [];
    const om = window.SSVision.onMessage;
    window.SSVision.onMessage = function (d) { window.__vis.push(d); return om(d); };
  });
  await page.waitForFunction(() => socket && socket.readyState === 1);
}

async function ask(page, text) {
  await page.fill('#aiSidebarInput', text);
  await page.evaluate(() => sendSidebarAiPrompt());
  await page.waitForFunction(() => isAiStreaming, null, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => !isAiStreaming, null, { timeout: 60_000 });
  await page.waitForTimeout(600);
}

const lastTurn = (page) => page.evaluate(() => window.__sent.filter((p) => 'prompt' in p && !p.type).slice(-1)[0]);
const pngData = (page, color) => page.evaluate((c) => {
  const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300;
  const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 400, 300);
  return cv.toDataURL('image/png');
}, color);

test('👁 button, slide screenshot and uploaded picture are seen; notes are remembered', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  await expect(page.locator('#eyeBtnSidebar')).toBeVisible();

  // the slide renderer gives a real JPEG screenshot
  const shot = await page.evaluate(() => window._ssSlideShot(0, { multiplier: 1 }));
  expect(shot).toMatch(/^data:image\/jpeg;base64,/);

  // a plain edit sends no picture (costs nothing extra)
  await ask(page, 'sarlavhani qizil qil');
  let p = await lastTurn(page);
  expect(p.vision).toBeUndefined();
  expect(p.vision_capable).toBe(true);

  // words alone never send the slide (v97: no bot-like auto look); only 👁 or the AI itself does
  await ask(page, "slaydni ko'rib chiq");
  p = await lastTurn(page);
  expect((p.vision || []).filter((v) => /^(slide|sheet):/.test(v.key))).toEqual([]);

  // an uploaded (top «+») picture + 👁 -> the picture and the active slide are sent
  await page.evaluate(async (d) => { await addPendingImage(d); }, await pngData(page, '#e11d48'));
  await page.click('#eyeBtnSidebar');
  await ask(page, "yuklagan rasmimni ko'rib chiq");
  p = await lastTurn(page);
  const keys = (p.vision || []).map((v) => v.key);
  expect(keys.some((k) => /^img:\d+$/.test(k))).toBe(true);
  const act = await page.evaluate(() => activeIndex + 1);
  expect(keys).toContain('slide:' + act);
  for (const v of p.vision) expect(v.src).toMatch(/^data:image\/jpeg;base64,/);
  const notes = await page.evaluate(() => window.__vis.filter((d) => d.type === 'vision_notes' && !d.search));   // search checks are separate
  expect(notes.length).toBe(1);
  expect(notes[0].charged_images).toBe(2);
  expect(notes[0].notes.map((n) => n.note).join(' ')).toMatch(/e2e note/);

  // the note is kept and goes with the next message as memory (no picture sent again)
  await ask(page, 'rasmni 1-slaydga joylashtir');
  p = await lastTurn(page);
  expect((p.image_notes || []).some((n) => /e2e note/.test(n.note))).toBe(true);
  expect(p.vision).toBeUndefined();

  // 👁 once: one tap adds the slide on screen (a card above the input); it goes with the next message, then the button switches off
  await page.click('#eyeBtnSidebar');
  await expect(page.locator('#ssSlidePreviews .ss-sp-card')).toHaveCount(1);
  await expect(page.locator('#eyeBtnSidebar')).toHaveClass(/on/);
  const shown = await page.evaluate(() => activeIndex + 1);          // the slide on screen when the message is sent
  await ask(page, 'yaxshimi?');
  p = await lastTurn(page);
  expect((p.vision || []).map((v) => v.key)).toContain('slide:' + shown);
  await expect(page.locator('#eyeBtnSidebar')).not.toHaveClass(/on/);
  expect(errors).toEqual([]);
});

test('🖼 «Rasm» chip above the input: attach for the AI, the AI looks at it, the preview clears after sending', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  const ratio = await page.evaluate(() => document.getElementById('aiSidebarInput').getBoundingClientRect().width /
    document.querySelector('.ai-sidebar-input-box').getBoundingClientRect().width);
  expect(ratio).toBeGreaterThan(0.6);                               // the text box keeps its width
  const png = Buffer.from((await pngData(page, '#0ea5e9')).split(',')[1], 'base64');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#aiAttachChip')]);
  await fc.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('#chatPreviewsBar .chat-preview-card')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/v84-ai-panel.png', clip: await page.locator('#aiSidebar').boundingBox() });
  await ask(page, 'bu nima?');
  const p = await lastTurn(page);
  expect((p.vision || []).some((v) => /^img:\d+$/.test(v.key))).toBe(true);
  await expect(page.locator('#chatPreviewsBar .chat-preview-card')).toHaveCount(0);
  await ask(page, 'sarlavhani qizil qil');                          // not looked at again
  expect((await lastTurn(page)).vision).toBeUndefined();
  expect(errors).toEqual([]);
});

test("«👁 Varoqlarni ko'rsat» picker: choose slides, several slides in one picture, cost shown", async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  await page.evaluate(async () => {            // a 6-slide deck
    while (slides.length < 6) slides.push({ json: JSON.stringify({ objects: [{ type: 'textbox', text: 'Slide ' + (slides.length + 1), left: 80, top: 80, width: 600, fontSize: 48 }], background: '#e0f2fe' }) });
    renderSidebar();
  });
  await page.click('#eyeBtnSidebar');                               // adds slide 1 …
  await page.locator('#ssSlidePreviews .ss-sp-add').click();         // … «＋» opens the picker for more
  const pk = page.locator('#ssEyePicker');
  await expect(pk).toBeVisible();
  await pk.locator('.ss-ep-adv > summary').click();                 // the detailed choice is folded by default
  await pk.locator('input[value=pick]').check();
  await pk.locator('.ss-ep-range').fill('1-5');
  await pk.locator('.ss-ep-segs button[data-per="4"]').click();
  await expect(pk.locator('.ss-ep-cost')).toContainText('5');
  await expect(pk.locator('.ss-ep-cost')).toContainText('2');                   // 5 slides -> 2 pictures
  await expect(pk.locator('.ss-ep-cell.on')).toHaveCount(5);
  await page.screenshot({ path: 'test-results/v84-picker.png', clip: await page.locator('#aiSidebar').boundingBox() });
  await pk.locator('.ss-ep-ok').click();
  await expect(pk).toHaveCount(0);
  await expect(page.locator('#eyeBtnSidebar')).toHaveClass(/on/);
  await ask(page, 'dizayn yaxshimi?');
  const p = await lastTurn(page);
  const keys = (p.vision || []).map((v) => v.key);
  expect(keys).toEqual(['sheet:1.2.3.4', 'slide:5']);
  expect(p.vision_ask).toBe(true);
  const dims = await page.evaluate((src) => new Promise((r) => { const i = new Image(); i.onload = () => r([i.width, i.height]); i.src = src; }), p.vision[0].src);
  expect(dims[0]).toBeGreaterThan(1000);                                      // 2x2 grid, not one slide
  await expect(page.locator('#eyeBtnSidebar')).not.toHaveClass(/on/);         // one time only
  // the AI asking itself: a range comes back grouped
  const caps = await page.evaluate(async () => (await SSVision.capture(['slides:1-6'])).map((x) => x.key));
  expect(caps).toEqual(['sheet:1.2.3.4', 'sheet:5.6']);
  expect(errors).toEqual([]);
});

test('chosen slides: «salom» goes to the real AI with the pictures; × cancels; the ready reply streams in words', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  await page.waitForFunction(() => window.SSSmallTalk && SSSmallTalk.classify('salom'));
  // choose «Shu varoq» -> «salom» is NOT answered by the ready text, the AI gets the slide picture
  await page.click('#eyeBtnSidebar');
  const before = await page.evaluate(() => window.__sent.length);
  await ask(page, 'salom');
  const p = await lastTurn(page);
  expect(await page.evaluate(() => window.__sent.length)).toBeGreaterThan(before);
  expect(p.prompt).toBe('salom');
  expect((p.vision || []).length).toBe(1);
  // choose again, then cancel with × on the chip
  await page.click('#eyeBtnSidebar');
  await expect(page.locator('#eyeBtnSidebar .ss-chip-x')).toBeVisible();
  await page.click('#eyeBtnSidebar .ss-chip-x');
  await expect(page.locator('#eyeBtnSidebar')).not.toHaveClass(/on/);
  await expect(page.locator('#ssEyePicker')).toHaveCount(0);
  // …and with «Tanlovni bekor qilish» inside the picker (a 2nd tap on the chip opens it)
  await page.click('#eyeBtnSidebar');
  await page.click('#eyeBtnSidebar');
  await page.locator('#ssEyePicker .ss-ep-clear').click();
  await expect(page.locator('#eyeBtnSidebar')).not.toHaveClass(/on/);
  // nothing chosen: «salom» is the ready reply — a thinking pause, then whole words (never a cut word mid-stream)
  const n0 = await page.evaluate(() => window.__sent.length);
  await page.fill('#aiSidebarInput', 'salom');
  await page.evaluate(() => sendSidebarAiPrompt());
  const frames = await page.evaluate(() => new Promise((res) => {
    const out = [], t0 = Date.now();
    const node = () => { const b = [...document.querySelectorAll('#aiChatBody .ai-msg.bot .msg-text')].pop(); return b ? b.innerText : ''; };
    const iv = setInterval(() => { out.push([Date.now() - t0, node()]); if (Date.now() - t0 > 6000) { clearInterval(iv); res(out); } }, 15);
  }));
  expect(await page.evaluate(() => window.__sent.length)).toBe(n0);          // no AI call, no tokens
  const firstText = frames.find((f) => f[1] && !f[1].startsWith('💭'));
  expect(firstText[0]).toBeGreaterThan(700);                                  // «💭 ...» about a second first
  const shown = [...new Set(frames.map((f) => f[1]).filter((t) => t && !t.startsWith('💭')))];
  const full = shown[shown.length - 1];
  expect(shown.length).toBeLessThan(Array.from(full).length / 3);             // pieces, not letter by letter
  for (const t of shown.slice(0, -1)) expect(/\s$|[.,!?]$/.test(t) || full.charAt(t.length) === ' ' || /\s/.test(full.charAt(t.length))).toBe(true);
  expect(errors).toEqual([]);
});

test("«To'xtatish» during a picture search: no row keeps «qidirilmoqda», late rows are ignored", async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  const r = await page.evaluate(async () => {
    isAiStreaming = true;
    currentBotMsgId = appendAiChatMessage('bot', '💭 ...');
    AiSearchUI.start('artificial intelligence concept', 'photo', 1);
    stopAiStream();
    // a late «found» row from the server after Stop
    socket.onmessage({ data: JSON.stringify({ type: 'search_start', query: 'late one', kind: 'photo', n: 2 }) });
    socket.onmessage({ data: JSON.stringify({ type: 'search_done', query: 'machine learning', kind: 'photo', count: 8 }) });
    await new Promise((res) => setTimeout(res, 400));
    const st = document.getElementById('mediaSearchStatus');
    return { spinning: document.querySelectorAll('.ai-search-row.searching').length,
             rows: [...document.querySelectorAll('.ai-search-row')].map((x) => x.innerText),
             status: st && st.classList.contains('active') ? 'shown' : 'none' };
  });
  expect(r.spinning).toBe(0);
  expect(r.rows.length).toBe(1);
  expect(r.rows[0]).toContain("to'xtatildi");
  expect(r.status).toBe('none');
  expect(errors).toEqual([]);
});

test('collage, fill the slide, mirror and opacity actions', async ({ page }) => {
  const errors = await openEditor(page);
  const [a, b, c] = [await pngData(page, '#2563eb'), await pngData(page, '#16a34a'), await pngData(page, '#f59e0b')];
  const res = await page.evaluate(async ([a, b, c]) => {
    const pics = [a, b, c].map((src, i) => ({ type: 'image', src, imageNumber: 41 + i, left: 10 + i * 50, top: 10, width: 400, height: 300, scaleX: 0.3, scaleY: 0.3, _oid: 900 + i }));
    const p0 = JSON.parse(slides[0].json || '{}'); p0.objects = (p0.objects || []).concat(pics.slice(0, 2)); slides[0].json = JSON.stringify(p0);
    if (slides.length < 2) { slides.push({ json: JSON.stringify({ objects: [], background: '#ffffff' }) }); }
    const p1 = JSON.parse(slides[1].json || '{}'); p1.objects = (p1.objects || []).concat([pics[2]]); slides[1].json = JSON.stringify(p1);
    await loadSlideCanvasAsync(0);
    await executeAiCommands({ actions: [
      { action: 'arrange_images', slide: 1, image_numbers: [41, 42, 43], layout: 'row', area: { left: 40, top: 100, width: 880, height: 300 }, gap: 20 },
      { action: 'style_media', slide: 1, image_number: 41, flip_x: true, opacity: 60 },
      { action: 'fit_image', slide: 2, image_number: 43, mode: 'cover' },
    ] });
    const objs = (i) => JSON.parse(slides[i].json).objects.filter((o) => o.type === 'image');
    const box = (o) => ({ n: o.imageNumber, l: Math.round(o.left), t: Math.round(o.top), w: Math.round(o.width * o.scaleX), h: Math.round(o.height * o.scaleY), fx: !!o.flipX, op: o.opacity });
    return { s1: objs(0).map(box), s2: objs(1).map(box) };
  }, [a, b, c]);
  const s1 = res.s1.sort((x, y) => x.l - y.l);
  expect(s1.length).toBe(3);                                  // #43 was copied onto slide 1
  const cw = Math.round((880 - 40) / 3);
  for (const o of s1) { expect(Math.abs(o.w - cw)).toBeLessThan(3); expect(Math.abs(o.h - 300)).toBeLessThan(3); expect(o.t).toBe(100); }
  expect(s1[0].l).toBe(40);
  const n41 = s1.find((o) => o.n === 41);
  expect(n41.fx).toBe(true);
  expect(n41.op).toBeCloseTo(0.6, 2);
  const full = res.s2.find((o) => o.n === 43);
  expect(full).toMatchObject({ l: 0, t: 0 });
  expect(Math.abs(full.w - 960)).toBeLessThan(3);
  expect(Math.abs(full.h - 540)).toBeLessThan(3);
  expect(errors).toEqual([]);
});

test('v98: drag a picture onto the AI chat: a file, a typeless file and a browser/Telegram link all go to the AI, not the slide', async ({ page }) => {
  const errors = await openEditor(page);
  await login(page);
  const objs = () => page.evaluate(() => canvas.getObjects().filter((o) => o.type === 'image').length);
  const before = await objs();
  const png = await pngData(page, '#16a34a');
  const drop = (kind) => page.evaluate(async ({ kind, png }) => {
    const dt = new DataTransfer();
    const blob = await (await fetch(png)).blob();
    if (kind === 'file') dt.items.add(new File([blob], 'a.png', { type: 'image/png' }));
    if (kind === 'typeless') dt.items.add(new File([blob], 'b.png', { type: '' }));
    if (kind === 'link') dt.setData('text/html', '<img src="' + png + '">');
    const el = document.getElementById('aiChatBody');
    for (const t of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, { kind, png });
  await drop('file');
  await expect(page.locator('#chatPreviewsBar .chat-preview-card')).toHaveCount(1);
  await drop('typeless');
  await expect(page.locator('#chatPreviewsBar .chat-preview-card')).toHaveCount(2);
  await drop('link');
  await expect(page.locator('#chatPreviewsBar .chat-preview-card')).toHaveCount(3);
  await page.waitForTimeout(500);
  expect(await objs()).toBe(before);                                   // nothing was put on the slide
  await expect(page.locator('#globalDropOverlay')).not.toHaveClass(/active/);
  expect(errors).toEqual([]);
});
