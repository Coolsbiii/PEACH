"""HTTP fetch helper for the catalog scrapers.

One place for the user agent, the timeout and the response size gate: a tube
site that streams an endless body must fail the fetch, never hang the run.
No gzip is requested on purpose — a compressed body would slip past the gate.
"""
import time
import urllib.error
import urllib.request

USER_AGENT = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
MAX_BYTES = 6_000_000
TIMEOUT_S = 12
RETRY_SLEEP_S = 1.0


def fetch(url, referer=None, extra=None):
    """Return the page as text. Two attempts, then raise: a third retry is already an answer."""
    last = None
    for _ in range(2):
        req = urllib.request.Request(url, headers=_headers(referer, extra))
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as res:
                raw = res.read(MAX_BYTES + 1)
        except Exception as err:  # noqa: BLE001 - every fetch failure is the same to callers
            last = err
            time.sleep(RETRY_SLEEP_S)
            continue
        if len(raw) > MAX_BYTES:
            raise ValueError(f"response over {MAX_BYTES} bytes: {url}")
        return raw.decode("utf-8", "replace")
    raise RuntimeError(f"fetch failed: {url}: {last}")


def probe(url, referer=None, byte_range="bytes=0-1"):
    """One bounded range request: {status, mime, bytes} for verify.py. Never downloads the file."""
    req = urllib.request.Request(url, headers=_headers(referer, {"Range": byte_range, "Accept": "*/*"}))
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as res:
            return _probe_result(res.status, res.headers)
    except urllib.error.HTTPError as err:
        return _probe_result(err.code, err.headers or {})
    except Exception as err:  # noqa: BLE001 - a dead upstream is a miss, not a crash
        return {"status": 0, "mime": "", "bytes": 0, "error": str(err)}


def _probe_result(status, headers):
    mime = (headers.get("Content-Type") or "").split(",")[0].strip()
    try:
        length = int(headers.get("Content-Length") or 0)
    except (TypeError, ValueError):
        length = 0
    return {"status": int(status or 0), "mime": mime, "bytes": length}


def _headers(referer, extra):
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
    }
    if referer:
        headers["Referer"] = referer
    if extra:
        headers.update(extra)
    return headers
