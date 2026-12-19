"""v101: «shu haqida qilib ber» + a photo of a page: the topic is IN the picture. The picture queries were written
from the bare words before the AI looked at the upload and came out as «water splash close up» for a deck about
amino acid disorders. Now the eyes look first and their notes are the search topic."""
import inspect

import main


def test_the_upload_is_looked_at_before_the_picture_queries_are_written():
    src = inspect.getsource(main)
    look = src.index("_seen_notes = await _vision_prepass(")
    search = src.index("_extra = await _deep_presearch(")
    assert look < search
    assert "The topic is shown in the picture(s) the user uploaded" in src


def test_the_search_check_judges_by_what_the_upload_shows():
    t = main._search_topic("shu haqida qilib ber", {"_seen_notes": "a textbook page: Aminokislotalar almashinuvining buzilishi"})
    assert "Aminokislotalar" in t and "shu haqida" in t
    assert main._search_topic("BMW", {}) == "BMW"
