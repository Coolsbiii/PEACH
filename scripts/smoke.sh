#!/usr/bin/env bash
# PEACH smoke: boot the server on the catalogue on disk and walk the API matrix.
# Fails red on anything — a dead route, a stream that does not probe, a bad sitemap.
set -euo pipefail

PORT="${PORT:-8080}"
BASE="http://127.0.0.1:${PORT}"
LOG="/tmp/peach-server.log"

node --check server.js
PORT="$PORT" node server.js > "$LOG" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT

for _ in $(seq 1 25); do
  if curl -fsS "$BASE/api/stats" -o /tmp/peach-stats.json 2>/dev/null; then break; fi
  sleep 1
done
cat "$LOG"
grep -q "listening" "$LOG"

python3 - <<'PY'
import json, sys, urllib.request
stats = json.load(open('/tmp/peach-stats.json'))
print('stats', stats)
assert stats['scenes'] >= 1, 'catalogue is empty'
PY

code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/")
echo "home $code"; [ "$code" = "200" ]

code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/scenes")
echo "/scenes $code"; [ "$code" = "200" ]

code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/scenes?page=1&per=12")
echo "/api/scenes $code"; [ "$code" = "200" ]

code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/models")
echo "/api/models $code"; [ "$code" = "200" ]

code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/tags")
echo "/api/tags $code"; [ "$code" = "200" ]

code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/diag")
echo "/api/diag $code"; [ "$code" = "200" ]

code=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/nothing-here")
echo "/nothing-here $code"; [ "$code" = "404" ]

curl -fsS "$BASE/sitemap.xml" -o /tmp/peach-sitemap.xml
python3 - <<'PY'
import xml.etree.ElementTree as ET
root = ET.parse('/tmp/peach-sitemap.xml').getroot()
urls = root.findall('{http://www.sitemaps.org/schemas/sitemap/0.9}url')
print('sitemap urls', len(urls))
assert urls, 'sitemap has no urls'
PY

python3 - <<'PY'
import json, urllib.request, urllib.error
base = 'http://127.0.0.1:8080'

def get(path):
    with urllib.request.urlopen(base + path, timeout=90) as res:
        return res.status, res.read()

status, body = get('/api/scenes?page=1&per=24')
page = json.loads(body)
assert status == 200
assert page['scenes'], 'no scenes on page 1'
proven = [s for s in page['scenes'] if s.get('verified')]
candidates = proven[:3] or page['scenes'][:1]
first = candidates[0]
print('first scene', first['slug'], first['durText'], 'verified', bool(first.get('verified')))
assert first['runtime'] >= 1200, 'scene under the floor'

status, body = get('/api/scene/' + first['slug'])
full = json.loads(body)
assert full['scene']['sources'], 'scene has no sources'

probe = None
for scene in candidates:
    status, body = get('/api/stream/' + scene['id'] + '?probe=1')
    probe = json.loads(body)
    print('probe', scene['slug'], probe)
    if probe.get('ok') and 'video' in (probe.get('mime') or ''):
        break
assert probe and probe.get('ok'), 'no stream probe answered with video'
assert 'video' in probe.get('mime', ''), 'stream is not video: ' + str(probe.get('mime'))

status, body = get('/watch/' + first['slug'])
assert status == 200 and b'PEACH' in body, 'watch page did not render the shell'
print('smoke matrix OK')
PY
