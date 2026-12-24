// v126: the picture window — when the server finds nothing (no key, sources answer 429) the user's browser searches itself.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

const CORS = { 'Access-Control-Allow-Origin': '*' };
async function setup(page, { server, wikiStatus = 200 }) {
  const calls = { wiki: [], openverse: 0 };
  await openEditor(page);
  const img = (n) => new URL('/e2e-img/' + n, page.url()).href;
  await page.route('**/api/media-search**', (r) => (server === null ? r.fulfill({ status: 500, body: '' })
    : r.fulfill({ json: { results: server.map((n) => ({ url: img(n), thumbnail: img(n), is_gif: false })), has_more: false, errors: { wikimedia: '429' } } })));
  await page.route('https://commons.wikimedia.org/**', (r) => {
    const u = new URL(r.request().url());
    calls.wiki.push(u.searchParams.get('gsrsearch'));
    if (wikiStatus !== 200) return r.fulfill({ status: wikiStatus, headers: CORS, body: '' });
    const gif = /gif/.test(u.searchParams.get('gsrsearch'));
    const pg = (i, name, mime) => ({ index: i, imageinfo: [{ url: img(name), thumburl: img(name), mime }] });
    const first = u.searchParams.get('gsroffset') === '0';
    return r.fulfill({ headers: CORS, json: { query: { pages: !first ? {} : gif ? { 1: pg(1, 'w.gif', 'image/gif') }
      : { 2: pg(2, 'w2.png', 'image/png'), 1: pg(1, 'w1.png', 'image/jpeg'), 3: pg(3, 'w3.tif', 'image/tiff') } } } });
  });
  await page.route('https://api.openverse.org/**', (r) => { calls.openverse++; return r.fulfill({ status: 429, headers: CORS, body: '' }); });
  return calls;
}
const urls = (page, kind) => page.evaluate(async (k) => ((await mediaFetchRaw(k, 'flower', 1)) || { results: [] }).results.map((x) => x.url.split('/').pop()), kind);

test('server finds no picture: the window shows the browser results', async ({ page }) => {
  const calls = await setup(page, { server: [] });
  await page.evaluate(() => openMediaBrowser('images'));
  await expect(page.locator('#mediaBrowserModal img[src*="w1.png"]')).toBeVisible();
  await expect(page.locator('#mediaBrowserModal img[src*="w2.png"]')).toBeVisible();
  await expect(page.locator('#mediaBrowserModal img[src*="w3.tif"]')).toHaveCount(0);     // cannot be shown on a slide
  expect(calls.wiki[0]).toContain('filetype:bitmap');
  expect(calls.openverse).toBeGreaterThan(0);                                             // one refused source does not spoil the other
});

test('server error: the browser still searches', async ({ page }) => {
  await setup(page, { server: null });
  expect(await urls(page, 'image')).toEqual(['w1.png', 'w2.png']);
});

test('server has pictures: the browser does not search', async ({ page }) => {
  const calls = await setup(page, { server: ['s1.png'] });
  expect(await urls(page, 'image')).toEqual(['s1.png']);
  expect(calls.wiki.length + calls.openverse).toBe(0);
});

test('every source refuses: empty answer, no crash', async ({ page }) => {
  await setup(page, { server: [], wikiStatus: 429 });
  expect(await urls(page, 'image')).toEqual([]);
});

test('GIF: the browser asks Wikimedia by mime type', async ({ page }) => {
  const calls = await setup(page, { server: [] });
  expect(await urls(page, 'gif')).toEqual(['w.gif']);
  expect(calls.wiki[0]).toContain('filemime:image/gif');
});
