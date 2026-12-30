"""fpo.xxx — KVS sister tube of porntrex: performer search, same card markup."""
import re

import util
from hosts import kvs, listing

SITE = "https://www.fpo.xxx"
HOST = "fpo"
MAX_PAGES = 2
VIDEO_RE = re.compile(r'href="(?:https?://(?:www\.)?fpo\.xxx)?(/video/(\d+)/[^"]+)"')


def search(name, variants=()):
    slug = util.slugify(name)
    for base in (f"{SITE}/search/{slug}/", f"{SITE}/search/{slug}/thirty-all-min/"):
        items = kvs.crawl(base, SITE, max_pages=MAX_PAGES)
        if items:
            return _finish(items)
        items = _generic(base)
        if items:
            return _finish(items)
    return []


def _generic(base):
    """Fallback for a skin the KVS card split does not match: anchor windows + URL slugs."""
    try:
        rows = listing.crawl(base, VIDEO_RE, max_pages=MAX_PAGES)
    except Exception:  # noqa: BLE001 - a blocked search is this host's zero
        return []
    out = []
    for href, dur in rows:
        page = href if href.startswith("http") else SITE + href
        found = re.search(r"/video/(\d+)/", page)
        if not found:
            continue
        tail = page.rstrip("/").rsplit("/", 1)[-1].split("?")[0]
        out.append({"id": found.group(1), "title": tail.replace("-", " "), "dur": dur,
                    "page": page, "embed": f"{SITE}/embed/{found.group(1)}",
                    "thumb": "", "quality": ""})
    return out


def _finish(items):
    for item in items:
        item["host"] = HOST
        item["kind"] = "mp4"
        item["by_model"] = False
    return items
