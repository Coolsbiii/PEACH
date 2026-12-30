"""Probe the catalogue's streams and keep the index honest.

Each run rotates over scenes the site has not proved yet (never-verified first,
then the oldest verified) and asks the host for the same MP4 the site would
pipe. A scene that misses twice in a row is dropped from the live index.
"""
import datetime
import time

import resolve
import util

MAX_PROBES_PER_RUN = 600
BATCH = 24              # probes per pooled round — bounded concurrency, bounded memory
MISS_LIMIT = 2          # consecutive misses before the scene leaves the live index


def run(scenes, deadline, max_probes=MAX_PROBES_PER_RUN):
    stats = {"probed": 0, "ok": 0, "miss": 0, "dropped": 0, "by_host": {}}
    dropped = []
    ordered = sorted(scenes, key=_verify_key)
    for start in range(0, min(len(ordered), max_probes), BATCH):
        if time.monotonic() > deadline:
            break
        batch = ordered[start:start + BATCH]
        for scene, result in zip(batch, util.pool_map_safe(_probe_scene, batch, workers=6)):
            if not isinstance(result, dict) or "ok" not in result:
                result = {"ok": False, "status": 0, "mime": "", "bytes": 0}
            _record(scene, result, stats)
            if _is_dead(scene):
                dropped.append(scene)
    for scene in dropped:
        scenes.remove(scene)
    stats["dropped"] = len(dropped)
    return stats


def _probe_scene(scene):
    source = next((s for s in scene.get("sources", []) if s.get("kind") == "mp4"), None)
    if not source:
        return {"ok": False, "status": 0, "mime": "", "bytes": 0}
    return resolve.probe(source)


def _record(scene, result, stats):
    stats["probed"] += 1
    host = next((s.get("host", "") for s in scene.get("sources", []) if s.get("kind") == "mp4"), "")
    by_host = stats["by_host"].setdefault(host, {"ok": 0, "miss": 0})
    previous = scene.get("verified") or {}
    misses = 0 if result["ok"] else int(previous.get("misses") or 0) + 1
    scene["verified"] = {
        "at": _now(), "status": bool(result["ok"]), "mime": result.get("mime", ""),
        "bytes": int(result.get("bytes") or 0), "misses": misses,
    }
    if result["ok"]:
        stats["ok"] += 1
        by_host["ok"] += 1
    else:
        stats["miss"] += 1
        by_host["miss"] += 1


def _is_dead(scene):
    return int((scene.get("verified") or {}).get("misses") or 0) >= MISS_LIMIT


def _verify_key(scene):
    """Never-verified first, then anything that already missed once, then the oldest proof.

    A scene that missed last run is re-probed straight away, so a dead source costs
    a day of the rotation rather than hoarding a second chance at the back of the queue.
    """
    verified = scene.get("verified") or {}
    if not verified.get("at"):
        return (0, "")
    if int(verified.get("misses") or 0) > 0:
        return (1, verified.get("at", ""))
    return (2, verified.get("at", ""))


def _now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
