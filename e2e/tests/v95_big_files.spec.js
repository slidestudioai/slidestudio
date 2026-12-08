// v95: very big files. A 20 MB photo was kept at full size in the deck; a 100+ MB PDF was first uploaded
// whole to the server (which takes only 40 MB) and then refused.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('a big photo is made smaller before it goes on the slide', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 5000; c.height = 3000;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 5000, 3000);
    for (let i = 0; i < 400; i++) { g.fillStyle = 'hsl(' + (i * 37) % 360 + ',70%,50%)'; g.fillRect((i * 97) % 5000, (i * 53) % 3000, 300, 200); }
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    const file = new File([blob], 'photo.png', { type: 'image/png' });
    const url = await window.ssShrinkImageFile(file);
    const im = new Image(); im.src = url; await im.decode();
    return { w: im.naturalWidth, h: im.naturalHeight, jpeg: url.startsWith('data:image/jpeg'), smaller: url.length * 0.75 < blob.size };
  });
  expect(r).toEqual({ w: 2560, h: 1536, jpeg: true, smaller: true });
  expect(errors).toEqual([]);
});

test('a small picture with see-through parts stays see-through', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 3200; c.height = 1600;
    const g = c.getContext('2d'); g.fillStyle = 'red'; g.beginPath(); g.arc(1600, 800, 700, 0, 7); g.fill();
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    const url = await window.ssShrinkImageFile(new File([blob], 'logo.png', { type: 'image/png' }));
    return /^data:image\/(webp|png)/.test(url);
  });
  expect(r).toBe(true);
});

test('a PDF over 40 MB is not uploaded: its pages open right here, with a clear message', async ({ page }) => {
  const errors = await openEditor(page);
  let uploaded = false;
  await page.route('**/api/import/pdf', (route) => { uploaded = true; route.fulfill({ status: 413, body: '' }); });
  const msg = await page.evaluate(async () => {
    window.pdfjsLib = { getDocument: () => ({ promise: Promise.resolve({
      numPages: 2,
      getAttachments: async () => null,
      getMetadata: async () => ({}),
      getPage: async () => ({
        getViewport: ({ scale }) => ({ width: 1440 * scale, height: 810 * scale }),
        render: () => ({ promise: Promise.resolve() }),
        cleanup() {},
      }),
    }) }) };
    // pdf-lib reads every object of the file in JavaScript: on a 100+ MB PDF it ran for 10+ minutes
    window.PDFLib = { PDFDocument: { load: () => { window.__pdfLibUsed = true; return new Promise(() => {}); } } };
    const big = new Uint8Array(41 * 1024 * 1024); big.set(new TextEncoder().encode('%PDF-1.7\n'));
    await window.importPdfClient(new File([big], 'canva.pdf', { type: 'application/pdf' }));
    return { lib: !!window.__pdfLibUsed, n: slides.length, text: (document.querySelector('.swal2-html-container') || {}).textContent || '' };
  });
  expect(uploaded).toBe(false);
  expect(msg.lib).toBe(false);
  expect(msg.n).toBe(2);
  expect(msg.text).toContain('41 MB');
  expect(errors).toEqual([]);
});

test('when the server cannot open a PDF, the message says why', async ({ page }) => {
  const errors = await openEditor(page);
  await page.route('**/api/import/pdf', (route) => route.fulfill({ status: 413, contentType: 'application/json', body: JSON.stringify({ detail: 'Fayl 10 MB dan oshmasin' }) }));
  const text = await page.evaluate(async () => {
    window.pdfjsLib = { getDocument: () => ({ promise: Promise.resolve({
      numPages: 1, getAttachments: async () => null,
      getPage: async () => ({ getViewport: ({ scale }) => ({ width: 1440 * scale, height: 810 * scale }), render: () => ({ promise: Promise.resolve() }), cleanup() {} }),
    }) }) };
    const pdf = new TextEncoder().encode('%PDF-1.7\n%%EOF\n');
    await window.importPdfClient(new File([pdf], 'canva.pdf', { type: 'application/pdf' }));
    return (document.querySelector('.swal2-html-container') || {}).textContent || '';
  });
  expect(text).toContain('server javobi 413: Fayl 10 MB dan oshmasin');
  expect(errors.filter((e) => !/413/.test(e))).toEqual([]);
});
