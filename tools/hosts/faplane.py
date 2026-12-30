"""faplane.com — KVS tube, search with its 'long' duration filter; /video/<id>/<slug>/."""
import re
import urllib.parse

import util
from hosts import kvs, listing

SITE = "https://faplane.com"
HOST = "fp"
MAX_PAGES = 2
VIDEO_RE = re.compile(r'href="(?:https?://faplane\.com)?(/video/(\d+)/[^"]+)"')


def search(name, variants=()):
    bases = (
        f"{SITE}/search?q={urllib.parse.quote_plus(util.slugify(name))}&duration=long",
        f"{SITE}/search?q={urllib.parse.quote_plus(name)}&duration=long",
    )
    for base in bases:
        items = kvs.crawl(base, SITE, page_url=lambda b, n: f"{b}&page={n}", max_pages=MAX_PAGES)
        if items:
            return _finish(items)
        items = _generic(base)
        if items:
            return _finish(items)
    return []


def _generic(base):
    """Fallback for a skin change: anchor windows, titles off the URL slug."""
    try:
        rows = listing.crawl(base, VIDEO_RE, max_pages=MAX_PAGES,
                             page_url=lambda b, n: f"{b}&page={n}")
    except Exception:  # noqa: BLE001
        return []
    out = []
    for href, dur in rows:
        page = href if href.startswith("http") else SITE + href
        found = re.search(r"/video/(\d+)/", page)
        if not found:
            continue
        tail = page.rstrip("/").rsplit("/", 1)[-1].split("?")[0]
        out.append({"id": found.group(1), "title": tail.replace("-", " "),
                    "dur": dur, "page": page, "embed": f"{SITE}/embed/{found.group(1)}/",
                    "thumb": "", "quality": ""})
    return out


def _finish(items):
    for item in items:
        item["host"] = HOST
        item["kind"] = "mp4"
        item["by_model"] = False
    return items
