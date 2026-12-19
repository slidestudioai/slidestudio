// v101: a Toyota deck's pictures were offered to the next deck (protozoa) made in the same page: a failed picture
// was replaced by a Toyota photo. Now a new presentation (empty deck or reset_deck) starts a new picture pool.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('a new deck gets a new picture pool; reset_deck drops the earlier deck pictures', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const sent = [];
    const realSend = WebSocket.prototype.send;
    WebSocket.prototype.send = function (d) { try { sent.push(JSON.parse(d)); } catch (e) {} };
    const ask = () => { sendOverSocket({ prompt: 'x' }); return window._ssLastAiPayload; };
    // 1) a deck with content and an old pool (Toyota)
    window._ssImagePool = [{ url: 'https://a/toyota.jpg', kind: 'photo', seen: 1 }];
    window._ssRejected = new Set(['https://a/bad.jpg']);
    window.ssIsPristineDeck = () => false;
    const p1 = ask().deck_session;
    const keptWhileSameDeck = window._ssImagePool.length;
    // 2) reset_deck in the answer: this answer's own results stay, the old ones go
    window._ssImagePool.push({ url: 'https://a/amoeba.jpg', kind: 'photo', seen: 1 });
    window.ssDropOldPictures();
    const afterReset = window._ssImagePool.map((x) => x.url);
    // the server's next image_pool event still lists the old picture: it is filtered out
    window._ssImagePool = [{ url: 'https://a/toyota.jpg' }, { url: 'https://a/amoeba.jpg' }];
    if (window._ssPoolDropOld && window._ssPoolOld) window._ssImagePool = window._ssImagePool.filter((x) => !window._ssPoolOld.has(x.url));
    const afterEvent = window._ssImagePool.map((x) => x.url);
    // 3) the next message uses a new pool
    const p2 = ask().deck_session;
    // 4) an empty deck (New presentation) also starts a new pool
    window._ssImagePool = [{ url: 'https://a/amoeba.jpg' }];
    window.ssIsPristineDeck = () => true;
    const p3 = ask().deck_session;
    WebSocket.prototype.send = realSend;
    return { p1, p2, p3, keptWhileSameDeck, afterReset, afterEvent, pool3: window._ssImagePool.length, rej: window._ssRejected.size };
  });
  expect(r.keptWhileSameDeck).toBe(1);                       // the same deck keeps its pool
  expect(r.afterReset).toEqual(['https://a/amoeba.jpg']);
  expect(r.afterEvent).toEqual(['https://a/amoeba.jpg']);
  expect(r.p2).not.toBe(r.p1);
  expect(r.p3).not.toBe(r.p2);
  expect(r.pool3).toBe(0);
  expect(r.rej).toBe(0);
});

test('a YouTube poster is never used as a picture', async ({ page }) => {
  await openEditor(page);
  const slotted = await page.evaluate(async () => {
    const cv = await createFabricCanvasFromElements([{ type: 'image', src: 'https://i.ytimg.com/vi/abc/hqdefault.jpg', left: 480, top: 100, width: 400, height: 300 }], '#fff');
    return cv.getObjects().some((o) => o.ssSlotId || o.ssMediaSlot);
  });
  expect(slotted).toBe(true);                                // a slot: it is replaced, never shown
});
