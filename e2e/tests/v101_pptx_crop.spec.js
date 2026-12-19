// v101: a photo cut to its box was drawn again as a PNG (x2) — 1.4 MB per photo and the project copy stored the
// original once more (5 MB for 8 slides). Now the original JPEG is written once and PowerPoint crops it.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { openEditor } = require('./helpers');
test.setTimeout(180000);

test('a cropped photo is one JPEG with a PowerPoint crop, and the project copy points to it', async ({ page }) => {
  await openEditor(page);
  page.on('dialog', (d) => d.accept());
  await page.evaluate(async () => {
    window.ssExportNotice = async () => true;
    const c = document.createElement('canvas'); c.width = 1600; c.height = 900; const x = c.getContext('2d');
    for (let i = 0; i < 300; i++) { x.fillStyle = `hsl(${i * 7},70%,${30 + i % 40}%)`; x.beginPath(); x.arc((i * 137) % 1600, (i * 71) % 900, 20 + i % 60, 0, 7); x.fill(); }
    const src = c.toDataURL('image/jpeg', 0.9);
    await new Promise((res) => fabric.Image.fromURL(src, (im) => {
      im.set({ left: 500, top: 120, cropX: 400, cropY: 0, width: 800, height: 900, scaleX: 0.4, scaleY: 0.4 });
      canvas.add(im); res();
    }));
    saveCurrentSlideState();
  });
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.evaluate(() => window.exportPPTX())]);
  const b64 = fs.readFileSync(await d.path()).toString('base64');
  const r = await page.evaluate(async (b) => {
    const z = await JSZip.loadAsync(b, { base64: true });
    const media = Object.keys(z.files).filter((n) => n.startsWith('ppt/media/'));
    const xml = await z.file('ppt/slides/slide1.xml').async('string');
    const j = JSON.parse(await z.file('slide-studio/project.json').async('string'));
    return { media, srcRect: (xml.match(/<a:srcRect [^>]+>/) || [''])[0], assets: j.assets || [] };
  }, b64);
  expect(r.media.length).toBe(1);
  expect(r.media[0]).toMatch(/\.(jpe?g)$/);                     // a photo stays a JPEG
  expect(r.srcRect).toMatch(/l="25000" r="25000" t="0" b="0"/);  // 400..1200 of 1600 px: PowerPoint crops it
  expect(r.assets.every((a) => a.startsWith('ss-media:'))).toBe(true);   // the project copy is not stored twice
});
