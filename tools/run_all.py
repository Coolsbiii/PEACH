"""PEACH catalog run: roster -> free hosts -> data/scenes.json.

One run walks the roster from its cursor, searching every host for each
performer, merging what it finds into the catalogue already on disk (never
rewriting from one sweep), then spends the tail of its budget probing streams.

Env:
  PEACH_BUDGET_S  wall-clock seconds this run may use (default 1020, CI caps 25 min)
"""
import datetime
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import match          # noqa: E402
import util           # noqa: E402
import verify         # noqa: E402
from hosts import search_performer  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
TOOLS_DIR = os.path.join(ROOT, "tools")
SCENES_FILE = os.path.join(DATA_DIR, "scenes.json")
MODELS_FILE = os.path.join(DATA_DIR, "models.json")
STATUS_FILE = os.path.join(DATA_DIR, "status.json")
STATE_FILE = os.path.join(DATA_DIR, "crawl-state.json")
ROSTER_FILE = os.path.join(TOOLS_DIR, "roster.txt")

BUDGET_S = float(os.environ.get("PEACH_BUDGET_S", "780"))
VERIFY_SHARE = 0.45          # the tail of the run belongs to stream probes
SAVE_EVERY = 5               # performers between checkpoints; a killed run keeps its finds
MAX_SCENES = 8000            # catalogue ceiling, keeps scenes.json and boot RAM bounded
FLOOR_SECONDS = match.RUNTIME_FLOOR_S
# Hosts whose MP4 actually streams from the server's egress. Eporner's CDN answers
# 403 to datacenter IPs and fullporner only ever gave a player iframe, so a scene
# without one of these has nothing to pipe and is not published.
STREAM_HOSTS = {"pt", "fpo", "fp"}


def main():
    started = time.monotonic()
    crawl_deadline = started + BUDGET_S * (1 - VERIFY_SHARE)
    verify_deadline = started + BUDGET_S
    roster = load_roster()
    stored = load_json(SCENES_FILE, {"scenes": []})
    deduper = match.Deduper(stored.get("scenes") or [])
    state = load_json(STATE_FILE, {})
    cursor = int(state.get("cursor") or 0) % max(1, len(roster))
    passes = int(state.get("passes") or 0)
    generated = now()
    run_log, host_notes, added_this_run = [], {}, 0
    processed = 0

    while time.monotonic() < crawl_deadline and len(deduper.by_id) < MAX_SCENES and roster:
        performer = roster[cursor]
        entries, notes = search_performer(performer)
        _merge_notes(host_notes, notes)
        found = _ingest(entries, performer, roster, deduper, generated)
        added_this_run += found
        processed += 1
        run_log.append({"performer": performer["name"], "entries": len(entries), "new": found})
        cursor = (cursor + 1) % len(roster)
        if cursor == 0:
            passes += 1
        if processed % SAVE_EVERY == 0:
            _write_catalogue(deduper, generated)

    _write_catalogue(deduper, generated)
    scenes = _publishable(deduper.scenes())
    verify_stats = verify.run(scenes, verify_deadline)
    _write_catalogue(deduper, generated, scenes=scenes)
    models = build_models(scenes)
    _write(MODELS_FILE, {"generated": generated, "models": models})
    status = {
        "generated": generated,
        "scenes": len(scenes),
        "models": len(models),
        "floorSeconds": FLOOR_SECONDS,
        "run": {"seconds": round(time.monotonic() - started, 1), "performers": processed,
                "cursor": cursor, "passes": passes, "added": added_this_run},
        "hosts": host_notes,
        "verify": verify_stats,
        "notes": run_log[:80],
        "coverage": coverage(models),
    }
    _write(STATUS_FILE, status)
    _write(STATE_FILE, {"cursor": cursor, "passes": passes, "updated": generated, "scenes": len(scenes)})
    print(json.dumps({k: status[k] for k in ("generated", "scenes", "models", "run", "hosts", "verify")}, indent=2))


def _ingest(entries, performer, roster, deduper, generated):
    added = 0
    for entry in entries:
        if len(deduper.by_id) >= MAX_SCENES:
            break
        scene = match.build_scene(entry, performer, roster)
        if not scene:
            continue
        if scene["id"] not in deduper.by_id:
            scene["addedAt"] = generated
        if deduper.add(scene):
            added += 1
    return added


def _publishable(scenes):
    """Only scenes with an MP4-capable source are published: a scene has to stream.

    Slugs are (re)assigned here, deterministically, from the performer, the title
    and the canonical id — two scenes that share a 60-char title prefix cannot
    collide, and a slug never depends on the order a run happened to find things.
    """
    out = []
    used = set()
    for scene in scenes:
        sources = sorted(scene.get("sources", []), key=match.source_rank)[:match.MAX_SOURCES]
        if not any(s.get("kind") == "mp4" and s.get("host") in STREAM_HOSTS for s in sources):
            continue
        scene["sources"] = sources
        scene["tags"] = scene.get("tags", [])[:12]
        lead = (scene.get("performers") or [{}])[0].get("name", "")
        base = util.slugify(f"{lead} {scene.get('title', '')}")[:60].strip("-") or "scene"
        slug = f"{base}-{scene['id'][:6]}"
        if slug in used:
            slug = f"{base}-{scene['id']}"
        used.add(slug)
        scene["slug"] = slug
        out.append(scene)
    out.sort(key=lambda s: (s.get("addedAt") or "", s.get("runtime") or 0), reverse=True)
    return out


def build_models(scenes):
    counts = {}
    for scene in scenes:
        for performer in scene.get("performers", []):
            entry = counts.get(performer["slug"]) or {
                "slug": performer["slug"], "name": performer["name"], "count": 0, "minutes": 0, "thumb": ""}
            entry["count"] += 1
            entry["minutes"] += round(scene["runtime"] / 60)
            entry["thumb"] = entry["thumb"] or (f"/api/thumb/{scene['id']}" if scene.get("thumb") else "")
            counts[performer["slug"]] = entry
    return sorted(counts.values(), key=lambda m: (-m["count"], m["name"]))


def coverage(models):
    return {"stars_with_scenes": len(models), "top": [m["name"] for m in models[:25]]}


def load_roster():
    rows, seen = [], set()
    try:
        raw = open(ROSTER_FILE, encoding="utf-8").read().splitlines()
    except OSError as err:
        print(f"[roster] unreadable: {err}", file=sys.stderr)
        return rows
    for line in raw[:400]:
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        parts = [p.strip() for p in line.split("|")]
        name = parts[0]
        slug = util.slugify(name)
        if not name or not slug or slug in seen:
            continue
        seen.add(slug)
        aliases = [a.strip() for a in (parts[1].split(",") if len(parts) > 1 else []) if a.strip()]
        rows.append({"name": name, "slug": slug, "aliases": aliases})
    return rows


def _merge_notes(into, notes):
    for name, note in (notes or {}).items():
        slot = into.setdefault(name, {"items": 0, "errors": 0})
        slot["items"] = slot.get("items", 0) + int(note.get("items") or 0)
        if note.get("error"):
            slot["errors"] = slot.get("errors", 0) + 1
            slot["last_error"] = note["error"]


def _write_catalogue(deduper, generated, scenes=None):
    payload = {
        "generatedAt": generated, "floorSeconds": FLOOR_SECONDS,
        "scenes": scenes if scenes is not None else _publishable(deduper.scenes()),
    }
    _write(SCENES_FILE, payload)


def load_json(path, fallback):
    try:
        with open(path, encoding="utf-8") as handle:
            parsed = json.load(handle)
        return parsed if isinstance(parsed, dict) else fallback
    except Exception as err:  # noqa: BLE001 - a corrupt file is an empty start, never garbage
        print(f"[load] {os.path.basename(path)}: {err}", file=sys.stderr)
        return fallback


def _write(name, payload):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = f"{name}.tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, name)


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


if __name__ == "__main__":
    main()
