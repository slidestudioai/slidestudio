"""AI text edits written INTO the user's own PPTX (v102).

The bot used to read only the text of an uploaded PPTX and build a new deck in the bot's design, so pressing
«🤖 AI bilan matnini tahrirlash» changed the user's design. Here the original file stays as it is: every slide
paragraph gets an id ("<slide>.<paragraph>"), the AI returns new text for some ids, and only the text of those
paragraphs is replaced. Fonts, colours, pictures, layouts and every other file in the package are copied unchanged.
"""
from __future__ import annotations

import io
import json
import re
import zipfile
from typing import Dict, List, Set, Tuple

from lxml import etree

_A = "http://schemas.openxmlformats.org/drawingml/2006/main"
_P = "http://schemas.openxmlformats.org/presentationml/2006/main"
_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_PR = "http://schemas.openxmlformats.org/package/2006/relationships"
_Q = lambda ns, tag: f"{{{ns}}}{tag}"

SYSTEM = """You edit the text of the user's own PowerPoint file. The design (fonts, colours, pictures, layout) is kept
by the program: you only change words. Return ONLY one JSON object, no markdown:
{"reply": "<one short sentence to the user, in the user's language>",
 "edits": [{"id": "<paragraph id from the list>", "text": "<the new full text of that paragraph>"}]}
Rules:
- Change only the paragraphs the request needs. Do not list paragraphs you leave as they are.
- Use ids exactly as given. You cannot add new slides, shapes or paragraphs; "text": "" empties a paragraph.
- Keep each new text about as long as the old one (the box size does not change), unless the user asks to shorten
  or lengthen it. Do not add bullet characters: bullets come from the design.
- Translation: translate every paragraph the request covers.
- If the request is only a question or chat, or it needs things you cannot do (new slides, pictures, a new design),
  return "edits": [] and say in "reply" what you can do: change, shorten, fix, rewrite or translate the text."""


def _rels_target(z: zipfile.ZipFile, part: str, rid: str) -> str:
    folder, name = part.rsplit("/", 1)
    rels = etree.fromstring(z.read(f"{folder}/_rels/{name}.rels"))
    for r in rels.iter(_Q(_PR, "Relationship")):
        if r.get("Id") == rid:
            t = r.get("Target") or ""
            if t.startswith("/"):
                return t.lstrip("/")
            parts = folder.split("/")
            for seg in t.split("/"):
                if seg == "..":
                    parts.pop()
                elif seg and seg != ".":
                    parts.append(seg)
            return "/".join(parts)
    return ""


def slide_parts(z: zipfile.ZipFile) -> List[str]:
    """Slide XML parts in the order the presentation shows them."""
    try:
        pres = etree.fromstring(z.read("ppt/presentation.xml"))
        out = []
        for s in pres.iter(_Q(_P, "sldId")):
            t = _rels_target(z, "ppt/presentation.xml", s.get(_Q(_R, "id")) or "")
            if t in z.namelist():
                out.append(t)
        if out:
            return out
    except Exception:
        pass
    names = [n for n in z.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)]
    return sorted(names, key=lambda n: int(re.search(r"(\d+)\.xml$", n).group(1)))


def _para_text(p) -> str:
    out = []
    for el in p:
        if el.tag in (_Q(_A, "r"), _Q(_A, "fld")):
            t = el.find(_Q(_A, "t"))
            out.append(t.text or "" if t is not None else "")
        elif el.tag == _Q(_A, "br"):
            out.append("\n")
    return "".join(out)


def paragraphs(data: bytes) -> List[dict]:
    """[{"n": 1, "paras": [{"id": "1.0", "text": "..."}]}] — only paragraphs with text."""
    slides = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for n, part in enumerate(slide_parts(z), 1):
            root = etree.fromstring(z.read(part))
            paras = []
            for k, p in enumerate(root.iter(_Q(_A, "p"))):
                t = _para_text(p).strip()
                if t:
                    paras.append({"id": f"{n}.{k}", "text": t})
            slides.append({"n": n, "paras": paras})
    return slides


def prompt(slides: List[dict], request: str, cap: int = 24000) -> str:
    lines = []
    for s in slides:
        lines.append(f"--- slide {s['n']} ---")
        for p in s["paras"]:
            lines.append(json.dumps({"id": p["id"], "text": p["text"][:600]}, ensure_ascii=False))
    body = "\n".join(lines)
    if len(body) > cap:
        body = body[:cap] + "\n… (the rest of the file is cut)"
    return f"PARAGRAPHS OF THE FILE:\n{body}\n\nUSER REQUEST: {request.strip()[:1500]}"


def clean_edits(raw, slides: List[dict]) -> Dict[str, str]:
    """AI edits -> {id: text}, only real ids whose text really changes."""
    have = {p["id"]: p["text"] for s in slides for p in s["paras"]}
    out: Dict[str, str] = {}
    for e in raw if isinstance(raw, list) else []:
        if not isinstance(e, dict):
            continue
        pid, txt = str(e.get("id") or "").strip(), e.get("text")
        if pid in have and isinstance(txt, str):
            txt = txt.replace("\r", "").strip()[:2000]
            if txt != have[pid]:
                out[pid] = txt
    return out


def _set_text(p, text: str) -> None:
    runs = [el for el in p if el.tag in (_Q(_A, "r"), _Q(_A, "fld"))]
    first = runs[0]
    rpr = first.find(_Q(_A, "rPr"))
    for el in list(p):
        if el.tag in (_Q(_A, "r"), _Q(_A, "fld"), _Q(_A, "br")):
            p.remove(el)
    end = p.find(_Q(_A, "endParaRPr"))
    pos = list(p).index(end) if end is not None else len(p)
    for i, line in enumerate(text.split("\n")):
        if i:
            br = etree.Element(_Q(_A, "br"))
            if rpr is not None:
                br.append(etree.fromstring(etree.tostring(rpr)))
            p.insert(pos, br)
            pos += 1
        r = etree.Element(_Q(_A, "r"))
        if rpr is not None:
            r.append(etree.fromstring(etree.tostring(rpr)))
        t = etree.SubElement(r, _Q(_A, "t"))
        t.text = line
        p.insert(pos, r)
        pos += 1


def apply(data: bytes, edits: Dict[str, str]) -> Tuple[bytes, Set[int]]:
    """Writes the edits into the file. Returns the new file and the numbers of the slides that changed."""
    changed: Set[int] = set()
    src = zipfile.ZipFile(io.BytesIO(data))
    parts = slide_parts(src)
    new_xml: Dict[str, bytes] = {}
    for n, part in enumerate(parts, 1):
        mine = {k: v for k, v in edits.items() if k.split(".", 1)[0] == str(n)}
        if not mine:
            continue
        root = etree.fromstring(src.read(part))
        for k, p in enumerate(root.iter(_Q(_A, "p"))):
            txt = mine.get(f"{n}.{k}")
            if txt is not None and any(el.tag in (_Q(_A, "r"), _Q(_A, "fld")) for el in p):
                _set_text(p, txt)
                changed.add(n)
        new_xml[part] = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            dst.writestr(info, new_xml.get(info.filename) or src.read(info.filename))
    src.close()
    return out.getvalue(), changed
