// v101: a picture the picture model said does not fit (a tractor for a dentistry slide) is never put on a slide,
// even when the AI writes its URL: it is handled like a dead link and the slot takes a looked-at picture instead.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('a rejected picture is replaced by a seen one from the pool', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const png = (c) => { const k = document.createElement('canvas'); k.width = 64; k.height = 40; const x = k.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 64, 40); return k.toDataURL('image/png'); };
    const bad = location.origin + '/favicon-96x96.png?tractor', good = location.origin + '/favicon-48x48.png?dentist', blind = location.origin + '/icon-192.png?blind';
    window._ssRejected = new Set([bad]);
    window._ssImagePool = [{ url: blind, kind: 'photo' }, { url: good, kind: 'photo', seen: 1 }];
    const cv = await createFabricCanvasFromElements([{ type: 'image', src: bad, left: 480, top: 100, width: 400, height: 300 }], '#fff');
    const json = JSON.stringify(cv.toJSON(['ssSlotId', 'ssSlotEl']));
    slides.push({ json, thumb: '', imageNumbers: [] }); await loadSlideCanvasAsync(slides.length - 1);
    for (let i = 0; i < 60; i++) {
      const im = canvas.getObjects().find((o) => o.type === 'image' && !o.ssSlotId);
      if (im) return { w: im.width, orig: im.ssSrcUrl || im._ssOrigSrc || '', src: im.getSrc ? im.getSrc() : im.src, slots: canvas.getObjects().filter((o) => o.ssSlotId).length };
      await new Promise((r) => setTimeout(r, 250));
    }
    return { src: null, objs: canvas.getObjects().map((o) => o.type + ':' + (o.src || o.ssSlotId || '')) };
  });
  expect(r.orig).toContain('dentist');          // the seen picture, not the rejected «tractor» or the blind one
  expect(r.w).toBe(48);
});
