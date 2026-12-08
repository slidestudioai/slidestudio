// v96: "Yuklab olish" sometimes did nothing. (1) A text box from a PDF had no "styles": every save of its slide
// threw inside fabric, so edits were lost. (2) One picture whose server did not answer held the export forever.
// (3) A PPTX wrote the same picture once per slide (a Canva deck: 91 MB).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('a text box without "styles" (PDF import) can be edited and saved', async ({ page }) => {
  const errors = await openEditor(page);
  const warns = [];
  page.on('console', (m) => { if (/saveCurrentSlideState/.test(m.text())) warns.push(m.text()); });
  const text = await page.evaluate(async () => {
    slides[activeIndex].json = JSON.stringify({ objects: [{ type: 'textbox', text: 'Orol dengizi', left: 50, top: 50, width: 400, fontSize: 40 }], background: '#fff' });
    await loadSlideCanvasAsync(activeIndex);
    const tb = canvas.getObjects().find((o) => o.type === 'textbox');
    tb.set('text', 'Orol dengizi fojiasi');
    saveCurrentSlideState({ force: true });
    return JSON.parse(slides[activeIndex].json).objects.find((o) => o.type === 'textbox').text;
  });
  expect(text).toBe('Orol dengizi fojiasi');
  expect(warns).toEqual([]);
  expect(errors).toEqual([]);
});

test('a second click while a file is being made does not start a second export', async ({ page }) => {
  test.setTimeout(60000);
  await openEditor(page);
  let downloads = 0;
  page.on('download', () => { downloads++; });
  await page.evaluate(async () => {
    const a = window.exportHTML(), b = window.exportHTML();     // double click
    await Promise.all([a, b]);
  });
  await page.waitForTimeout(1500);
  expect(downloads).toBe(1);
  expect(await page.evaluate(() => window.__ssExportBusy)).toBe(null);
});

test('a picture whose server never answers does not hold the download forever', async ({ page }) => {
  test.setTimeout(120000);
  await openEditor(page);
  await page.route('**/api/proxy-image**', () => {});              // never answers
  await page.route('https://slow.example/**', () => {});
  const dl = page.waitForEvent('download', { timeout: 90000 });
  await page.evaluate(async () => {
    // on a slide that is not open (the open one is saved from the canvas first)
    slides.push({ json: JSON.stringify({ objects: [{ type: 'image', src: 'https://slow.example/a.jpg', left: 10, top: 10, width: 100, height: 100 }], background: '#fff' }), thumb: '', imageNumbers: [] });
    window.exportHTML();
  });
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/\.html$/);
});

test('PPTX: the same picture on many slides is stored once', async ({ page }) => {
  test.skip(!process.env.E2E_LIBS, 'needs PptxGenJS (E2E_LIBS)');
  test.setTimeout(120000);
  await openEditor(page);
  const dl = page.waitForEvent('download', { timeout: 90000 });
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 675;
    const g = c.getContext('2d'); g.fillStyle = 'rgba(200,120,40,0.5)'; g.fillRect(0, 0, 1200, 675);
    for (let i = 0; i < 300; i++) { g.fillStyle = 'hsla(' + i * 7 + ',80%,50%,0.7)'; g.fillRect((i * 37) % 1200, (i * 53) % 675, 40, 30); }
    const src = c.toDataURL('image/webp', 0.9);
    const json = JSON.stringify({ objects: [{ type: 'image', src, left: 0, top: 0, width: 1200, height: 675, scaleX: 0.8, scaleY: 0.8 }, { type: 'textbox', text: 'Matn', left: 100, top: 100, width: 300, fontSize: 30 }], background: '#fff' });
    slides = [0, 1, 2, 3].map(() => ({ json, thumb: '', imageNumbers: [] }));
    activeIndex = 0; await loadSlideCanvasAsync(0);
    window.exportPPTX();
  });
  const d = await dl;
  const buf = require('fs').readFileSync(await d.path());
  const r = await page.evaluate(async (b64) => {
    const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const zip = await JSZip.loadAsync(u8);
    const media = Object.keys(zip.files).filter((n) => /^ppt\/media\//.test(n));
    const rels = await Promise.all(Object.keys(zip.files).filter((n) => /^ppt\/slides\/_rels\/.*\.rels$/.test(n)).map((n) => zip.file(n).async('string')));
    const targets = rels.join('').match(/media\/[^"]+/g) || [];
    const broken = targets.filter((t) => !zip.file('ppt/' + t));
    await window.importPptxClient(new File([u8], 'x.pptx'));
    return { media: media.length, refs: targets.length, broken: broken.length, back: slides.length, img: JSON.parse(slides[3].json).objects.some((o) => o.type === 'image' && /^data:image/.test(o.src)) };
  }, buf.toString('base64'));
  expect(r).toEqual({ media: 1, refs: 4, broken: 0, back: 4, img: true });
});
