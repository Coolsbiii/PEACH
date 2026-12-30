"""porntrex.com — KVS tube: performer search with the 30+ min filter, plus the
model page (which attributes scenes whose titles never repeat her name)."""
import util
from hosts import kvs

SITE = "https://www.porntrex.com"
HOST = "pt"
MAX_PAGES = 2


def search(name, variants=()):
    slug = util.slugify(name)
    out = _listing(f"{SITE}/search/{slug}/thirty-all-min/", by_model=False)
    # The unfiltered model page carries older long scenes the 30+ listing never shows;
    # the runtime floor drops anything short at the boundary.
    out += _listing(f"{SITE}/models/{slug}/", by_model=True)
    out += _listing(f"{SITE}/models/{slug}/thirty-all-min/", by_model=True)
    return _dedupe(out)


def _listing(base, by_model):
    items = kvs.crawl(base, SITE, max_pages=MAX_PAGES)
    for item in items:
        item["host"] = HOST
        item["kind"] = "mp4"
        item["by_model"] = by_model
    return items


def _dedupe(items):
    kept, seen = [], set()
    for item in items:
        if item["id"] in seen:
            continue
        seen.add(item["id"])
        kept.append(item)
    return kept
