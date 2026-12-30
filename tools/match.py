"""The lane gate: turn a host entry into a PEACH scene, or refuse it.

Refused (returns None): under the runtime floor, a compilation title, no roster
performer credited, no MP4-capable source. Kept: one scene dict in the
catalogue schema, with the lane tags the title earns and the sources so far.
"""
import re

import util

RUNTIME_FLOOR_S = 1200
HOST_PRIORITY = {"ep": 0, "pt": 1, "fpo": 2, "fp": 3, "fl": 4}
MAX_SOURCES = 6
MAX_SOURCES_PER_HOST = 2
DUR_TOLERANCE_S = 5     # same file re-encoded: the runtime does not move more than this
JACCARD_MERGE = 0.82    # token overlap that says "same scene, different retitle"

COMPILATION_RE = re.compile(
    r"compilation|best[ -]?of|\bvol\.?\s*\d|\bvolume\b|collection|episode\s*\d|"
    r"\bpart\s*\d|#\s*\d+|anthology|mashup|full[ -]?movie|\bmix\b|all scenes", re.I)

LANE_RE = re.compile(
    r"pawg|big[ -]?ass|big[ -]?butt|bubble[ -]?butt|phat|thick|thicc|booty|curvy|"
    r"\bbbl\b|fat[ -]?ass|round[ -]?ass|juicy[ -]?ass|huge[ -]?ass|nice[ -]?ass", re.I)

# Title words that earn a tag chip. The tag pages are built from these.
TAG_RULES = (
    ("pawg", re.compile(r"pawg", re.I)),
    ("big-ass", re.compile(r"big[ -]?ass|big[ -]?butt|huge[ -]?ass|round[ -]?ass", re.I)),
    ("bubble-butt", re.compile(r"bubble[ -]?butt|bubble[ -]?ass", re.I)),
    ("thick", re.compile(r"\bthick\b|\bthicc\b|\bcurvy\b|\bphat\b|\bbbl\b", re.I)),
    ("ebony", re.compile(r"\bebony\b|\bblack\b|\bbbc\b|\bafrican\b", re.I)),
    ("latina", re.compile(r"\blatina\b|\blatino\b|\bmexican\b|\bcolombian\b|\bdominican\b|\bvenezuelan\b|\bbrazilian\b", re.I)),
    ("asian", re.compile(r"\basian\b|\bjapanese\b|\bthai\b|\bkorean\b|\bchinese\b", re.I)),
    ("milf", re.compile(r"\bmilf\b|\bmature\b|\bstepmom\b|\bstep-?mom\b|\bmom\b", re.I)),
    ("anal", re.compile(r"\banal\b|\bgape\b|\bass ?fuck\b|\bassfuck\b", re.I)),
    ("threesome", re.compile(r"\bthreesome\b|\b3some\b|\bthreeway\b|\bdp\b|\bdouble penetration\b", re.I)),
    ("creampie", re.compile(r"creampie|cream pie|cum inside", re.I)),
    ("interracial", re.compile(r"interracial|\bibc\b|\bblacks?\b|\bmandingo\b", re.I)),
    ("lesbian", re.compile(r"\blesbian\b|\bgirl[ -]on[ -]girl\b|\btits? and ass\b", re.I)),
    ("pov", re.compile(r"\bpov\b", re.I)),
    ("squirt", re.compile(r"squirt", re.I)),
    ("4k", re.compile(r"\b4k\b|\buhd\b", re.I)),
)

STUDIO_RULES = (
    ("Brazzers", re.compile(r"brazzers", re.I)),
    ("Bang Bros", re.compile(r"bang ?bros|bangbus|bang my", re.I)),
    ("Naughty America", re.compile(r"naughty ?america", re.I)),
    ("Reality Kings", re.compile(r"reality ?kings|\brk\b", re.I)),
    ("Evil Angel", re.compile(r"evil ?angel", re.I)),
    ("Jules Jordan", re.compile(r"jules ?jordan", re.I)),
    ("Blacked", re.compile(r"\bblacked\b", re.I)),
    ("Tushy", re.compile(r"\btushy\b", re.I)),
    ("Vixen", re.compile(r"\bvixen\b", re.I)),
    ("Mofos", re.compile(r"\bmofos\b", re.I)),
    ("Team Skeet", re.compile(r"team ?skeet", re.I)),
    ("Digital Playground", re.compile(r"digital ?playground", re.I)),
)


ACRONYMS = {"bbc": "BBC", "bwc": "BWC", "pawg": "PAWG", "pov": "POV", "dp": "DP", "milf": "MILF",
            "xxx": "XXX", "hd": "HD", "4k": "4K", "uhd": "UHD", "bdsm": "BDSM", "bbw": "BBW",
            "latina": "Latina", "ebony": "Ebony", "ir": "IR", "pov": "POV", "pse": "PSE"}


def clean_title(raw):
    """Host titles arrive with their own sites' shouting; keep the words, drop the noise."""
    text = re.sub(r"\s+", " ", str(raw or "")).strip()
    text = re.sub(r"\.(mp4|wmv|avi)$", "", text, flags=re.I)
    text = re.sub(r"^(?:www\.)?(?:eporner|porntrex|fpo|faplane|fullporner)\.\w+\s*[-–]\s*", "", text, flags=re.I)
    text = re.sub(r"^\s*[\[\(](?:hd|hq|4k|uhd|1080p|720p)[\]\)]\s*", "", text, flags=re.I)
    text = re.sub(r"[_+]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip(" -–|")
    text = _fix_case(text)
    text = _drop_stutter(text)
    if not text:
        text = "Scene"
    return text[:200]


def _fix_case(text):
    """URL slugs come in all lowercase or all caps; make them read like titles."""
    if not text or (not text.isupper() and not text.islower()):
        return text
    words = [ACRONYMS.get(w.lower(), w[:1].upper() + w[1:].lower()) for w in text.split(" ")]
    return " ".join(words)


def _drop_stutter(text):
    """'Nicole Aniston Nicole Aniston Becomes...' — a name the slug repeats twice."""
    words = text.split(" ")
    half = len(words) // 2
    for n in range(min(half, 5), 0, -1):
        if [w.lower() for w in words[:n]] == [w.lower() for w in words[n:2 * n]]:
            return " ".join(words[n:]).strip() or text
    return text


def is_compilation(title):
    return bool(COMPILATION_RE.search(title or ""))


def tags_for(title):
    tags = []
    for name, pattern in TAG_RULES:
        if pattern.search(title or "") and name not in tags:
            tags.append(name)
    if LANE_RE.search(title or "") and not any(t in tags for t in ("pawg", "big-ass", "bubble-butt", "thick")):
        tags.append("big-ass")
    return tags[:12]


def studio_for(title):
    for name, pattern in STUDIO_RULES:
        if pattern.search(title or ""):
            return name
    return ""


def credited_performers(title, roster):
    """Every roster performer whose name or alias is printed in the title."""
    out = []
    for performer in roster:
        if util.title_has_name(title, util.name_variants(performer["name"], performer.get("aliases", ()))):
            out.append({"slug": performer["slug"], "name": performer["name"]})
    return out


def build_scene(entry, performer, roster):
    """One host entry -> a scene dict, or None when the lane gate refuses it."""
    if not isinstance(entry, dict) or not entry.get("host") or not entry.get("id"):
        return None
    dur = int(entry.get("dur") or 0)
    if dur < RUNTIME_FLOOR_S:
        return None  # full length only: the floor is the rule, not a preference
    title = clean_title(entry.get("title"))
    if len(title) < 4 or is_compilation(title):
        return None
    performers = credited_performers(title, roster)
    if entry.get("by_model") and not any(p["slug"] == performer["slug"] for p in performers):
        # The host's own model page credited her, so the title need not repeat the name.
        performers.insert(0, {"slug": performer["slug"], "name": performer["name"]})
    if not performers:
        return None
    return scene_from(entry, title, dur, performers)


def scene_from(entry, title, dur, performers):
    tags = tags_for(title)
    return {
        "id": util.scene_id(f"{performers[0]['slug']}|{' '.join(sorted(util.title_tokens(title)))}"),
        "slug": util.slugify(f"{performers[0]['name']} {title}")[:72].strip("-") or "scene",
        "title": title,
        "performers": performers[:4],
        "runtime": dur,
        "date": entry.get("date") or "",
        "studio": studio_for(title),
        "tags": tags,
        "sources": [source_from(entry)],
        "thumb": entry.get("thumb") or "",
        "addedAt": "",
        "verified": None,
    }


def source_from(entry):
    return {
        "host": entry["host"], "page": entry.get("page") or "", "embed": entry.get("embed") or "",
        "quality": entry.get("quality") or "", "mime": "", "kind": entry.get("kind") or "mp4",
    }


class Deduper:
    """The catalogue's duplicate gate: one canonical scene, every host copy as a source."""

    def __init__(self, scenes=None):
        self.by_id = {}
        self.by_performer = {}
        for scene in scenes or []:
            self.by_id[scene["id"]] = scene
            for p in scene.get("performers", []):
                self.by_performer.setdefault(p["slug"], []).append(scene)

    def add(self, candidate):
        """Merge into the catalogue if it is a copy; returns True when something was added."""
        existing = self.by_id.get(candidate["id"]) or self._near_duplicate(candidate)
        if existing:
            return self._merge(existing, candidate)
        self.by_id[candidate["id"]] = candidate
        for p in candidate.get("performers", []):
            self.by_performer.setdefault(p["slug"], []).append(candidate)
        return True

    def _near_duplicate(self, candidate):
        tokens = set(util.title_tokens(candidate["title"]))
        for p in candidate.get("performers", []):
            for other in self.by_performer.get(p["slug"], []):
                if abs(int(other["runtime"]) - int(candidate["runtime"])) > DUR_TOLERANCE_S:
                    continue
                if util.similarity(tokens, util.title_tokens(other["title"])) >= JACCARD_MERGE:
                    return other
        return None

    def _merge(self, existing, candidate):
        merged = False
        for source in candidate["sources"]:
            if any(s["page"] == source["page"] or (s["host"] == source["host"] and s["page"] == source["page"])
                   for s in existing["sources"]):
                continue
            existing["sources"].append(source)
            merged = True
        for name in candidate.get("tags", []):
            if name not in existing["tags"]:
                existing["tags"].append(name)
        for p in candidate.get("performers", []):
            if not any(x["slug"] == p["slug"] for x in existing["performers"]):
                existing["performers"].append(p)
        if not existing.get("thumb") and candidate.get("thumb"):
            existing["thumb"] = candidate["thumb"]
        existing["sources"] = sorted(existing["sources"], key=source_rank)[:MAX_SOURCES]
        existing["runtime"] = max(int(existing["runtime"]), int(candidate["runtime"]))
        return merged

    def scenes(self):
        return list(self.by_id.values())


def source_rank(source):
    return HOST_PRIORITY.get(source.get("host", ""), 9)
