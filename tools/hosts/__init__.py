"""Host registry: each module exposes search(name, variants) -> list of entries.

An entry is {host, id, title, dur, page, embed, thumb, quality, kind}:
  host — the server's short code (ep/pt/fpo/fp/fl)
  page — the host's own watch page (server.js resolves the MP4 from it)
  kind — 'mp4' when server.js can resolve a direct MP4, 'embed' otherwise

A module that raises for one performer yields an error note for that host and
lets the other hosts cover her — the room failing is not the bench failing.
"""
import importlib

import util

MODULES = ("eporner", "porntrex", "fpo", "faplane", "fullporner")
HOST_WORKERS = 4            # hosts are independent: ask them in parallel, bounded


def search_performer(performer):
    """Every host for one performer, pooled and bounded; returns (entries, notes)."""
    results = util.pool_map_safe(lambda name: (name, _search_one(name, performer)), MODULES, workers=HOST_WORKERS)
    entries, notes = [], {}
    for item in results:
        if isinstance(item, dict) and item.get("error"):
            notes[str(item.get("item", "host"))] = {"error": str(item["error"])[:160]}
            continue
        name, found = item
        notes[name] = {"items": len(found)}
        entries.extend(found)
    return entries, notes


def _search_one(module_name, performer):
    """One host, one performer. A dead host is a note for that host, never for the run."""
    module = importlib.import_module(f"hosts.{module_name}")
    return module.search(performer["name"], performer.get("aliases", ())) or []


def module_for(module_name):
    return importlib.import_module(f"hosts.{module_name}")
