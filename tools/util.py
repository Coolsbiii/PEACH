"""Small shared helpers: durations, slugs, title normalisation, bounded thread pool."""
import hashlib
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor

DURATION_RE = re.compile(r"(?<!\d)(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)")
# '1h 2m', '42m 59s', '42m' — the Xm Ys form some tubes print.
MS_RE = re.compile(r"(?:(\d{1,2})\s*h\s*)?(\d{1,3})\s*m(?:\s*(\d{1,2})\s*s)?", re.I)
# Words that carry no identity between two uploads of the same scene.
STOPWORDS = {
    "the", "a", "an", "and", "with", "of", "to", "in", "on", "for", "her", "his",
    "my", "me", "i", "is", "it", "that", "this", "gets", "get", "got", "by",
    "vs", "new", "really", "free", "hd", "video", "mp4", "xxx", "1080p", "720p",
    "4k", "uhd", "full", "scene", "porn", "sex", "pussy", "big", "ass", "butt",
    "booty", "hot", "pawg", "xxx", "tube", "com", "official", "exclusive",
}
POOL_WORKERS = 6


def parse_duration(text):
    """'33:58' or '1:05:21' or '42m 59s' -> seconds. 0 means couldn't read, never a real runtime."""
    found = DURATION_RE.search(text or "")
    if found:
        a, b, c = found.groups()
        if c is not None:
            return int(a) * 3600 + int(b) * 60 + int(c)
        return int(a) * 60 + int(b)
    ms = MS_RE.search(text or "")
    if ms and (ms.group(1) or ms.group(3)):
        return int(ms.group(1) or 0) * 3600 + int(ms.group(2) or 0) * 60 + int(ms.group(3) or 0)
    return 0


def duration_text(seconds):
    seconds = int(seconds or 0)
    h, rest = divmod(seconds, 3600)
    m, s = divmod(rest, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def norm(text):
    """Diacritic-free lowercase text, for matching names and titles."""
    return unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().lower()


def slugify(text):
    text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def title_tokens(text):
    """Lowercase words with brand noise removed, for duplicate detection only."""
    words = re.findall(r"[a-z0-9']+", norm(text).replace("\u2019", "'"))
    return [w for w in words if w not in STOPWORDS and len(w) > 2]


def name_tokens(name):
    """Tokens of one performer name, no stopword stripping."""
    return re.findall(r"[a-z0-9']+", norm(name))


def name_variants(name, aliases=()):
    """Every spelling a host might print for one performer: full name + aliases."""
    out = [name] + list(aliases or [])
    return [v.strip() for v in out if v and v.strip()]


def title_has_name(title, variants):
    """True when any spelling of the performer is printed in the title (word-bounded)."""
    hay = " " + " ".join(re.findall(r"[a-z0-9']+", norm(title))) + " "
    for variant in variants:
        toks = name_tokens(variant)
        if not toks:
            continue
        needle = " " + " ".join(toks) + " "
        if needle in hay:
            return True
    return False


def similarity(a_tokens, b_tokens):
    """Jaccard over token sets; 0 for anything empty."""
    a, b = set(a_tokens), set(b_tokens)
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def scene_id(key):
    """12 hex chars of sha1 over the canonical key — the catalogue's scene id."""
    return hashlib.sha1(key.encode("utf-8", "replace")).hexdigest()[:12]


def pool_map(func, items, workers=POOL_WORKERS):
    """Ordered map over outside data with a fixed ceiling — results keep input order."""
    items = list(items)
    if not items:
        return []
    with ThreadPoolExecutor(max_workers=min(workers, len(items))) as pool:
        return list(pool.map(func, items))


def pool_map_safe(func, items, workers=POOL_WORKERS):
    """pool_map that turns one item's failure into {'error': ...} instead of killing the batch."""
    def call(item):
        try:
            return func(item)
        except Exception as err:  # noqa: BLE001 - one dead page is not a dead run
            return {"error": str(err), "item": item}

    return pool_map(call, items, workers)
