// v129: slides of an AI answer must not be lost when the answer is not perfect
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

const slide = (i, text) => ({ background: '#ffffff', elements: [{ type: 'text', text: text || 'Matn ' + i, left: 80, top: 80, width: 500, height: 60, fontSize: 32 }] });
const deck = (n) => [{ action: 'reset_deck', keep: 1 }, { action: 'replace_slide', slide: 1, ...slide(1) }]
  .concat(Array.from({ length: n - 1 }, (_, k) => ({ action: 'insert_slide', after: k + 1, ...slide(k + 2) })));

// feeds one answer to the editor in small pieces, the way the socket does
async function play(page, text, piece = 37) {
  return page.evaluate(async ([text, piece]) => {
    currentBotMsgId = appendAiChatMessage('bot', '💭');
    startAiStream();
    for (let i = 0; i < text.length; i += piece) { handleAiResponseStream(text.slice(i, i + piece)); await new Promise((r) => setTimeout(r, 1)); }
    await finishAiStream();
    return {
      texts: slides.map((s) => (JSON.parse(s.json).objects || []).map((o) => o.text).filter(Boolean).join('|')),
      chat: document.getElementById(currentBotMsgId).innerText,
    };
  }, [text, piece]);
}

test('a quote that is not escaped inside a text does not lose the slides after it', async ({ page }) => {
  await openEditor(page);
  const json = JSON.stringify({ actions: deck(5) }).replace('Matn 2', 'Matn "ikki" bor');
  const r = await play(page, 'Tayyor.\n```json\n' + json + '\n```');
  expect(r.texts).toEqual(['Matn 1', 'Matn "ikki" bor', 'Matn 3', 'Matn 4', 'Matn 5']);
  expect(r.chat).not.toContain('xato bor edi');
});

test('one single quote sign (5" ekran) in a text', async ({ page }) => {
  await openEditor(page);
  const json = JSON.stringify({ actions: deck(5) }).replace('Matn 2', 'Ekran 5" va 6 ta');
  const r = await play(page, 'Tayyor.\n```json\n' + json + '\n```');
  expect(r.texts).toEqual(['Matn 1', 'Ekran 5" va 6 ta', 'Matn 3', 'Matn 4', 'Matn 5']);
});

test('one slide with a missing bracket does not lose the others', async ({ page }) => {
  await openEditor(page);
  const json = JSON.stringify({ actions: deck(5) }).replace(/("text":"Matn 3"[^}]*)\}\]\}/, '$1}');
  const r = await play(page, 'Tayyor.\n```json\n' + json + '\n```');
  expect(r.texts).toEqual(['Matn 1', 'Matn 2', 'Matn 3', 'Matn 4', 'Matn 5']);
});

test('the connection drops in the middle of the JSON: the rest is asked for, not given up', async ({ page }) => {
  await openEditor(page);
  const full = 'Tayyor.\n```json\n' + JSON.stringify({ actions: deck(6) }) + '\n```';
  const r = await page.evaluate(async (full) => {
    window._ssAiReq = { id: 'r1' };
    _streamCtx = { id: 'c1', prompt: 'x' };
    currentBotMsgId = appendAiChatMessage('bot', '💭');
    startAiStream();
    handleAiResponseStream(full.slice(0, 700));
    await aiProcessingQueue;
    socket.onclose();
    const st = window._ssResumeState();
    const before = slides.length;
    if (st) await _ssOnResumeMessage({ type: 'resume_result', request_id: 'r1', stream_text: full, finish_reason: 'stop' });
    await aiProcessingQueue;
    return { resume: !!st, before, after: slides.length };
  }, full);
  expect(r.resume).toBe(true);
  expect(r.before).toBeLessThan(6);
  expect(r.after).toBe(6);
});

test('the AI stops its JSON to search a picture and then writes the deck again', async ({ page }) => {
  await openEditor(page);
  await page.evaluate(() => {
    supabaseToken = 'devtok'; currentUserEmail = 't@e2e.uz';
    window.ensureValidToken = async () => true;
    window.clientAiSearch = function (req) { socket.send(JSON.stringify({ type: 'search_result', id: req.id, results: [] })); };
    toggleAISidebar(true);
  });
  await page.waitForFunction(() => socket && socket.readyState === 1);
  await page.fill('#aiSidebarInput', 'yarim-json 5 ta slayd rasm');
  await page.evaluate(() => sendSidebarAiPrompt());
  await page.waitForFunction(() => isAiStreaming, null, { timeout: 5000 });
  await page.waitForFunction(() => !isAiStreaming, null, { timeout: 40_000 });
  const r = await page.evaluate(() => ({
    texts: slides.map((s) => ((JSON.parse(s.json).objects || []).map((o) => o.text).filter(Boolean)[0]) || ''),
    chat: document.getElementById(currentBotMsgId).innerText,
  }));
  expect(r.texts).toEqual(['Sarlavha 1', 'Sarlavha 2', 'Sarlavha 3', 'Sarlavha 4', 'Sarlavha 5']);
  expect(r.chat).toContain('Boshladim');
  expect(r.chat).toContain('Davom etaman');
  expect(r.chat).not.toContain('"action"');
  expect(r.chat).not.toContain('xato bor edi');
});
