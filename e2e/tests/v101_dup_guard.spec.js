// v101: «the same picture where two different pictures should be». The same photo under two addresses is found by its
// look (64-bit fingerprint) and the later one is replaced by a picture the model looked at; the user's upload stays.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('the same photo twice (two URLs) -> the second one is replaced by a seen pool picture', async ({ page }) => {
  await openEditor(page, undefined, { dupGuard: true });
  const r = await page.evaluate(async () => {
    const photo = (seed, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
      for (let i = 0; i < 12; i++) { g.fillStyle = `hsl(${(seed * 97 + i * 41) % 360},70%,${25 + (i * 37 + seed * 13) % 60}%)`; g.fillRect(((i * 53 + seed * 17) % 100) / 100 * w, ((i * 29 + seed * 31) % 100) / 100 * h, w / 3, h / 3); }
      return c.toDataURL('image/png'); };
    const A = photo(1, 400, 300), A2 = photo(1, 200, 150), U = photo(5, 300, 200);    // A2: the same photo, smaller
    const mk = (src, url, n, extra) => Object.assign({ type: 'image', src, ssSrcUrl: url, left: 500, top: 120, width: 400, height: 300, scaleX: 1, scaleY: 1, imageNumber: n, _oid: 700 + n }, extra || {});
    slides = [
      { json: JSON.stringify({ background: '#fff', objects: [mk(A, 'https://a.example/photo.jpg', 1), mk(photo(2, 400, 300), 'https://c.example/other.jpg', 5, { left: 40 })] }), thumb: '', imageNumbers: [1] },
      { json: JSON.stringify({ background: '#fff', objects: [mk(A2, 'https://b.example/thumb/photo-200.jpg', 2, { scaleX: 2, scaleY: 2, width: 200, height: 150 })] }), thumb: '', imageNumbers: [2] },
      { json: JSON.stringify({ background: '#fff', objects: [mk(U, undefined, 3), mk(U, undefined, 4)] }), thumb: '', imageNumbers: [3, 4] },   // the user's own upload twice
    ];
    activeIndex = 0; _lastRenderedSlideIndex = -1; await loadSlideCanvasAsync(0);
    window._ssImagePool = [{ url: location.origin + '/icon-512.png?blind', kind: 'photo' }, { url: location.origin + '/icon-192.png?seen', kind: 'photo', seen: 1 }];
    const n = await ssDupGuardCheck([0, 1, 2]);
    await new Promise((res) => setTimeout(res, 2500));
    const objs = (i) => JSON.parse(slides[i].json).objects;
    return { n, s1: objs(0)[0].ssSrcUrl, other: objs(0)[1].ssSrcUrl, s2: objs(1)[0].ssSrcUrl || JSON.parse(objs(1)[0].ssSlotEl || '{}').src, s3: objs(2).map((o) => o.type) };
  });
  expect(r.n).toBe(1);
  expect(r.s1).toBe('https://a.example/photo.jpg');            // the first one stays
  expect(r.other).toBe('https://c.example/other.jpg');         // a different photo is not touched
  expect(String(r.s2)).toContain('icon-192.png?seen');         // the repeat -> a looked-at picture (not the blind one)
  expect(r.s3).toEqual(['image', 'image']);                    // the user's own upload twice is the user's choice
});
