// v101: AI slides — text never lies over text (phone size). Before, a card with two headings and two paragraphs got
// «Galen» pushed under its own paragraph and fonts of 26 px next to 14 px (js/23_v36_fixes.js SSFlowText).
const { test, expect } = require('@playwright/test');
const { openEditor } = require('./helpers');
test.use({ viewport: { width: 390, height: 844 }, isMobile: true });
test('AI card and stacked bullets: no overlapping text, one font scale per card', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const long = "Tarixni bilish — kelajakni qurishning asosi. Stomatologiya qadimgi davrdan boshlab rivojlangan va bugungi zamonaviy tibbiyotning muhim qismiga aylangan. ";
    const layouts = {
      stacked: [
        { type: 'text', text: 'Xulosa', left: 60, top: 40, width: 840, fontSize: 44, fontWeight: 'bold', fontFamily: 'Times New Roman' },
        { type: 'text', text: '• ' + long, left: 60, top: 130, width: 840, fontSize: 24, fontFamily: 'Times New Roman' },
        { type: 'text', text: '• ' + long, left: 60, top: 220, width: 840, fontSize: 24, fontFamily: 'Times New Roman' },
        { type: 'text', text: '• ' + long + long, left: 60, top: 310, width: 840, fontSize: 24, fontFamily: 'Times New Roman' },
        { type: 'text', text: 'Tarixni bilish — kelajak kaliti', left: 60, top: 460, width: 840, fontSize: 26, fontStyle: 'italic', fontFamily: 'Georgia' },
      ],
      card: [
        { type: 'rect', left: 40, top: 150, width: 440, height: 340, fill: '#fff' },
        { type: 'text', text: 'Gippokrat (mil. avv. V–IV asr)', left: 60, top: 170, width: 400, fontSize: 26, fontWeight: 'bold', fontFamily: 'Times New Roman' },
        { type: 'text', text: long, left: 60, top: 215, width: 400, fontSize: 22, fontFamily: 'Arial' },
        { type: 'text', text: 'Galen (mil. avv. II asr)', left: 60, top: 330, width: 400, fontSize: 26, fontWeight: 'bold', fontFamily: 'Times New Roman' },
        { type: 'text', text: long, left: 60, top: 375, width: 400, fontSize: 22, fontFamily: 'Arial' },
      ],
    };
    const b = 'Karies va pulpitni erta aniqlash tish to\'qimalar tuzilishini bilishdan boshlanadi va davom etadi.';
    layouts.checks = [{ type: 'rect', left: 40, top: 120, width: 440, height: 400, fill: '#fff' },
      { type: 'text', text: 'Nega bu bilim kerak?', left: 60, top: 140, width: 400, fontSize: 26, fontWeight: 'bold', fontFamily: 'Arial' }];
    [190, 250, 310, 370].forEach((t) => {
      layouts.checks.push({ type: 'rect', left: 60, top: t + 4, width: 22, height: 22, fill: '#0aa' });
      layouts.checks.push({ type: 'text', text: b, left: 96, top: t, width: 364, fontSize: 22, fontFamily: 'Arial' });
    });
    const out = {};
    for (const k in layouts) {
      const cv = await createFabricCanvasFromElements(JSON.parse(JSON.stringify(layouts[k])), '#fff');
      const t = cv.getObjects().filter(o => o.type === 'textbox');
      const rows = t.map(o => ({ txt: o.text.slice(0, 12), top: Math.round(o.top), boxH: Math.round(o._boxH || 0), h: Math.round(o.height), textH: Math.round(o.calcTextHeight()), fs: o.fontSize, base: o._baseFont }));
      const bad = [];
      for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
        const a = t[i], b = t[j];
        const ah = Math.min(a.calcTextHeight(), a.height), bh = Math.min(b.calcTextHeight(), b.height);
        const ox = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
        const oy = Math.min(a.top + ah, b.top + bh) - Math.max(a.top, b.top);
        if (ox > 3 && oy > 3) bad.push(i + '-' + j + ':' + Math.round(oy));
      }
      const marks = cv.getObjects().filter(o => o.type === 'rect' && o.width < 40).map(o => Math.round(o.top));
      out[k] = { rows, bad, marks };
    }
    return out;
  });
  expect(r.stacked.bad).toEqual([]);
  expect(r.card.bad).toEqual([]);
  expect(r.stacked.rows.map(x => x.fs)).toEqual([44, 24, 24, 24, 26]);          // enough room: the AI's sizes are kept
  const c = r.card.rows;
  expect(c.map(x => x.txt.slice(0, 5))).toEqual(['Gippo', 'Tarix', 'Galen', 'Tarix']);   // order kept
  expect(c[0].fs).toBe(c[2].fs); expect(c[1].fs).toBe(c[3].fs);                  // same scale in the card
  expect(c[1].fs).toBeGreaterThanOrEqual(15);
  for (let i = 1; i < c.length; i++) expect(c[i].top).toBeGreaterThanOrEqual(c[i - 1].top + c[i - 1].textH);
  expect(c[3].top + c[3].textH).toBeLessThanOrEqual(490);                        // inside the card
  // every ✓ stays at the first line of its own text (before, the texts moved down and the ✓ stayed on top of them)
  const k = r.checks, items = k.rows.slice(1);
  expect(k.bad).toEqual([]);
  k.marks.forEach((m, i) => { expect(m).toBeGreaterThanOrEqual(items[i].top - 2); expect(m).toBeLessThan(items[i].top + 20); });
});

test('a bullet that starts under its own ✓ moves right of it (Xulosa last line)', async ({ page }) => {
  await openEditor(page);
  const r = await page.evaluate(async () => {
    const els = [{ type: 'rect', left: 48, top: 160, width: 864, height: 340, fill: '#e6f4ea' }];
    [180, 230, 280, 330].forEach((t, i) => {
      els.push({ type: 'rect', left: 70, top: t + 4, width: 24, height: 24, fill: '#1b7f3b' });
      els.push({ type: 'text', text: 'Genetik maslahat va oilaviy skrining muhim profilaktik chora.', left: i === 3 ? 66 : 108, top: t, width: i === 3 ? 820 : 778, fontSize: 22, fontFamily: 'Arial' });
    });
    const cv = await createFabricCanvasFromElements(els, '#fff');
    const marks = cv.getObjects().filter((o) => o.type === 'rect' && o.width < 40);
    const texts = cv.getObjects().filter((o) => o.type === 'textbox');
    return texts.map((t, i) => ({ left: Math.round(t.left), markRight: Math.round(marks[i].left + marks[i].width * (marks[i].scaleX || 1)) }));
  });
  r.forEach((x) => expect(x.left).toBeGreaterThan(x.markRight));
  expect(r[3].left).toBe(r[0].left);                                               // the same gap as the other bullets
});
