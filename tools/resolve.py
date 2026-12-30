"""Python twin of server.js's player resolution.

verify.py probes the same URL the site will pipe: a KVS tube's flashvars MP4 or
eporner's contentUrl, read off the watch page with the host's referer. A tube
sometimes hands back a dead variant, so the resolver returns every candidate and
the probe walks them in the same order server.js does.
"""
import re

import net

HOSTS = {
    "ep": {"referer": "https://www.eporner.com/", "kind": "ep", "name": "Eporner"},
    "pt": {"referer": "https://www.porntrex.com/", "kind": "kvs", "name": "PornTrex"},
    "fpo": {"referer": "https://www.fpo.xxx/", "kind": "kvs", "name": "FPO.XXX"},
    "fp": {"referer": "https://faplane.com/", "kind": "kvs", "name": "FapLane"},
    "fl": {"referer": "https://fullporner.com/", "kind": "embed", "name": "FullPorner"},
}

KVS_KEYS = ("video_alt_url3", "video_alt_url2", "video_alt_url", "video_url")
EPORNER_RE = re.compile(r"(?:https?://(?:www\.)?eporner\.com)?(/dload/[A-Za-z0-9]+/\d+/\d+-\d+p)(-av1)?\.mp4")


def resolve(source):
    """Direct MP4 candidates for one stored source, best first — the choice server.js makes."""
    cfg = HOSTS.get((source or {}).get("host", ""))
    if not cfg or cfg["kind"] == "embed":
        return []
    page = source.get("page") or source.get("embed")
    if not page:
        return []
    try:
        html = net.fetch(page, referer=cfg["referer"])
    except Exception:  # noqa: BLE001 - a dead page is a miss, which verify counts
        return []
    if cfg["kind"] == "ep":
        return extract_eporner(html)
    found = extract_kvs(html)
    if found or not source.get("embed"):
        return found
    try:
        return extract_kvs(net.fetch(source["embed"], referer=cfg["referer"]))
    except Exception:  # noqa: BLE001
        return []


def extract_kvs(html):
    text = (html or "").replace("\\/", "/")
    out = []
    for key in KVS_KEYS:
        found = re.search(rf"{key}\s*:\s*'([^']+)'", text)
        if not found:
            continue
        url = found.group(1)
        if url.startswith("//"):
            url = "https:" + url
        if url.startswith("http") and url not in out:
            out.append(url)
    return out


def extract_eporner(html):
    """Eporner's player MP4 (JSON-LD contentUrl) first, its /dload/ links second."""
    text = html or ""
    out = []
    content = re.search(r'"contentUrl"\s*:\s*"([^"]+)"', text)
    if content and content.group(1).startswith("http"):
        out.append(content.group(1).replace("\\/", "/"))
    best = {}
    for found in EPORNER_RE.finditer(text):
        if found.group(2):
            continue  # skip the av1 variant
        quality = int(found.group(1).rsplit("-", 1)[-1][:-1])
        best.setdefault(quality, f"https://www.eporner.com{found.group(1)}.mp4")
    for quality in (1080, 720, 480, 360, 240):
        if quality in best and best[quality] not in out:
            out.append(best[quality])
    return out


def probe(source):
    """{ok,status,mime,bytes} for the first candidate that answers with video bytes."""
    urls = resolve(source)
    if not urls:
        return {"ok": False, "status": 0, "mime": "", "bytes": 0}
    referer = source.get("page") or HOSTS[source["host"]]["referer"]
    last = {"ok": False, "status": 0, "mime": "", "bytes": 0}
    for url in urls:
        result = net.probe(url, referer=referer)
        ok = result["status"] in (200, 206) and "video" in (result["mime"] or "")
        last = {"ok": ok, **result}
        if ok:
            break
    return last
