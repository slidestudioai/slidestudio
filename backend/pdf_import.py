"""
PDF -> tahrirlanadigan slaydlar (fabric JSON).

Har sahifa: vektor shakllar (to'rtburchak, yumaloq to'rtburchak, ellips, ixtiyoriy chiziq/egri), rasmlar va MATN
alohida obyekt bo'lib chiqadi (rasmga aylantirilmaydi). Matn qatorlari bir xil shrift/rang/chap chegara bo'yicha
bitta matn blokiga birlashtiriladi. Juda murakkab sahifalar (gradient, 600+ shakl) uchun: matnsiz fon rasmi + tahrirlanadigan matn.

Fayl serverda saqlanmaydi: xotirada o'qiladi va javob qaytgach tashlab yuboriladi.
"""
from __future__ import annotations

import base64
import ctypes
import io
import re
from typing import Any, Dict, List, Optional, Tuple

FAB_VER = "5.3.1"
MAX_PAGES = 60
MAX_OBJS = 600
TW, TH = 960.0, 540.0

_SITE_FONTS = {"roboto": "Roboto", "montserrat": "Montserrat", "georgia": "Georgia", "impact": "Impact",
               "caveat": "Caveat", "pacifico": "Pacifico", "couri": "Courier New", "times": "Times New Roman",
               "liberation serif": "Times New Roman", "mono": "Courier New"}


def _pdfium():
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    return pdfium, raw


def _rgba(c: Tuple[int, int, int, int]) -> str:
    r, g, b, a = c
    if a >= 250:
        return "#%02x%02x%02x" % (r, g, b)
    return "rgba(%d,%d,%d,%.2f)" % (r, g, b, a / 255.0)


def _fill_color(raw, obj) -> Tuple[int, int, int, int]:
    r, g, b, a = ctypes.c_uint(), ctypes.c_uint(), ctypes.c_uint(), ctypes.c_uint()
    raw.FPDFPageObj_GetFillColor(obj.raw, r, g, b, a)
    return r.value, g.value, b.value, a.value


def _stroke_color(raw, obj) -> Tuple[int, int, int, int]:
    r, g, b, a = ctypes.c_uint(), ctypes.c_uint(), ctypes.c_uint(), ctypes.c_uint()
    raw.FPDFPageObj_GetStrokeColor(obj.raw, r, g, b, a)
    return r.value, g.value, b.value, a.value


_STYLE_RE = re.compile(r"[-_,]?(?:(?:semi|demi|extra|ultra)?bold|black|heavy|light|thin|medium|regular|book|roman|"
                       r"italic|oblique|condensed|narrow|bd|it|mt|psmt|ps)+$", re.I)
_SYSTEM_FONTS = (("arial", "Arial"), ("helvetica", "Arial"), ("times", "Times New Roman"), ("liberationserif", "Times New Roman"),
                 ("courier", "Courier New"), ("georgia", "Georgia"), ("impact", "Impact"), ("calibri", "Calibri"),
                 ("cambria", "Cambria"), ("verdana", "Verdana"), ("tahoma", "Tahoma"), ("segoe", "Segoe UI"))


def _family_of(name: str, weight: int = 400, italic_angle: int = 0) -> Tuple[str, bool, bool]:
    """«AAAAAA+MrDafoe-Regular» -> («Mr Dafoe», bold, italic). v94: the real family name is kept (Canva / Google fonts
    are loaded by the editor by this name); before, every font that was not on a short list became Arial."""
    name = re.sub(r"^[A-Z]{6}\+", "", name or "").strip()
    low = name.lower()
    bold = weight >= 600 or bool(re.search(r"bold|black|heavy", low))
    italic = italic_angle != 0 or bool(re.search(r"italic|oblique", low))
    flat = re.sub(r"[^a-z]", "", low)
    for key, val in _SYSTEM_FONTS:
        if flat.startswith(key):
            return val, bold, italic
    base = name.split("-")[0].split(",")[0]
    base = _STYLE_RE.sub("", base) or base
    fam = re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", " ", base).strip()
    if not fam or not re.match(r"^[A-Za-z][A-Za-z0-9 ]{1,40}$", fam):
        fam = "Arial"
    return fam, bold, italic


def _font_info(raw, obj) -> Tuple[str, bool, bool]:
    """(family, bold, italic)"""
    try:
        font = raw.FPDFTextObj_GetFont(obj.raw)
        buf = (ctypes.c_char * 160)()
        raw.FPDFFont_GetBaseFontName(font, buf, 160)
        name = buf.value.decode("latin1", "ignore")
        weight = int(raw.FPDFFont_GetWeight(font) or 400)
        ang = ctypes.c_int(0)
        raw.FPDFFont_GetItalicAngle(font, ang)
    except Exception:
        return "Arial", False, False
    return _family_of(name, weight, ang.value)


def _text_of(raw, obj, textpage) -> str:
    n = raw.FPDFTextObj_GetText(obj.raw, textpage.raw, None, 0)
    if not n or n <= 2:
        return ""
    buf = (ctypes.c_ushort * (n // 2 + 2))()
    raw.FPDFTextObj_GetText(obj.raw, textpage.raw, buf, n)
    return bytes(buf)[: max(0, n - 2)].decode("utf-16le", "ignore")


def _eff_matrix(obj):
    """Object -> page matrix. v94: an object inside a group (form XObject) is placed by the group's matrix too —
    pypdfium2 names the group `container` (`parent` is the PAGE, so before the groups were never applied: Canva
    pictures inside groups came out huge, in the wrong place and upside down)."""
    m = obj.get_matrix()
    p = getattr(obj, "container", None)
    guard = 0
    while p is not None and guard < 8:
        try:
            m = m.multiply(p.get_matrix())
        except Exception:
            break
        p = getattr(p, "container", None)
        guard += 1
    return m


def _container_linear(obj) -> Optional[Tuple[float, float, float, float]]:
    """The groups' own turn/flip (2x2 part) on top of the picture's matrix, or None when there is no group."""
    p = getattr(obj, "container", None)
    if p is None:
        return None
    try:
        m = p.get_matrix()
        p = getattr(p, "container", None)
        guard = 0
        while p is not None and guard < 8:
            m = m.multiply(p.get_matrix())
            p = getattr(p, "container", None)
            guard += 1
        a, b, c, d, _, _ = m.get()
        return a, b, c, d
    except Exception:
        return None


def _segments(raw, obj) -> List[Tuple[int, float, float, bool]]:
    out = []
    n = raw.FPDFPath_CountSegments(obj.raw)
    for k in range(n):
        s = raw.FPDFPath_GetPathSegment(obj.raw, k)
        x, y = ctypes.c_float(), ctypes.c_float()
        raw.FPDFPathSegment_GetPoint(s, x, y)
        out.append((int(raw.FPDFPathSegment_GetType(s)), x.value, y.value, bool(raw.FPDFPathSegment_GetClose(s))))
    return out


class _Page:
    def __init__(self, w: float, h: float):
        self.s = min(TW / w, TH / h)
        self.ox = (TW - w * self.s) / 2.0
        self.oy = (TH - h * self.s) / 2.0
        self.h = h
        self.pw, self.ph = w, h

    def X(self, x: float) -> float:
        return self.ox + x * self.s

    def Y(self, y: float) -> float:
        return self.oy + (self.h - y) * self.s


def _base(**kw) -> dict:
    d = {"version": FAB_VER, "originX": "left", "originY": "top", "scaleX": 1, "scaleY": 1, "angle": 0}
    d.update(kw)
    return d


def _shape_from_path(raw, obj, pg: _Page) -> Optional[dict]:
    m = _eff_matrix(obj)
    a, b, c, d, e, f = m.get()
    segs_raw = _segments(raw, obj)
    if len(segs_raw) < 2:
        return None
    fm, st = ctypes.c_int(), ctypes.c_int()
    raw.FPDFPath_GetDrawMode(obj.raw, fm, st)
    do_fill, do_stroke = fm.value != 0, bool(st.value)
    if not do_fill and not do_stroke:
        return None
    fill = _fill_color(raw, obj)
    stroke = _stroke_color(raw, obj)
    sw = ctypes.c_float(1.0)
    raw.FPDFPageObj_GetStrokeWidth(obj.raw, sw)
    scale = (abs(a) + abs(d)) / 2.0 or 1.0
    strokeW = max(0.5, sw.value * scale * pg.s) if do_stroke else 0.0

    pts = [(t, pg.X(a * x + c * y + e), pg.Y(b * x + d * y + f), cl) for (t, x, y, cl) in segs_raw]
    xs = [p[1] for p in pts]
    ys = [p[2] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    w, h = x1 - x0, y1 - y0
    common = dict(fill=_rgba(fill) if do_fill else "rgba(0,0,0,0)",
                  stroke=_rgba(stroke) if do_stroke else None, strokeWidth=strokeW)
    types = [p[0] for p in pts]
    lines, ncurve_pts = types.count(0), types.count(1)
    curves = ncurve_pts // 3
    tol = max(0.6, 0.004 * max(w, h))

    # to'rtburchak
    if curves == 0 and lines in (3, 4, 5) and types[0] == 2:
        on_edge = all((abs(p[1] - x0) < tol or abs(p[1] - x1) < tol) and (abs(p[2] - y0) < tol or abs(p[2] - y1) < tol) for p in pts)
        if on_edge and w > 0.3 and h > 0.3:
            return _base(type="rect", left=x0, top=y0, width=w, height=h, rx=0, ry=0, **common)
    # ellips (4 ta Bezier)
    if curves == 4 and lines == 0 and w > 0.3 and h > 0.3:
        return _base(type="ellipse", left=x0, top=y0, width=w, height=h, rx=w / 2, ry=h / 2, **common)
    # yumaloq to'rtburchak (4 chiziq + 4 egri)
    if curves == 4 and lines in (3, 4) and w > 0.3 and h > 0.3:
        r = 0.0
        k = 0
        while k < len(pts):
            if pts[k][0] == 1 and k >= 1 and k + 2 < len(pts):
                r = max(r, abs(pts[k + 2][1] - pts[k - 1][1]))
                k += 3
            else:
                k += 1
        r = min(r, w / 2, h / 2)
        if r > 0.5:
            return _base(type="rect", left=x0, top=y0, width=w, height=h, rx=r, ry=r, **common)
    # umumiy yo'l
    cmds: List[list] = []
    i = 0
    while i < len(pts):
        t, px, py, cl = pts[i]
        if t == 2:
            cmds.append(["M", px, py])
        elif t == 0:
            cmds.append(["L", px, py])
        elif t == 1 and i + 2 < len(pts):
            cmds.append(["C", px, py, pts[i + 1][1], pts[i + 1][2], pts[i + 2][1], pts[i + 2][2]])
            if pts[i + 2][3]:
                cmds.append(["Z"])
            i += 2
            i += 1
            continue
        if cl:
            cmds.append(["Z"])
        i += 1
    if len(cmds) < 2:
        return None
    if not do_fill and strokeW < 0.5:
        return None
    return _base(type="path", path=cmds, left=x0, top=y0, width=max(w, 0.01), height=max(h, 0.01),
                 pathOffset={"x": x0 + w / 2, "y": y0 + h / 2}, **common)


IMG_ZOOM = 2.0          # pixels per canvas unit (sharp on a 2x screen at 100 % zoom)
IMG_MAX_SIDE = 1920     # never bigger than this
IMG_BUDGET = 40 * 1024 * 1024


def _img_key(raw, obj, W: float, H: float) -> Optional[str]:
    """The same picture used on many pages (Canva repeats its backgrounds) is encoded only once."""
    try:
        n = raw.FPDFImageObj_GetImageDataRaw(obj.raw, None, 0)
        if not n:
            return None
        buf = (ctypes.c_ubyte * n)()
        raw.FPDFImageObj_GetImageDataRaw(obj.raw, buf, n)
        import hashlib
        return "%s|%d|%d|%d" % (hashlib.md5(bytes(buf)).hexdigest(), n, round(W), round(H))
    except Exception:
        return None


def _webp_ok() -> bool:
    try:
        from PIL import features
        return bool(features.check("webp"))
    except Exception:
        return False


def _encode_image(pil, W: float, H: float) -> Tuple[str, int, int]:
    """v94: the picture is made only as big as it is SHOWN on the slide (x2 for sharp screens); a picture with real
    transparency is a WebP (5-10x smaller than PNG; the PPTX export turns it into PNG). Before: up to 1400 px PNG of
    every picture on every page — a 12-page Canva PDF became 26 MB, in the editor over 100 MB."""
    from PIL import Image
    iw, ih = pil.size
    k = min(1.0, (max(W, 1.0) * IMG_ZOOM) / iw, (max(H, 1.0) * IMG_ZOOM) / ih, IMG_MAX_SIDE / max(iw, ih))
    if pil.mode not in ("RGB", "RGBA"):
        pil = pil.convert("RGBA" if ("transparency" in pil.info or pil.mode in ("P", "LA", "PA")) else "RGB")
    if k < 0.999:
        pil = pil.resize((max(1, int(iw * k)), max(1, int(ih * k))), Image.LANCZOS)
    has_alpha = pil.mode == "RGBA"
    if has_alpha:
        hist = pil.getchannel("A").histogram()
        if sum(hist[:250]) <= 0.003 * pil.size[0] * pil.size[1]:
            has_alpha = False               # an alpha channel that hides (almost) nothing: JPEG
    buf = io.BytesIO()
    if has_alpha and _webp_ok():
        pil.save(buf, "WEBP", quality=84, method=4)
        mime = "image/webp"
    elif has_alpha:
        pil.save(buf, "PNG", compress_level=6)
        mime = "image/png"
    else:
        pil.convert("RGB").save(buf, "JPEG", quality=84, optimize=True, progressive=True)
        mime = "image/jpeg"
    return "data:%s;base64,%s" % (mime, base64.b64encode(buf.getvalue()).decode()), pil.size[0], pil.size[1]


def _crop_to_page(pil, left: float, top: float, W: float, H: float, pg: "_Page", pw: float, ph: float):
    """The part of a picture outside the slide is never seen: it is cut off (Canva backgrounds hang over the edges)."""
    x0, y0 = pg.ox, pg.oy
    x1, y1 = pg.ox + pw * pg.s, pg.oy + ph * pg.s
    L, T, R, B = max(left, x0), max(top, y0), min(left + W, x1), min(top + H, y1)
    if R - L < 1 or B - T < 1:
        return None, left, top, W, H
    if L <= left + 0.5 and T <= top + 0.5 and R >= left + W - 0.5 and B >= top + H - 0.5:
        return pil, left, top, W, H
    iw, ih = pil.size
    box = (int((L - left) / W * iw), int((T - top) / H * ih), int(round((R - left) / W * iw)), int(round((B - top) / H * ih)))
    if box[2] - box[0] < 1 or box[3] - box[1] < 1:
        return None, left, top, W, H
    return pil.crop(box), L, T, R - L, B - T


def _apply_group_turn(pil, lin):
    """The rendered picture already has its own turn/flip; a group around it can flip or turn it once more."""
    if not lin:
        return pil
    import math
    from PIL import Image
    a, b, c, d = lin
    if a * d - b * c < 0:                     # a mirror: in PDF space (y up) flip y, then the rest is a pure turn
        pil = pil.transpose(Image.FLIP_TOP_BOTTOM)
        c, d = -c, -d
    ang = math.degrees(math.atan2(b, a))
    if abs(ang) > 0.5:
        q = round(ang / 90.0)
        if abs(ang - q * 90) < 0.5:
            pil = {1: lambda: pil.transpose(Image.ROTATE_90), 2: lambda: pil.transpose(Image.ROTATE_180),
                   -1: lambda: pil.transpose(Image.ROTATE_270), -2: lambda: pil.transpose(Image.ROTATE_180)}.get(q, lambda: pil)()
        else:
            pil = pil.convert("RGBA").rotate(ang, resample=Image.BICUBIC, expand=True)
    return pil


def _image_obj(obj, pg: _Page, budget: List[int], cache: Optional[dict] = None) -> Optional[dict]:
    _, raw = _pdfium()
    try:
        a, b, c, d, e, f = _eff_matrix(obj).get()                 # the picture is the unit square under this matrix
        xs = [e, a + e, c + e, a + c + e]
        ys = [f, b + f, d + f, b + d + f]
        left, right = pg.X(min(xs)), pg.X(max(xs))
        top, bottom = pg.Y(max(ys)), pg.Y(min(ys))
        W, H = right - left, bottom - top
        if W < 1 or H < 1:
            return None
        key = _img_key(raw, obj, W, H) if cache is not None else None
        if key:
            key += "|%d|%d" % (round(left), round(top))
        hit = cache.get(key) if key else None
        if hit is None:
            try:
                pil = obj.get_bitmap(render=True).to_pil()
            except Exception:
                pil = obj.get_bitmap().to_pil()
            pil = _apply_group_turn(pil, _container_linear(obj))
            pil, l2, t2, W2, H2 = _crop_to_page(pil, left, top, W, H, pg, pg.pw, pg.ph)
            if pil is None:
                return None
            hit = _encode_image(pil, W2, H2) + (l2, t2, W2, H2)
            budget[0] += len(hit[0])
            if key:
                cache[key] = hit
        if budget[0] > IMG_BUDGET:
            return None
        src, iw, ih, left, top, W, H = hit
        return _base(type="image", left=left, top=top, width=iw, height=ih, scaleX=W / iw, scaleY=H / ih,
                     src=src, crossOrigin=None, filters=[])
    except Exception:
        return None


def _flush_group(group: List[dict], out: List[dict]) -> None:
    if not group:
        return
    g0 = group[0]
    fs = g0["fs"]
    text = "\n".join(g["text"] for g in group)
    left = min(g["left"] for g in group)
    right = max(g["left"] + g["w"] for g in group)
    align = "left"
    if len(group) > 1:
        lefts = [g["left"] for g in group]
        cents = [g["left"] + g["w"] / 2 for g in group]
        if max(lefts) - min(lefts) > 3 and max(cents) - min(cents) <= 3:
            align = "center"
        elif max(lefts) - min(lefts) > 3 and abs((right - max(g["left"] + g["w"] for g in group))) < 0.1:
            r_edges = [g["left"] + g["w"] for g in group]
            if max(r_edges) - min(r_edges) <= 3:
                align = "right"
    if align == "left" and len(group) > 2:              # v94: justified paragraph (left AND right edges line up)
        lefts = [g["left"] for g in group]
        r_edges = [g["left"] + g["w"] for g in group[:-1]]
        if max(lefts) - min(lefts) <= 3 and max(r_edges) - min(r_edges) <= 3 and group[-1]["left"] + group[-1]["w"] < max(r_edges) - 2:
            align = "justify"
    pitch = (group[-1]["base"] - g0["base"]) / (len(group) - 1) if len(group) > 1 else fs * 1.2
    line_h = max(0.8, min(2.4, pitch / (fs * 1.13)))
    top = g0["base"] - 0.879 * fs - (line_h - 1.0) * 0.0
    width = (right - left) + 4 if align == "justify" else (right - left) * 1.1 + 8
    if align == "center":
        left = (left + right) / 2 - width / 2
    elif align == "right":
        left = right - width + 4
    out.append(_base(type="textbox", left=left, top=top, width=width, text=text, fontSize=round(fs, 1),
                     fontFamily=g0["fam"], fill=g0["color"], fontWeight="bold" if g0["bold"] else "normal",
                     fontStyle="italic" if g0["italic"] else "normal", textAlign=align, lineHeight=round(line_h, 3),
                     splitByGrapheme=False, styles={}, height=fs * 1.13 * line_h * len(group)))


def _text_lines(raw, textpage, pg: _Page) -> List[dict]:
    """v94: text is read character by character from the text page and put together into lines here. Before, every
    PDF text OBJECT became a text box: Canva writes one object per letter (and draws each letter 2-4 times for its
    shadow / effects) -> «O r o l» became hundreds of one-letter boxes, the size came out 4x too big (452 px)."""
    n = raw.FPDFText_CountChars(textpage.raw)
    l, r, b, t = ctypes.c_double(), ctypes.c_double(), ctypes.c_double(), ctypes.c_double()
    ox, oy = ctypes.c_double(), ctypes.c_double()
    fbuf = ctypes.create_string_buffer(160)
    flags = ctypes.c_int(0)
    fonts: Dict[Tuple[str, int], Tuple[str, bool, bool]] = {}
    chars: List[dict] = []
    seen: Dict[str, List[int]] = {}
    space = brk = False
    for i in range(n):
        u = raw.FPDFText_GetUnicode(textpage.raw, i)
        ch = chr(u) if 0 < u < 0x110000 else ""
        if ch in ("\r", "\n"):
            brk = True
            continue
        if not ch or ch.isspace() or u in (0xFFFE, 0xFFFF, 0x2):
            space = True
            continue
        fs = float(raw.FPDFText_GetFontSize(textpage.raw, i) or 0)
        if fs < 1:
            continue
        try:                                  # the size is scaled by the text matrix (Canva: 45 pt x 1.59 = 72 pt)
            fm = raw.FS_MATRIX()
            if raw.FPDFText_GetMatrix(textpage.raw, i, fm):
                k = abs(fm.a * fm.d - fm.b * fm.c) ** 0.5
                if 0.05 < k < 50:
                    fs *= k
        except Exception:
            pass
        raw.FPDFText_GetCharBox(textpage.raw, i, l, r, b, t)
        raw.FPDFText_GetCharOrigin(textpage.raw, i, ox, oy)
        x0, x1, base = l.value, r.value, oy.value
        dup = False
        for j in reversed(seen.get(ch, [])[-40:]):          # the same letter drawn again on (almost) the same spot
            c = chars[j]
            if (abs(c["fs"] - fs) <= 0.06 * fs and abs(c["ox"] - ox.value) <= 0.05 * fs and abs(c["base"] - base) <= 0.12 * fs
                    and abs((c["x1"] - c["x0"]) - (max(x1, ox.value) - min(x0, ox.value))) <= 0.05 * fs):
                dup = True
                break
        if dup:
            continue
        raw.FPDFText_GetFontInfo(textpage.raw, i, fbuf, 160, flags)
        fname = fbuf.value.decode("latin1", "ignore")
        weight = int(raw.FPDFText_GetFontWeight(textpage.raw, i) or 400)
        fk = (fname, weight)
        if fk not in fonts:
            fonts[fk] = _family_of(fname, weight)
        seen.setdefault(ch, []).append(len(chars))
        chars.append({"ch": ch, "x0": min(x0, ox.value), "x1": max(x1, ox.value), "ox": ox.value, "base": base, "fs": fs,
                      "font": fonts[fk], "sp": space, "br": brk})
        space = brk = False
    lines: List[dict] = []
    cur = None
    for c in chars:
        if cur is not None:
            fs = cur["fs"]
            gap = c["x0"] - cur["x1"]
            # script fonts: a letter's box can reach far over the next one, so the pen position (origin) decides
            same = (abs(c["base"] - cur["base"]) <= 0.3 * fs and 0.75 <= c["fs"] / fs <= 1.33
                    and c["ox"] >= cur["ox"] - 0.25 * fs and (gap <= 1.6 * fs or (c["sp"] and gap <= 6 * fs)))   # justified
            if same:
                if c["sp"] or gap > 0.45 * fs:          # the text page puts the real spaces in («1 960» before)
                    cur["text"] += " "
                cur["text"] += c["ch"]
                cur["x1"] = max(cur["x1"], c["x1"])
                cur["ox"] = c["ox"]
                continue
            lines.append(cur)
        cur = {"text": c["ch"], "x0": c["x0"], "x1": c["x1"], "ox": c["ox"], "base": c["base"], "fs": c["fs"], "font": c["font"]}
    if cur is not None:
        lines.append(cur)
    out = []
    for ln in lines:
        fam, bold, italic = ln["font"]
        fs = ln["fs"] * pg.s
        out.append({"text": ln["text"].strip(), "left": pg.X(ln["x0"]), "w": max(4.0, (ln["x1"] - ln["x0"]) * pg.s),
                    "base": pg.Y(ln["base"]), "fs": fs, "fam": fam, "bold": bold, "italic": italic, "color": "#000000"})
    return [x for x in out if x["text"] and x["fs"] >= 4.0]      # smaller than 4 px: a texture, not text to edit


def _hide_text(raw, objs) -> None:
    for o in objs:
        if o.type == raw.FPDF_PAGEOBJ_TEXT:
            try:
                raw.FPDFTextObj_SetTextRenderMode(o.raw, raw.FPDF_TEXTRENDERMODE_INVISIBLE)
            except Exception:
                pass


def _color_lines(lines: List[dict], with_text, without_text, pg: _Page) -> List[dict]:
    """v94: the colour of each line is taken from the page as it is drawn (page with text vs. without it). Canva
    fills titles with a pattern/effect that has no plain fill colour — it was read as black or invisible."""
    from PIL import ImageChops, ImageStat
    W, H = with_text.size
    keep = []
    for ln in lines:
        x0 = max(0, int(ln["left"] - pg.ox)); x1 = min(W, int(ln["left"] - pg.ox + ln["w"]) + 1)
        y0 = max(0, int(ln["base"] - pg.oy - 0.95 * ln["fs"])); y1 = min(H, int(ln["base"] - pg.oy + 0.3 * ln["fs"]) + 1)
        if x1 - x0 < 1 or y1 - y0 < 1:
            continue
        a = with_text.crop((x0, y0, x1, y1))
        d = ImageChops.difference(a, without_text.crop((x0, y0, x1, y1))).convert("L")
        hi = d.getextrema()[1]
        if hi < 40:
            continue                         # not visible on the page (hidden / white-on-white text): no box for it
        thr = max(40, int(hi * 0.6))
        mask = d.point(lambda v, t=thr: 255 if v >= t else 0)
        med = ImageStat.Stat(a, mask).median
        ln["color"] = "#%02x%02x%02x" % tuple(int(v) for v in med[:3])
        keep.append(ln)
    return keep


def _convert_page(pdf, page, pg_index: int, budget: List[int], cache: Optional[dict] = None) -> Tuple[dict, dict]:
    pdfium, raw = _pdfium()
    w, h = page.get_size()
    pg = _Page(w, h)
    textpage = page.get_textpage()
    objs = list(page.get_objects(max_depth=6))
    n_paths = sum(1 for o in objs if o.type == raw.FPDF_PAGEOBJ_PATH)
    n_shade = sum(1 for o in objs if o.type == raw.FPDF_PAGEOBJ_SHADING)
    stats = {"fallback": False, "objects": len(objs)}
    out: List[dict] = []
    bg = "#ffffff"
    bg_image = None
    complex_page = n_shade > 0 or n_paths > MAX_OBJS
    if not complex_page:
        for o in objs:
            t = o.type
            try:
                if t == raw.FPDF_PAGEOBJ_PATH:
                    sh = _shape_from_path(raw, o, pg)
                    if not sh:
                        continue
                    if (not out and sh["type"] == "rect" and sh["width"] >= TW * 0.98 * (w * pg.s / TW) and sh["height"] >= h * pg.s * 0.98
                            and not sh.get("stroke") and isinstance(sh["fill"], str) and sh["fill"].startswith("#")):
                        bg = sh["fill"]
                        continue
                    out.append(sh)
                elif t == raw.FPDF_PAGEOBJ_IMAGE:
                    im = _image_obj(o, pg, budget, cache)
                    if im:
                        out.append(im)
            except Exception:
                continue
            if len(out) > MAX_OBJS + 200:
                break
    lines = []
    try:
        lines = _text_lines(raw, textpage, pg)
    except Exception:
        lines = []
    try:
        with_text = page.render(scale=pg.s).to_pil().convert("RGB") if lines else None
        _hide_text(raw, objs)
        if lines:
            lines = _color_lines(lines, with_text, page.render(scale=pg.s).to_pil().convert("RGB"), pg)
        if complex_page:
            stats["fallback"] = True                 # text-free picture of the page + editable text over it
            sc = min(2.0, 1920.0 / max(w, h))
            pil = page.render(scale=sc).to_pil().convert("RGB")
            buf = io.BytesIO()
            pil.save(buf, "JPEG", quality=84, optimize=True, progressive=True)
            budget[0] += len(buf.getvalue())
            bg_image = {"type": "image", "version": FAB_VER, "left": pg.ox, "top": pg.oy, "originX": "left", "originY": "top",
                        "scaleX": (w * pg.s) / pil.width, "scaleY": (h * pg.s) / pil.height,
                        "src": "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()}
    except Exception:
        pass
    group: List[dict] = []
    for rec in lines:
        if group:
            g = group[-1]
            fs = rec["fs"]
            gap = rec["base"] - g["base"]
            same = (abs(g["fs"] - fs) <= max(0.6, fs * 0.06) and g["fam"] == rec["fam"] and g["bold"] == rec["bold"]
                    and _close_color(g["color"], rec["color"]) and 0.9 * fs <= gap <= 2.1 * fs)
            near = abs(g["left"] - rec["left"]) <= 3.0 or abs((g["left"] + g["w"] / 2) - (rec["left"] + rec["w"] / 2)) <= 4.0 \
                or abs((g["left"] + g["w"]) - (rec["left"] + rec["w"])) <= 3.0
            if same and near:
                rec["color"] = g["color"]
                group.append(rec)
                continue
            _flush_group(group, out)
        group = [rec]
    _flush_group(group, out)
    fab = {"version": FAB_VER, "objects": out, "background": bg}
    if bg_image:
        fab["backgroundImage"] = bg_image
    return fab, stats


def _close_color(a: str, b: str) -> bool:
    try:
        x = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
        y = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
        return sum(abs(p - q) for p, q in zip(x, y)) <= 60
    except Exception:
        return a == b


def convert(data: bytes) -> Dict[str, Any]:
    pdfium, _raw = _pdfium()
    pdf = pdfium.PdfDocument(data)
    n = min(len(pdf), MAX_PAGES)
    slides: List[dict] = []
    budget = [0]
    cache: Dict[str, Any] = {}
    fallback = 0
    title = ""
    try:
        meta = pdf.get_metadata_dict()
        title = (meta.get("Title") or "").strip()
    except Exception:
        pass
    for i in range(n):
        page = pdf[i]
        try:
            fab, st = _convert_page(pdf, page, i, budget, cache)
            fallback += 1 if st.get("fallback") else 0
        except Exception:
            fab = {"version": FAB_VER, "objects": [], "background": "#ffffff"}
        slides.append({"json": fab})
    return {"slides": slides, "title": title, "pages": len(pdf), "fallback_pages": fallback}
