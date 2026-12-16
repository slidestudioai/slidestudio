// v101: «cut the picture out of this book page». The picture model gives the picture's area as a crop; place_image
// and image elements cut exactly that area from the ORIGINAL photo and keep its shape (before: the whole page photo
// was put on the slide, or the photo was stretched to the box first and then cut — a squashed picture).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('place_image / image element with crop: only the picture area, not stretched', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(async () => {
    // a «book page» 1000 x 1400: text lines (grey) and one red picture area at x 10-90 %, y 30-70 %
    const c = document.createElement('canvas'); c.width = 1000; c.height = 1400;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 1400);
    g.fillStyle = '#999'; for (let y = 40; y < 1380; y += 40) g.fillRect(60, y, 880, 10);
    g.fillStyle = '#e11d48'; g.fillRect(100, 420, 800, 560);
    const page = c.toDataURL('image/png');
    slides = [0, 1].map(() => ({ json: JSON.stringify({ background: '#ffffff', objects: [] }), thumb: '', imageNumbers: [] }));
    activeIndex = 0; _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
    pendingImagesStore = [{ globalNum: 7, number: 7, base64: page }];
    const crop = { left: 10, top: 30, right: 10, bottom: 30 };
    await executeAiCommands({ actions: [{ action: 'place_image', slide: 1, image_number: 7, crop, left: 480, top: 120, width: 420, height: 300 }] });
    await new Promise((res) => setTimeout(res, 400));
    const im = canvas.getObjects().find((o) => o.type === 'image');
    // what is drawn: sample the colour in the middle and near the edges of the placed picture
    canvas.renderAll();
    const ctx = canvas.getContext('2d'), z = canvas.getZoom ? canvas.getZoom() : 1, vpt = canvas.viewportTransform;
    const px = (x, y) => Array.from(ctx.getImageData(Math.round((x * vpt[0] + vpt[4])), Math.round((y * vpt[3] + vpt[5])), 1, 1).data).slice(0, 3);
    const b = im.getBoundingRect(true, true);
    const el = await (async () => { const cv = await createFabricCanvasFromElements([{ type: 'image', src: page, crop, left: 40, top: 40, width: 400, height: 400 }], '#fff');
      const o = cv.getObjects().find((x) => x.type === 'image'); return { w: o.width * o.scaleX, h: o.height * o.scaleY, ratio: (o.width * o.scaleX) / (o.height * o.scaleY), cropY: Math.round(o.cropY) }; })();
    return {
      ratio: b.width / b.height, w: Math.round(b.width), h: Math.round(b.height),
      mid: px(b.left + b.width / 2, b.top + b.height / 2), edge: px(b.left + 6, b.top + 6),
      cropX: Math.round(im.cropX), cropY: Math.round(im.cropY), el,
    };
  });
  // the red area is 800 x 560 (ratio 1.43): the placed picture keeps that shape and shows only red
  expect(Math.abs(r.ratio - 800 / 560)).toBeLessThan(0.05);
  expect(r.cropX).toBe(100); expect(r.cropY).toBe(420);
  expect(r.mid[0]).toBeGreaterThan(200); expect(r.mid[1]).toBeLessThan(80);
  expect(r.edge[0]).toBeGreaterThan(200); expect(r.edge[1]).toBeLessThan(80);
  expect(Math.abs(r.el.ratio - 800 / 560)).toBeLessThan(0.05);
  expect(r.el.cropY).toBe(420);
  expect(errors).toEqual([]);
});
