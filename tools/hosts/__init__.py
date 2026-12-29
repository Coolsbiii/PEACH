"""Host registry: each module exposes search(name, variants) -> list of entries.

An entry is {host, id, title, dur, page, embed, thumb, quality, kind}:
  host — the server's short code (ep/pt/fpo/fp/fl)
  page — the host's own watch page (server.js resolves the MP4 from it)
  kind — 'mp4' when server.js can resolve a direct MP4, 'embed' otherwise

A module that raises for one performer yields an error note for that host and
lets the other hosts cover her — the room failing is not the bench failing.
"""
import importlib

MODULES = ("eporner", "porntrex", "fpo", "faplane", "fullporner")


def search_performer(performer):
    """Every host for one performer, pooled and bounded; returns (entries, notes)."""
    entries, notes = [], {}
    for module_name in MODULES:
        module = importlib.import_module(f"hosts.{module_name}")
        try:
            found = module.search(performer["name"], performer.get("aliases", ())) or []
        except Exception as err:  # noqa: BLE001 - one dead host is a note, not a dead run
            notes[module_name] = {"error": str(err)[:160]}
            continue
        notes[module_name] = {"items": len(found)}
        entries.extend(found)
    return entries, notes


def module_for(module_name):
    return importlib.import_module(f"hosts.{module_name}")
