// v101: «the answer is finished but "👁 Ko'ryapman: yuklangan rasmlar…" keeps spinning». When nothing could be looked at,
// the server now sends vision_notes {error:'no_images'}; and when the answer ends, every running step row stops.
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');

test('a running agent step stops spinning when the answer ends', async ({ page }) => {
  const errors = await openEditor(page);
  const r = await page.evaluate(async () => {
    const box = document.getElementById('aiChatBody');
    const msg = document.createElement('div'); msg.id = 'ssTestBotMsg'; msg.innerHTML = '<div class="msg-text">Javob</div>';
    (box || document.body).appendChild(msg);
    currentBotMsgId = 'ssTestBotMsg';
    AiSearchUI.step('vision', "👁 Ko'ryapman: yuklangan rasmlar…", 'run');
    AiSearchUI.step('plan', 'Reja tuzyapman…', 'run');
    await new Promise((res) => setTimeout(res, 50));
    const before = document.querySelectorAll('.ai-search-row.ss-step.searching').length;
    AiSearchUI.thinkingFinal();
    const rows = Array.from(document.querySelectorAll('.ai-search-row.ss-step'));
    return {
      before,
      running: document.querySelectorAll('.ai-search-row.ss-step.searching, .ai-search-row.ss-step .spin').length,
      vision: (rows.find((x) => x.dataset.step === 'vision') || {}).textContent || '',
      plan: (rows.find((x) => x.dataset.step === 'plan') || {}).className || '',
      hasBox: !!box,
    };
  });
  expect(r.before).toBe(2);
  expect(r.running).toBe(0);
  expect(r.vision).toContain("Ko'ra olmadim");
  expect(r.plan).toContain('ok');
  expect(errors).toEqual([]);
});
