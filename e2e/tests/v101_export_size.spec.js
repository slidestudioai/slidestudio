// v101: a downloaded file carried every picture twice (once for PowerPoint / the PDF page, once in the hidden
// Slide Studio copy). PPTX: the copy now points to the media file (ss-media:...). PDF: the copy is deflated.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { openEditor } = require('./helpers');
test.setTimeout(180000);

async function dl(page, fn) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.evaluate((f) => window[f](), fn)]);
  const p = await d.path();
  return { size: fs.statSync(p).size, b64: fs.readFileSync(p).toString('base64'), name: d.suggestedFilename() };
}
async function open(page, o) {
  await page.evaluate(async ([b, n]) => {
    const u8 = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
    await processImportFile(new File([u8], n));
    await new Promise((r) => setTimeout(r, 1500));
  }, [o.b64, o.name]);
  return page.evaluate(() => { saveCurrentSlideState(); return slides.map((s) => (JSON.parse(s.json).objects || []).filter((x) => x.type === 'image' && /^data:image\//.test(x.src || '')).length); });
}

test('PPTX and PDF: each picture is stored once, and opening the file brings every picture back', async ({ page }) => {
  await openEditor(page);
  page.on('dialog', (d) => d.accept());
  await page.evaluate(async () => {
    window.ssExportNotice = async () => true;
    function photo(seed) {
      const c = document.createElement('canvas'); c.width = 1600; c.height = 1000; const x = c.getContext('2d');
      for (let i = 0; i < 200; i++) { x.fillStyle = `hsl(${(seed * 70 + i * 9) % 360},60%,${30 + (i % 40)}%)`; x.beginPath(); x.arc((i * 137) % 1600, (i * 71) % 1000, 30 + (i % 9) * 25, 0, 7); x.fill(); }
      return c.toDataURL('image/jpeg', 0.92);
    }
    for (let s = 0; s < 4; s++) {
      if (s > 0) { addSlide('title_body'); await new Promise((r) => setTimeout(r, 200)); }
      const src = photo(s);
      await new Promise((res) => fabric.Image.fromURL(src, (im) => { im.set({ left: 480, top: 100, scaleX: 0.27, scaleY: 0.27 }); canvas.add(im); res(); }));
      saveCurrentSlideState();
    }
  });
  const pptx = await dl(page, 'exportPPTX');
  const inside = await page.evaluate(async (b) => {
    const z = await JSZip.loadAsync(b, { base64: true });
    const j = JSON.parse(await z.file('slide-studio/project.json').async('string'));
    return { assets: j.assets || [], projBytes: (await z.file('slide-studio/project.json').async('uint8array')).length };
  }, pptx.b64);
  expect(inside.assets.length).toBe(4);
  expect(inside.assets.every((a) => a.startsWith('ss-media:ppt/media/'))).toBe(true);
  expect(inside.projBytes).toBeLessThan(40000);

  const pdf = await dl(page, 'exportPDF');
  expect(Buffer.from(pdf.b64, 'base64').toString('latin1')).toContain('%%SS-META-BEGIN:z:');

  expect(await open(page, pptx)).toEqual([1, 1, 1, 1]);
  expect(await open(page, pdf)).toEqual([1, 1, 1, 1]);
});
