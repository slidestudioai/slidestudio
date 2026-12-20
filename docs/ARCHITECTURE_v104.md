# v104 — Editor mechanics and AI structure

This document explains the logic behind the v104 changes and maps it to the code.

## 1. Text box sizing

| Handle | What changes | Code |
|---|---|---|
| Corner (`tl` `tr` `bl` `br`) | The font size and the width scale by the same factor `k`. Per-character sizes scale too. The height becomes the real text height. | `scaleTextboxBy()` in `js/17_ux_fix.js` |
| Side (`ml` `mr`) | Only the width changes. The font stays the same and the text re-wraps (left, center or right alignment is kept). The height follows the text. The top edge stays in place. | `object:resizing` → `autoHeight()` in `js/17_ux_fix.js` |
| Top / bottom (`mt` `mb`) | These handles are hidden. The height is always the text height. | `tuneSelection()` in `js/17_ux_fix.js` |

```
k  = scaleX of this frame (fabric resets it to 1 after every frame)
fs = clamp(fontSize * k, 4, 400);  k = fs / fontSize
width *= k;  _baseFont *= k;  styles[*][*].fontSize *= k
_boxH  = naturalHeight(text at fs) + 1          // no empty space
```

## 2. Snapping (smart guides)

- **Candidate lines.** The slide edges and centre, plus the left, centre and right (top, middle and bottom) of every other object. Objects that cover at least 95 % of the slide do not count. The lines are computed once per drag, with at most 60 objects. Cost: O(n) per frame.
- **Threshold.** `pull = clamp(6 / cssScale, 3, 12)` slide px, so the threshold is about 6 px on the screen. On a phone the slide is shown at about 0.35×; a fixed 8 slide px was less than 3 px under the finger.
- **Escape (deadzone).** A line pulls only once per drag. When the pointer moves `pull` px past the line, the key `kind+edge@line` is marked `released`. The line does not pull again until `mouse:up`.
- **Bypass.** Hold Alt, Ctrl or ⌘ and nothing snaps.
- **Nudge = no snapping.** Arrow keys (1 px, Shift 5 px) and the phone arrows call `ssNudge(dx, dy)`. It fires `object:moving` with `ssNoSnap: true`, and the snapping listener only hides the guides. Before this fix, the phone nudge ran the magnet and pulled the object back onto the line it had just left.
- **Cleanup.** The guides are hidden and the drag state is reset on `mouse:up`, `object:modified`, `selection:cleared` and `touchcancel` (see `js/72_touch_gestures.js`).

Code: `js/09_editor_ui.js` (`_snapLines`, `_snapPull`, `_snapPick`, `handleSnapping`) and `js/73_nudge.js`.

## 3. Phone toolbar

The primary row fits the screen without sideways scrolling (`flex: 1 1 0`). Secondary actions are under **More**.

| Selected | Primary row | More |
|---|---|---|
| Text | Edit · Position · Font · Size · Colour · Copy · Delete · More | Bold, Italic, Align, Forward, Back, Center, Zoom, Done |
| Picture | Adjust · Position · Crop · Copy · Delete · More | Forward, Back, Center, Zoom, Done |
| Shape | Colour · Position · Adjust · Copy · Delete · More | same as Picture |

**Position** opens the arrows. A tap moves 1 px. Holding repeats 1 px, then 5 px.

## 4. AI: the deck as the source of truth

Every slide in `deck_state.presentation` carries:

```json
{ "slide": 4, "title": "Xulosa", "role": "conclusion", "layout": "hero",
  "background": "#ffffff",
  "objects": [ { "id": 12, "type": "text", "left": 48, "top": 220, "width": 864, "height": 70, "z": 0,
                 "text": "Xulosa", "fontSize": 52 },
               { "id": 13, "type": "icon", "icon": "lucide:rocket", "fill": "#4f46e5", "left": 72, "top": 174, "width": 48, "height": 48, "z": 1 } ] }
```

- **Role:** `cover` (slide 1), `agenda` (Reja / Agenda / Plan), `conclusion` (the last 2 slides whose title matches Xulosa / Rahmat / Savollar / Conclusion / Итоги…), otherwise `body`.
- **Layout:** `hero | split_image | full_image | two_columns | cards_N | big_stat | quote | table | chart | process | text_list | empty`. It is computed from the object boxes (`SSDeck.describe` in `js/74_ai_layout.js`).

From this, the server adds a block to the system prompt (`deck_outline_block` in `backend/services/prompt_builder.py`):

```
[DECK OUTLINE — SOURCE OF TRUTH FOR STRUCTURE] (slide · role · layout · title)
  1. cover · hero · «Quyosh energiyasi»
  2. body · cards_3 · «Afzalliklari»
  3. body · split_image · «Qanday ishlaydi»
  4. conclusion · hero · «Xulosa»
STRUCTURE RULES:
- New content slides go INSIDE the body: insert_slide "after": 3 (= right BEFORE the closing slide 4) …
- «N ta qil» (total N): add the missing slides right after the body slide each one continues …
- Before placing anything, read the boxes: a new text / picture goes into FREE space …
LAYOUT VARIETY RULE: every new or rebuilt slide uses a layout DIFFERENT from the slide before and after it …
```

**Safety net in the client** (`SSDeck.insertPoint`):

```
if after >= slideCount and slideCount >= 3 and the user did not ask for "the end":
    k = slideCount
    while slide[k] is a conclusion made BEFORE this reply: k -= 1
    after = k                                   # right before the closing slide(s)
remember remap[orig + 1] = after + 1            # later "slide": N in the same reply follow the moved slide
```

A deck built from scratch in the same reply keeps its own order. Slides made in this reply are skipped by the guard.

## 5. Overlap prevention (grid)

`SSLayout.avoidText(objects, picture)`:

1. When a picture covers more than 4 % of a text box, mark the slide on a 12 px grid. The busy cells are the text boxes, buttons and other pictures, each with 10 px padding. The safe margin is 16 px.
2. For every row, keep a histogram of free cells above it. For every run of columns, the maximal free rectangle scores the area of the picture that fits inside it with its aspect ratio kept and no larger than asked. The cost is O(rows · cols²), which is about 1 ms for 80×45 cells.
3. Move the picture to the centre of the best rectangle. If no rectangle holds at least 25 % of the picture (and at least 120×80), leave it where it was.

The check runs on `place_image` and `place_image_url`, and after `CardFit.fit` on every slide the AI builds.

## 6. Light vector icons (Iconify)

- **AI element:** `{"type":"icon","icon":"lucide:rocket","left":N,"top":N,"width":48,"height":48,"fill":"#hex"}`.
- **Flow:** fetch `https://api.iconify.design/<set>/<name>.svg` → `fabric.loadSVGFromString` → a vector group (`ssIcon` keeps the name). The stroke and fill are painted in the given colour, or in the title colour if none is given.
- **Fallbacks:** a wrong name falls back to `/search?query=<last part>&prefixes=lucide,tabler,ph,material-symbols,mdi`. A slow icon is skipped after 4 s, so the slide build never waits longer than that.
- **Size:** about 1–3 KB per icon in the saved deck. It stays sharp at any size and exports to PowerPoint as editable shapes.
- **UI:** the **Shapes** menu has an icon search at the top. A tap adds the icon in the deck's accent colour.

## 7. Themes and variety

The 32 vector themes in `js/51_design_themes.js` (colour, decor, fonts and a card style) remain the base. The system prompt now also has:

- a **layout sequence** for new decks: hero → agenda → split_image → cards_3 → big_stat/quote → two_columns → process → split_image (mirrored) → table/chart → … → closing hero;
- a rule to pick, for an existing deck, the layout that differs from both neighbours and is used least.
