"""fpo.xxx — KVS sister tube of porntrex: performer search, /video/<id>/ pages."""
import re
import urllib.parse

import util
from hosts import listing

SITE = "https://www.fpo.xxx"
HOST = "fpo"
VIDEO_RE = re.compile(r'href="(?:https?://(?:www\.)?fpo\.xxx)?(/video/(\d+)/[^"]+)"')
MAX_PAGES = 2


def search(name, variants=()):
    slug = util.slugify(name)
    out = []
    bases = (f"{SITE}/search/{slug}/", f"{SITE}/search/{urllib.parse.quote_plus(name)}/")
    for base in bases:
        try:
            rows = listing.crawl(base, VIDEO_RE, max_pages=MAX_PAGES)
        except Exception:  # noqa: BLE001 - a blocked search is this host's zero, not the run's
            continue
        for href, dur in rows:
            page = href if href.startswith("http") else SITE + href
            found = re.search(r"/video/(\d+)/", page)
            if not found:
                continue
            vid = found.group(1)
            out.append({
                "host": HOST, "id": vid, "title": _title_from_url(page), "dur": dur,
                "page": page, "embed": f"{SITE}/embed/{vid}",
                "thumb": "", "quality": "", "kind": "mp4",
            })
        if out:
            break
    return _dedupe(out)


def _title_from_url(page):
    tail = page.rstrip("/").rsplit("/", 1)[-1].split("?")[0]
    return tail.replace("-", " ").strip() or "scene"


def _dedupe(items):
    kept, seen = [], set()
    for item in items:
        if item["id"] in seen:
            continue
        seen.add(item["id"])
        kept.append(item)
    return kept
