"""KVS tube listings (porntrex, fpo.xxx, faplane): one card parser, one pager.

The card is <div class="video-preview-screen video-item" data-item-id="..."> — a
bounded slice of that block carries the real title (img alt), the runtime
(class="durations") and the poster. Cards the parser cannot read are dropped:
a zero runtime is a refused order, never a scene.
"""
import re
import time

import net
import util

CARD_SPLIT = '<div class="video-preview-screen video-item'
MAX_PAGES = 3           # a roster sweep stays inside its budget at this depth
SLEEP_S = 0.15
BLOCK_CHARS = 8000
HREF_RE = re.compile(r'href="([^"]*?/video/[^"]+)"')
VID_RE = re.compile(r'data-item-id="(\d+)"')
ALT_RE = re.compile(r'alt="([^"]*)"')
DUR_RE = re.compile(r'class="durations"[^>]*>(?:<i[^>]*></i>)?\s*([^<]+)<')
THUMB_RE = re.compile(r'data-src="([^"]+)"')
QUAL_RE = re.compile(r'class="quality"[^>]*>([^<]+)<')


def crawl(base, site, page_url=None, max_pages=MAX_PAGES):
    """Every card on a listing and its first pages, bounded, newest ids kept once."""
    build = page_url or (lambda b, n: f"{b.rstrip('/')}/{n}/")
    out, seen = [], set()
    for n in range(1, max_pages + 1):
        url = base if n == 1 else build(base, n)
        try:
            body = net.fetch(url)
        except Exception:  # noqa: BLE001 - a 404 page just ends the walk
            break
        fresh = 0
        for item in parse(body, site):
            if item["id"] in seen:
                continue
            seen.add(item["id"])
            fresh += 1
            out.append(item)
        if not fresh:
            break
        time.sleep(SLEEP_S)
    return out


def parse(body, site):
    items = []
    for block in (body or "").split(CARD_SPLIT)[1:]:
        chunk = block[:BLOCK_CHARS]
        href = HREF_RE.search(chunk)
        vid = VID_RE.search(chunk) or re.search(r"/video/(\d+)/", chunk)
        if not href or not vid:
            continue
        page = href.group(1)
        if page.startswith("//"):
            page = f"https:{page}"
        elif page.startswith("/"):
            page = site + page
        title = ALT_RE.search(chunk)
        dur = DUR_RE.search(chunk)
        thumb = THUMB_RE.search(chunk)
        quality = QUAL_RE.search(chunk)
        items.append({
            "id": vid.group(1),
            "title": _text(title.group(1)) if title else "",
            "dur": util.parse_duration(dur.group(1) if dur else ""),
            "page": page,
            "embed": f"{site}/embed/{vid.group(1)}",
            "thumb": _abs(thumb.group(1)) if thumb else "",
            "quality": _text(quality.group(1)) if quality else "",
        })
    return items


def _text(raw):
    return re.sub(r"\s+", " ", raw.replace("&amp;", "&").replace("&#39;", "'").replace("&quot;", '"')).strip()


def _abs(url):
    return f"https:{url}" if url.startswith("//") else url
