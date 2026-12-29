"""fullporner.com — discovery host: its cards carry full-length scenes and a
runtime, but playback is a third-party player iframe, so it finds scenes and
the MP4 hosts carry them. A fullporner-only find is dropped by the stream gate.
"""
import re
import urllib.parse

import net
import util

SITE = "https://fullporner.com"
HOST = "fl"
MAX_PAGES = 2
CARD_SPLIT = '<div class="video-card">'
LINK_RE = re.compile(r'href="/watch/([0-9a-f]+)"')
TITLE_RE = re.compile(r'class="video-title">\s*<a[^>]*>([^<]+)</a>')
ALT_RE = re.compile(r'<img[^>]*alt="([^"]*)"')
DUR_RE = re.compile(r'<div class="time">([^<]+)</div>')


def search(name, variants=()):
    out, seen = [], set()
    query = urllib.parse.quote_plus(name)
    for page in range(1, MAX_PAGES + 1):
        url = f"{SITE}/search?q={query}" + (f"&p={page}" if page > 1 else "")
        try:
            body = net.fetch(url)
        except Exception:  # noqa: BLE001 - a blocked search is this host's zero
            break
        fresh = 0
        for item in parse_listing(body):
            if item["id"] in seen:
                continue
            seen.add(item["id"])
            fresh += 1
            out.append(item)
        if not fresh:
            break
    return out


def parse_listing(body):
    items = []
    for block in body.split(CARD_SPLIT)[1:]:
        chunk = block[:4000]
        link = LINK_RE.search(chunk)
        if not link:
            continue
        title = TITLE_RE.search(chunk) or ALT_RE.search(chunk)
        dur = DUR_RE.search(chunk)
        items.append({
            "host": HOST, "id": link.group(1),
            "title": _clean(title.group(1)) if title else "",
            "dur": util.parse_duration(dur.group(1) if dur else ""),
            "page": f"{SITE}/watch/{link.group(1)}",
            "embed": f"{SITE}/watch/{link.group(1)}",
            "thumb": "", "quality": "", "kind": "embed",
        })
    return items


def _clean(text):
    return re.sub(r"\s+", " ", text.replace("&#39;", "'").replace("&amp;", "&")).strip()
