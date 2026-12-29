"""eporner.com — the public video API, one query per roster performer.

order=longest puts the full-length uploads first, which is the whole game: the
catalogue only keeps scenes at or above the runtime floor, so the first page
carries nearly every long scene a performer has on the host.
"""
import json
import urllib.parse

import net

SITE = "https://www.eporner.com"
API = SITE + "/api/v2/video/search/"
PER_PAGE = 100
MAX_PAGES = 2
HOST = "ep"


def search(name, variants=()):
    out, seen = [], set()
    query = urllib.parse.quote_plus(name)
    for page in range(1, MAX_PAGES + 1):
        url = f"{API}?query={query}&per_page={PER_PAGE}&page={page}&order=longest&format=json"
        try:
            payload = json.loads(net.fetch(url))
        except Exception:  # noqa: BLE001 - a dead API leaves the other hosts to cover the performer
            break
        fresh = 0
        for video in payload.get("videos") or []:
            vid = str(video.get("id") or "")
            if not vid or vid in seen:
                continue
            seen.add(vid)
            fresh += 1
            thumb = (video.get("default_thumb") or {}).get("src") or ""
            out.append({
                "host": HOST, "id": vid, "title": video.get("title") or vid,
                "dur": int(video.get("length_sec") or 0),
                "page": video.get("url") or f"{SITE}/video-{vid}/",
                "embed": video.get("embed") or f"{SITE}/embed/{vid}/",
                "thumb": thumb, "quality": "", "kind": "mp4",
            })
        if not fresh or page >= int(payload.get("total_pages") or 1):
            break
    return out
