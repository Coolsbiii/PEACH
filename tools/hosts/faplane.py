"""faplane.com — KVS tube, search with its 'long' duration filter; /video/<id>/<slug>/."""
import re
import urllib.parse

import util
from hosts import listing

SITE = "https://faplane.com"
HOST = "fp"
VIDEO_RE = re.compile(r'href="(?:https?://faplane\.com)?(/video/(\d+)/[^"]+)"')
MAX_PAGES = 2


def search(name, variants=()):
    out, seen = [], set()
    bases = (
        f"{SITE}/search?q={urllib.parse.quote_plus(util.slugify(name))}&duration=long",
        f"{SITE}/search?q={urllib.parse.quote_plus(name)}&duration=long",
    )
    for base in bases:
        try:
            rows = listing.crawl(base, VIDEO_RE, max_pages=MAX_PAGES,
                                 page_url=lambda b, n: f"{b}&page={n}")
        except Exception:  # noqa: BLE001 - a blocked search is this host's zero
            continue
        for href, dur in rows:
            page = href if href.startswith("http") else SITE + href
            found = re.search(r"/video/(\d+)/", page)
            if not found or found.group(1) in seen:
                continue
            seen.add(found.group(1))
            tail = page.rstrip("/").rsplit("/", 1)[-1].split("?")[0]
            out.append({
                "host": HOST, "id": found.group(1), "title": tail.replace("-", " ") or "scene",
                "dur": dur, "page": page, "embed": f"{SITE}/embed/{found.group(1)}/",
                "thumb": "", "quality": "", "kind": "mp4",
            })
        if out:
            break
    return out
