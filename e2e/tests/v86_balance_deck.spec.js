// The balance covers fewer slides than asked: the slides that fit are kept. Before, the «deck is short» check at the
// closing ``` of the answer re-ran the whole answer (reset_deck first) and the balance stopped the rebuild -> 1 slide left.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

function deckReply(n) {
  const el = (i) => [{ type: 'rect', left: 40, top: 40, width: 880, height: 460, fill: '#F1F5F9', rx: 16, ry: 16 },
    { type: 'text', text: 'Sarlavha ' + i, left: 72, top: 64, width: 520, height: 52, fontSize: 40, fill: '#0F172A' }];
  const acts = [{ action: 'reset_deck', keep: 1 }, { action: 'replace_slide', slide: 1, background: '#FFFFFF', elements: el(1) }];
  for (let i = 2; i <= n; i++) acts.push({ action: 'insert_slide', after: i - 1, background: '#FFFFFF', elements: el(i) });
  return 'Tayyor!\n```json\n' + JSON.stringify({ reply_text: 'ok', actions: acts }) + '\n';
}

test('balance 5, 8 slides written: the deck keeps the slides that fit, it never falls back to 1', async ({ page }) => {
  const errors = await openEditor(page);
  const n = await page.evaluate(async (body) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // the state of a turn started with 5 pages left (05_ai_chat.js)
    window.__ssTurnSlides = 0; window.__ssTurnWarned = false; window.__ssTurnBal = 5;
    isAiStreaming = true; currentAiStreamBuffer = '';
    handleAiResponseStream(body);                                      // the AI writes the slides…
    for (let i = 0; i < 80; i++) { await wait(250); if (!isAiApplyingCommands && slides.length >= 6) break; }
    await wait(1500);
    handleAiResponseStream('```');                                    // …the closing fence comes after they are built
    await wait(3000);
    for (let i = 0; i < 40 && isAiApplyingCommands; i++) await wait(250);
    isAiStreaming = false;
    return slides.length;
  }, deckReply(8));
  expect(n).toBeGreaterThanOrEqual(5);                                // slide 1 + up to 5 new ones
  expect(n).toBeLessThan(8);
  expect(errors).toEqual([]);
});

test('the AI only promised an edit («…tekislayman») without actions: it is asked once more and the slide changes', async ({ page }) => {
  const errors = await openEditor(page);
  await page.evaluate(() => {
    supabaseToken = 'devtok'; currentUserEmail = 't@e2e.uz';
    window.ensureValidToken = async () => true;
    window.clientAiSearch = function (req) { socket.send(JSON.stringify({ type: 'search_result', id: req.id, results: [] })); };
    toggleAISidebar(true);
  });
  await page.waitForFunction(() => socket && socket.readyState === 1);
  await page.fill('#aiSidebarInput', 'tuzatib ber vada-test');
  await page.evaluate(() => sendSidebarAiPrompt());
  await page.waitForFunction(() => isAiStreaming, null, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => !isAiStreaming, null, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  const t = await page.evaluate(() => { saveCurrentSlideState(); return (JSON.parse(slides[0].json).objects || []).filter((o) => /text/.test(o.type)).map((o) => o.text); });
  expect(t).toContain('Sarlavha 1');                                    // the actions of the 2nd answer were applied
  expect(errors).toEqual([]);
});
