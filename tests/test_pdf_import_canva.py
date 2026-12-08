"""v94: PDF import of Canva-style files (backend/pdf_import.py).

Canva writes one text object per letter, draws each letter more than once (shadow / effect layers), scales the font
with the text matrix and puts pictures inside groups (form XObjects) that flip them. Before: one text box per letter,
4x too big, pictures upside down / in the wrong place, and a 12-page PDF became 26 MB (120 MB in the editor)."""
import base64
import io
import zlib

import pytest

pdf_import = pytest.importorskip("backend.pdf_import")
pytest.importorskip("pypdfium2")
from PIL import Image  # noqa: E402

PAGE_W, PAGE_H = 1440, 810


def _image_rgb(w=600, h=400):
    """Top half red, bottom half blue (raster order: first rows are the top)."""
    im = Image.new("RGB", (w, h), (220, 20, 20))
    im.paste((20, 40, 220), (0, h // 2, w, h))
    return im.tobytes(), w, h


def _build_pdf() -> bytes:
    px, iw, ih = _image_rgb()
    img_stream = zlib.compress(px)
    # the picture sits in a group that flips the page upside down; the picture's own matrix flips it back (Canva)
    form = b"q 300 0 0 -200 100 600 cm /Im1 Do Q"
    text = (b"BT /F1 45 Tf 0 0 0 rg 1.59 0 0 1.59 201 699 Tm (Orol dengizi) Tj ET\n"      # shadow layer
            b"BT /F1 45 Tf 0.8 0.1 0.1 rg 1.59 0 0 1.59 200 700 Tm (Orol dengizi) Tj ET\n"  # the letters again
            b"BT /F1 20 Tf 0.1 0.1 0.1 rg 200 500 Td (Birinchi qator matni) Tj ET\n"
            b"BT /F1 20 Tf 0.1 0.1 0.1 rg 200 476 Td (ikkinchi qator matni) Tj ET\n")
    content = b"q /Fm1 Do Q\n" + text
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Resources << /Font << /F1 5 0 R >> "
        b"/XObject << /Fm1 6 0 R >> >> /Contents 4 0 R >>" % (PAGE_W, PAGE_H),
        b"<< /Length %d >>\nstream\n" % len(content) + content + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Type /XObject /Subtype /Form /BBox [0 0 %d %d] /Matrix [1 0 0 -1 0 %d] "
        b"/Resources << /XObject << /Im1 7 0 R >> >> /Length %d >>\nstream\n" % (PAGE_W, PAGE_H, PAGE_H, len(form))
        + form + b"\nendstream",
        b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 "
        b"/Filter /FlateDecode /Length %d >>\nstream\n" % (iw, ih, len(img_stream)) + img_stream + b"\nendstream",
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.7\n")
    offs = []
    for i, o in enumerate(objs, 1):
        offs.append(out.tell())
        out.write(b"%d 0 obj\n" % i + o + b"\nendobj\n")
    xref = out.tell()
    out.write(b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1))
    for off in offs:
        out.write(b"%010d 00000 n \n" % off)
    out.write(b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref))
    return out.getvalue()


@pytest.fixture(scope="module")
def result():
    return pdf_import.convert(_build_pdf())


def _objs(result, kind):
    return [o for o in result["slides"][0]["json"]["objects"] if o["type"] == kind]


def test_letters_become_one_line_not_one_box_per_letter(result):
    texts = [o["text"] for o in _objs(result, "textbox")]
    assert "Orol dengizi" in texts                         # not «O», «r», «o»… and not «OOrrooll»
    assert sum(t.count("Orol") for t in texts) == 1       # the second (shadow) layer is not a second box


def test_font_size_includes_the_text_matrix(result):
    title = next(o for o in _objs(result, "textbox") if o["text"] == "Orol dengizi")
    s = 960 / PAGE_W
    assert abs(title["fontSize"] - 45 * 1.59 * s) < 2     # 47.7 px — before: the size came out ~4x too big


def test_text_colour_is_read_from_the_page(result):
    title = next(o for o in _objs(result, "textbox") if o["text"] == "Orol dengizi")
    r, g, b = (int(title["fill"][i:i + 2], 16) for i in (1, 3, 5))
    assert r > 150 and g < 90 and b < 90                    # red, as drawn (not the black shadow)


def test_lines_of_one_paragraph_are_one_text_box(result):
    para = [o for o in _objs(result, "textbox") if "qator" in o["text"]]
    assert len(para) == 1 and para[0]["text"].count("\n") == 1


def test_picture_in_a_flipped_group_is_upright_and_in_place(result):
    import pypdfium2 as pdfium
    ims = _objs(result, "image")
    assert len(ims) == 1
    im = ims[0]
    s = 960 / PAGE_W
    # 300 x 200 pt at x=100, y 600 -> 400 in the group; the group flips y (810 - y): page y 210..410 (PDF, y up)
    # -> its top edge is 810 - 410 = 400 pt from the top of the page
    assert abs(im["left"] - 100 * s) < 2 and abs(im["width"] * im["scaleX"] - 300 * s) < 2
    assert abs(im["top"] - 400 * s) < 2 and abs(im["height"] * im["scaleY"] - 200 * s) < 2
    pil = Image.open(io.BytesIO(base64.b64decode(im["src"].split(",", 1)[1]))).convert("RGB")
    got_top = pil.getpixel((pil.width // 2, 2))
    page = pdfium.PdfDocument(_build_pdf())[0].render(scale=1).to_pil().convert("RGB")
    want_top = page.getpixel((250, 400 + 3))   # what the PDF really shows at the picture's top
    assert sum(abs(a - b) for a, b in zip(got_top, want_top)) < 90


def test_picture_is_only_as_big_as_shown(result):
    im = _objs(result, "image")[0]
    shown_w = im["width"] * im["scaleX"]
    assert im["width"] <= shown_w * pdf_import.IMG_ZOOM + 2      # 600 px picture shown at 200 px -> 400 px, not 600


def test_family_name_is_kept():
    assert pdf_import._family_of("AAAAAA+MrDafoe-Regular")[0] == "Mr Dafoe"
    assert pdf_import._family_of("BAAAAA+OpenSans-Bold")[:2] == ("Open Sans", True)
    assert pdf_import._family_of("ArialMT")[0] == "Arial"


def test_a_15_mb_pdf_is_accepted_by_the_server(client):
    # Canva PDFs are 15-20 MB; the limit was 10 MB -> refused -> the browser opened flat page pictures
    data = _build_pdf()
    data = data.replace(b"%PDF-1.7\n", b"%PDF-1.7\n%" + b"x" * (15 * 1024 * 1024) + b"\n", 1)
    r = client.post("/api/import/pdf", content=data, headers={"Content-Type": "application/pdf"})
    assert r.status_code == 200, r.text[:200]
    assert any(o.get("text") == "Orol dengizi" for o in r.json()["slides"][0]["json"]["objects"])
