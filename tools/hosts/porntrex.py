"""porntrex.com — KVS tube: performer search with the 30+ min filter, plus the
model page (which attributes scenes whose titles never repeat her name)."""
import re
import urllib.parse

import util
from hosts import listing

SITE = "https://www.porntrex.com"
HOST = "pt"
VIDEO_RE = re.compile(r'href="(?:https?://(?:www\.)?porntrex\.com)?(/video/(\d+)/[^"]+)"')
QUALITY_RE = re.compile(r'class="quality"[^>]*>([^<]+)<')
MAX_PAGES = 2


def search(name, variants=()):
    slug = util.slugify(name)
    out = _listing(f"{SITE}/search/{slug}/thirty-all-min/", by_model=False)
    if not out:
        out = _listing(f"{SITE}/search/{urllib.parse.quote_plus(name)}/thirty-all-min/", by_model=False)
    out += _listing(f"{SITE}/models/{slug}/", by_model=True)
    return _dedupe(out)


def _listing(base, by_model):
    try:
        rows = listing.crawl(base, VIDEO_RE, max_pages=MAX_PAGES)
    except Exception:  # noqa: BLE001 - a missing model page or a blocked search is one host's zero
        return []
    out = []
    for href, dur in rows:
        page = href if href.startswith("http") else SITE + href
        found = re.search(r"/video/(\d+)/", page)
        if not found:
            continue
        vid = found.group(1)
        out.append({
            "host": HOST, "id": vid, "title": _title_from_url(page),
            "dur": dur, "page": page, "embed": f"{SITE}/embed/{vid}",
            "thumb": "", "quality": "", "kind": "mp4", "by_model": by_model,
        })
    return out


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
