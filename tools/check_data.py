"""Schema gate over data/scenes.json — every rule the site promises, checked.

Fails red on a scene under the floor, a duplicate slug or id, a compilation
title, a scene with no MP4-capable source, or a catalogue below MIN_SCENES.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCENES_FILE = os.path.join(ROOT, "data", "scenes.json")
FLOOR_SECONDS = 1200
MIN_SCENES = int(os.environ.get("PEACH_MIN_SCENES", "100"))
ID_RE = re.compile(r"^[0-9a-f]{12}$")
SLUG_RE = re.compile(r"^[a-z0-9-]{1,90}$")
COMPILATION_RE = re.compile(
    r"compilation|best[ -]?of|\bvol\.?\s*\d|\bvolume\b|collection|episode\s*\d|"
    r"\bpart\s*\d|#\s*\d+|anthology|mashup|full[ -]?movie|\bmix\b", re.I)


def main():
    scenes = load()
    errors = []
    seen_ids, seen_slugs = set(), set()
    for scene in scenes:
        sid = scene.get("id", "")
        where = f"scene {sid or '?'} ({scene.get('slug', '?')})"
        if not ID_RE.match(sid):
            errors.append(f"{where}: id is not 12 hex chars")
        if sid in seen_ids:
            errors.append(f"{where}: duplicate id")
        seen_ids.add(sid)
        slug = scene.get("slug", "")
        if not SLUG_RE.match(slug or ""):
            errors.append(f"{where}: bad slug")
        if slug in seen_slugs:
            errors.append(f"{where}: duplicate slug")
        seen_slugs.add(slug)
        if int(scene.get("runtime") or 0) < FLOOR_SECONDS:
            errors.append(f"{where}: runtime {scene.get('runtime')} under floor {FLOOR_SECONDS}")
        if not scene.get("title"):
            errors.append(f"{where}: no title")
        if COMPILATION_RE.search(scene.get("title", "")):
            errors.append(f"{where}: compilation title '{scene.get('title')}'")
        sources = scene.get("sources") or []
        if not sources:
            errors.append(f"{where}: no sources")
        if not any(s.get("kind") == "mp4" and s.get("page") for s in sources):
            errors.append(f"{where}: no MP4-capable source")
        if not scene.get("performers"):
            errors.append(f"{where}: no performer credited")
    if len(scenes) < MIN_SCENES:
        errors.append(f"catalogue has {len(scenes)} scenes, smoke needs at least {MIN_SCENES}")
    report(scenes, errors)
    return 1 if errors else 0


def load():
    try:
        with open(SCENES_FILE, encoding="utf-8") as handle:
            payload = json.load(handle)
    except Exception as err:  # noqa: BLE001 - an unreadable catalogue is a red gate
        print(f"FAIL: data/scenes.json unreadable: {err}")
        return []
    scenes = payload.get("scenes")
    if not isinstance(scenes, list):
        print("FAIL: data/scenes.json has no scenes list")
        return []
    return scenes


def report(scenes, errors):
    stars = {p["slug"] for s in scenes for p in (s.get("performers") or []) if p.get("slug")}
    print(f"scenes={len(scenes)} stars={len(stars)} errors={len(errors)}")
    for line in errors[:20]:
        print(f"  ! {line}")
    if errors:
        print("FAIL: catalogue check failed")
    else:
        print("OK: catalogue check passed")


if __name__ == "__main__":
    sys.exit(main())
