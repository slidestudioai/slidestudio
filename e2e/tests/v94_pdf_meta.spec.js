// v94: a PDF exported by Slide Studio carries the project for editing. Every picture is written ONCE in it
// (meta.assets): a Canva deck repeats the same background on each page and the PDF grew to 100+ MB.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('PDF project copy: the same picture is stored once and comes back on every slide', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(() => {
    const big = 'data:image/jpeg;base64,' + 'A'.repeat(50000);
    const other = 'data:image/png;base64,' + 'B'.repeat(30000);
    const sl = (src) => JSON.stringify({ objects: [{ type: 'image', src }], background: '#fff', backgroundImage: { type: 'image', src: big } });
    const jsons = [sl(other), sl(big), sl(other)];
    const pack = window.ssMetaPack(jsons);
    const meta = { format: 'slide-studio-layout', assets: pack.assets, slides: pack.packed.map((j) => ({ json: j })) };
    const size = JSON.stringify(meta).length, plain = jsons.join('').length;
    window.ssMetaResolve(meta);
    return { assets: pack.assets.length, small: size < plain / 2, same: meta.slides.every((s, i) => s.json === jsons[i]) };
  });
  expect(r).toEqual({ assets: 2, small: true, same: true });
  expect(errors).toEqual([]);
});

test('a PDF made by Slide Studio (packed project copy in the trailer) opens as editable slides', async ({ page }) => {
  const errors = await openEditor(page);
  const n = await page.evaluate(async () => {
    const big = 'data:image/jpeg;base64,' + '/9j/'.repeat(1000);
    const jsons = [1, 2, 3].map((i) => JSON.stringify({ objects: [{ type: 'textbox', text: 'Slayd ' + i, left: 50, top: 50, width: 300 }], background: '#fff', backgroundImage: { type: 'image', src: big } }));
    const pack = window.ssMetaPack(jsons);
    const metaStr = JSON.stringify({ format: 'slide-studio-layout', version: 4, assets: pack.assets, slides: pack.packed.map((j) => ({ json: j, imageNumbers: [] })) });
    const b64 = btoa(unescape(encodeURIComponent(metaStr)));
    const pdf = '%PDF-1.4\n1 0 obj\n<<>>\nendobj\n% %%SS-META-BEGIN:' + b64 + ':SS-META-END%%\n%%EOF\n';
    window.pdfjsLib = window.pdfjsLib || {};                    // the CDN is closed here: the trailer is read before any library
    const file = new File([pdf], 'deck.pdf', { type: 'application/pdf' });
    await window.importPdfClient(file);
    return slides.map((s) => (JSON.parse(s.json).objects[0] || {}).text + '|' + (JSON.parse(s.json).backgroundImage.src === big));
  });
  expect(n).toEqual(['Slayd 1|true', 'Slayd 2|true', 'Slayd 3|true']);
  expect(errors).toEqual([]);
});
