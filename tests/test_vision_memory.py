"""v99: the picture check must not decode many huge pictures at once (the 512 MB server fell over: 502/503/429)."""
import asyncio
import io

from PIL import Image

from backend.services import vision


def _jpeg(w, h):
    b = io.BytesIO()
    Image.new("RGB", (w, h), (200, 30, 30)).save(b, "JPEG", quality=60)
    return b.getvalue()


def test_big_jpeg_is_shrunk():
    out = vision.normalise(_jpeg(4000, 3000))
    im = Image.open(io.BytesIO(out))
    assert max(im.size) <= vision.VISION_MAX_SIDE


def test_giant_picture_is_skipped(monkeypatch):
    monkeypatch.setattr(vision, "VISION_MAX_PIXELS", 1_000_000)
    assert vision.normalise(_jpeg(1200, 1000)) is None
    assert vision.normalise(_jpeg(900, 900)) is not None


def test_decodes_run_few_at_a_time(monkeypatch):
    live = {"n": 0, "max": 0}
    import time

    def slow(data):
        live["n"] += 1
        live["max"] = max(live["max"], live["n"])
        time.sleep(0.05)
        live["n"] -= 1
        return b"x"

    monkeypatch.setattr(vision, "normalise", slow)
    monkeypatch.setattr(vision, "_DECODE_SEM", None)
    data = "data:image/png;base64,iVBORw0KGgo="

    async def go():
        return await asyncio.gather(*[vision.load(data) for _ in range(12)])

    res = asyncio.run(go())
    assert all(r == b"x" for r in res)
    assert live["max"] <= vision.VISION_DECODE_PARALLEL
