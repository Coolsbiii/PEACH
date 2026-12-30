# PEACH

The internet's definitive big-ass tube. Thick is the point.

Zero-build SPA on a plain Node server. Catalogue built by a Python crawler that walks the
roster over free hosts, keeps only full-length scenes, and proves the streams.

- Server: `node server.js` (stdlib only, listens on `0.0.0.0:$PORT`, default 8080)
- Front end: `public/` — vanilla ES modules, hand-made CSS, no framework, no CDN
- Data: `data/scenes.json` (canonical catalogue), `data/models.json`, `data/status.json`, `data/sources.json`

## Architecture map

```
Dockerfile              node:22-slim, CMD node server.js
config.js               every world value: port, timings, floors, whitelists, caches
server.js               static site + /api/* + stream/thumb proxies + sitemap/robots + SPA routes
data/scenes.json        {generatedAt, floorSeconds, scenes[]}
data/models.json        derived roster stats (never hand-edited)
data/status.json        last crawl report: hosts, verify, coverage
data/sources.json       host registry: page pattern, resolver, priority
data/crawl-state.json   the crawler's roster cursor (survives between runs)
public/index.html       the shell
public/css/             tokens.css · base.css · app.css · components/{header,cards,watch}.css
public/js/              main · router · api · store · dom · ui
public/js/views/        home · catalog · watch · models · legal
public/fonts/           Bricolage Grotesque 800, DM Sans 400/700, DM Mono 400/500 (OFL)
tools/roster.txt        the roster: Name | alias1, alias2
tools/run_all.py        one crawl run: roster cursor -> hosts -> merge -> verify -> data/
tools/hosts/            eporner, porntrex, fpo, faplane, fullporner + listing helpers
tools/match.py          lane gate, compilation filter, dedupe, source ranking
tools/resolve.py        python twin of server.js player resolution
tools/verify.py         stream probes, two misses and the scene is dropped
tools/check_data.py     schema gate over data/scenes.json
scripts/smoke.sh        boots the server and walks the API matrix
.github/workflows/      catalog.yml (crawl + commit data) · smoke.yml (data gate + matrix)
```

## API

| Route | What it returns |
|---|---|
| `GET /api/scenes?page=&per=&q=&performer=&tag=&dur=&sort=` | `{page,total,pages,scenes[]}`; `per` clamped to 60, `dur` is `20-30｜30-45｜45-60｜60-`, `sort` is `new｜long｜az` |
| `GET /api/scene/:slug` | full scene + `related[10]` (same star first, then shared tags) |
| `GET /api/models?letter=&q=` | `[{slug,name,count,minutes,thumb}]` |
| `GET /api/model/:slug?page=` | profile + paged scenes |
| `GET /api/tags` | `[{tag,label,count}]` |
| `GET /api/random` | 302 to a random scene |
| `GET /api/stats` | totals: scenes, stars, hours |
| `GET /api/stream/:id` | Range proxy over a freshly resolved host MP4; `?probe=1` returns `{ok,status,mime,bytes}` without piping |
| `GET /api/thumb/:id` | whitelisted image fetch, `/tmp` cache, 302 to an inline SVG on failure |
| `POST /api/report` | `{id,source,note}` -> 202, logged to `/tmp/reports.jsonl` |
| `GET /api/diag` | counts, last crawl, host health, report count |
| `GET /sitemap.xml`, `GET /robots.txt` | generated from data |

SPA paths served by the shell: `/`, `/scenes`, `/watch/:slug`, `/models`, `/model/:slug`,
`/tags`, `/tag/:tag`, `/search`, `/favorites`, `/history`, `/random`, `/2257`, `/dmca`,
`/terms`, `/privacy`, `/contact`. Anything else answers 404 with the shell.

## How the catalogue is built

1. `tools/roster.txt` — one performer per line, `Name | alias1, alias2`. Attribution is the
   performer's name or an alias printed in a title (case/diacritic-insensitive). A host model
   page credits its performer without needing the name in the title.
2. `tools/hosts/*.py` — one module per host, `search(name, variants)`. Every listing is
   bounded (max pages per performer) and every fetch is size-gated. Live hosts: `porntrex`,
   `fpo`, `faplane` (KVS card parser in `hosts/kvs.py`). `eporner` and `fullporner` stay in the
   tree as discovery modules but are not crawled: eporner's `/dload/` links now redirect to
   `/login` and its CDN answers 403 to datacenter IPs, and fullporner only ever gave a player
   iframe — `STREAM_HOSTS` in `tools/run_all.py` is the list of hosts that actually stream.
3. `tools/match.py` — the lane gate. Refuses a scene under `RUNTIME_FLOOR_S` (1200 s), a
   compilation title, or a scene with no credited performer. Merges duplicates: same runtime
   (±5 s) and token Jaccard >= 0.82 means one canonical scene with several sources.
4. `tools/run_all.py` — walks the roster from `data/crawl-state.json`, merges into the
   catalogue already on disk (never rewrites from one sweep), spends the tail of its budget in
   `verify.py`, then writes `data/scenes.json`, `data/models.json`, `data/status.json`.
5. `tools/verify.py` — probes the resolved MP4 of the least-recently-proved scenes. Two
   consecutive misses and the scene leaves the live index.

### Adding a performer

Append a line to `tools/roster.txt` (`Name | alias1, alias2`) and push. The catalog workflow
runs on `tools/**` changes and picks her up within a shuffle of the cursor.

### Running locally

```sh
node server.js                     # http://localhost:8080
PORT=9000 node server.js           # another port
python3 tools/run_all.py           # one crawl run (PEACH_BUDGET_S=180 for a quick one)
python3 tools/check_data.py        # schema gate over data/scenes.json
bash scripts/smoke.sh              # boot + API matrix
```

Env: `PORT` (server), `PEACH_BUDGET_S` (crawl seconds, default 1020), `PEACH_MIN_SCENES`
(schema gate floor, default 100). No API keys anywhere — public scraping only.

## Volumes

- `data/scenes.json` is rewritten on every run; never edit it by hand.
- `ollie/` at the project root is the bench's own memory, not part of this app.
