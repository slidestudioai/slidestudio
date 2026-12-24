"""v127: one place that reads a Wikimedia Commons search answer.

On the live server the same search was empty once and full a few seconds later, with HTTP 200 both times. The API can
also refuse inside a 200 answer ({"error": {...}}), which looked like «nothing found». So: an empty or refused answer
is asked for once more after a short pause, and a refusal that stays is raised. An HTTP error (429 …) is not repeated:
asking again at once only makes the limit last longer.
"""
import time
from typing import Any, Callable

RETRY_DELAY = 0.8


class WikimediaRefused(Exception):
    pass


def search_pages(fetch: Callable[[], Any], retry_empty: bool = True) -> dict:
    """`fetch` returns the parsed JSON answer. Gives {page id: page}; {} when there really is nothing."""
    for attempt in (0, 1):
        d = fetch()
        d = d if isinstance(d, dict) else {}
        pages = (d.get("query") or {}).get("pages") or {}
        if pages:
            return pages
        err = d.get("error")
        if attempt == 0 and (err or retry_empty):
            time.sleep(RETRY_DELAY)
            continue
        break
    if err:
        info = err if isinstance(err, dict) else {"info": err}
        msg = f"{info.get('code') or 'error'}: {info.get('info') or ''}"
        print(f"[WIKIMEDIA] refused: {msg[:160]}")
        raise WikimediaRefused(msg)
    print(f"[WIKIMEDIA] empty answer, keys={sorted(d)}")
    return {}
