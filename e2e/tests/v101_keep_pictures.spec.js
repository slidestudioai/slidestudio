// v101: «when I edit something else, the pictures on that slide change». The AI rewrites the slide and keeps a picture
// by its imageNumber (or with a URL it got cut at 160 chars). Before, the picture was lost or its broken URL failed
// and another picture took its place. Now the picture already in the deck is used, and the deck map gives full URLs.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('replace_slide keeps the slide\'s pictures by imageNumber or a cut URL; the AI sees the real URL', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(async () => {
    const pic = (col) => { const c = document.createElement('canvas'); c.width = 120; c.height = 80; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 120, 80); return c.toDataURL('image/png'); };
    const longUrl = 'https://images.example.org/photos/2026/12/very/long/path/to/the/original/picture/of/a/dentist-at-work-with-patient-in-a-modern-clinic-room-high-resolution.jpg?w=1600&h=1067&fit=crop&q=80';
    const A = pic('#16a34a'), B = pic('#2563eb');
    slides = [{ json: JSON.stringify({ background: '#fff', objects: [
      { type: 'textbox', text: 'Eski sarlavha', left: 40, top: 40, width: 500, fontSize: 36 },
      { type: 'image', src: A, ssSrcUrl: longUrl, left: 520, top: 140, width: 120, height: 80, scaleX: 3, scaleY: 3, imageNumber: 3, _oid: 501 },
      { type: 'image', src: B, ssSrcUrl: longUrl.replace('dentist', 'tooth-model'), left: 40, top: 300, width: 120, height: 80, scaleX: 2, scaleY: 2, imageNumber: 4, _oid: 502 },
    ] }), thumb: '', imageNumbers: [3, 4] }];
    activeIndex = 0; _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
    const map = extractDeckStateMap()[0];
    const seen = (map.objects || map.elements || []).filter((o) => o.kind === 'image').map((o) => o.src);
    window._ssImagePool = [{ url: 'https://example.org/other.jpg', kind: 'photo', seen: 1 }];
    await executeAiCommands({ actions: [{ action: 'replace_slide', slide: 1, background: '#fff', elements: [
      { type: 'text', text: 'Yangi sarlavha', left: 40, top: 40, width: 500, fontSize: 36 },
      { type: 'image', imageNumber: 3, left: 500, top: 130, width: 400, height: 260 },
      { type: 'image', src: longUrl.replace('dentist', 'tooth-model').slice(0, 160), left: 40, top: 300, width: 300, height: 200 },
    ] }] });
    await new Promise((res) => setTimeout(res, 800));
    try { saveCurrentSlideState(); } catch (e) {}
    const objs = JSON.parse(slides[0].json).objects;
    const ims = objs.filter((o) => o.type === 'image' || o.type === 'ssMediaSlot');
    return { seen, n: ims.length, srcs: ims.map((o) => (o.src || '').slice(0, 40)), B: B.slice(0, 40), urls: ims.map((o) => o.ssSrcUrl || ''), text: objs.filter((o) => o.type === 'textbox').map((o) => o.text), A: A.slice(0, 40), longUrl };
  });
  expect(r.seen[0]).toBe(r.longUrl);                     // the AI gets the real, whole URL (was cut / missing)
  expect(r.text).toContain('Yangi sarlavha');
  expect(r.n).toBe(2);
  expect(r.srcs).toEqual([r.A, r.B]);                    // the same green and blue pictures, not «other.jpg»
  expect(r.urls.join(' ')).not.toContain('other.jpg');
  expect(r.urls[0]).toBe(r.longUrl);                     // the kept picture still knows its real address
  expect(errors).toEqual([]);
});
