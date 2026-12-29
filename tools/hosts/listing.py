"""Generic tube-listing helpers: anchor harvest with its card window, and a pager.

Every tube site on the list is the same shape under the paint: a listing of
<a href="/video/..."> cards, a duration printed inside the card. The card window
runs from an anchor's end to the next anchor — that is where the duration lives.
If a host changes its markup the duration comes back 0 and the entry is dropped
by the runtime floor, which is a refused order rather than a wrong one.
"""
import re
import time

import net
import util

MAX_PAGES = 3       # per listing per run: bounded paging keeps a roster sweep inside budget
SLEEP_S = 0.15
WINDOW_CHARS = 1200
PAIR_RE = re.compile(r"(\d{1,2}:\d{2}(?::\d{2})?)\s*/\s*(\d{1,2}:\d{2}(?::\d{2})?)")


def cards(html, href_re):
    """[(url, window)] — window is the card body up to the next anchor, capped."""
    hits = list(href_re.finditer(html))
    out = []
    for i, hit in enumerate(hits):
        end = hits[i + 1].start() if i + 1 < len(hits) else len(html)
        out.append((hit.group(1), html[hit.end(): min(end, hit.end() + WINDOW_CHARS)]))
    return out


def duration_of(window):
    """Seconds from the card. A preview/total pair ('0:26 / 42:41') yields the total."""
    pairs = PAIR_RE.findall(window or "")
    if pairs:
        return util.parse_duration(pairs[-1][1])
    return util.parse_duration(window or "")


def crawl(base, href_re, max_pages=MAX_PAGES, page_url=None):
    """[(url, duration_s)] over a listing and its first pages.

    page_url(base, n) builds page n; the default is the KVS '/<n>/' suffix.
    """
    build = page_url or (lambda b, n: f"{b.rstrip('/')}/{n}/")
    seen = {}
    html = net.fetch(base)
    _collect(html, href_re, seen)
    for n in range(2, max_pages + 1):
        try:
            page = net.fetch(build(base, n))
        except Exception:  # noqa: BLE001 - a pager that 404s just ends the walk
            break
        time.sleep(SLEEP_S)
        if not _collect(page, href_re, seen):
            break
    return list(seen.items())


def _collect(html, href_re, seen):
    fresh = 0
    for url, window in cards(html, href_re):
        dur = duration_of(window)
        if url not in seen:
            seen[url] = dur
            fresh += 1
        elif dur and not seen[url]:
            seen[url] = dur
    return fresh
