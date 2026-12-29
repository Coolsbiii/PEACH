// One block for every value that lives in the world: ports, timeouts, floors,
// whitelists and caches. server.js reads nothing else from the environment.
module.exports = {
  PORT: Number(process.env.PORT) || 8080, // Cloud Run / FreeMilk inject $PORT
  HOST: '0.0.0.0',

  // Catalogue rules — the same floor tools/catalog.py enforces at crawl time.
  FLOOR_SECONDS: 1200, // 20:00 minimum, every scene
  PAGE_SIZE: 48,
  MAX_PER: 60, // /api/scenes?per= is clamped to this
  MAX_QUERY_LEN: 80,
  MAX_TITLE_LEN: 200,
  RELATED_COUNT: 10,
  MODELS_LIMIT: 600,
  TAGS_LIMIT: 400,

  // Upstream fetches. Watch pages are 100-250 KB; the cap keeps RAM flat on a
  // 512 MiB container, and the headers timeout catches tubes that accept and stall.
  FETCH_TIMEOUT_MS: 8000,
  HEADERS_TIMEOUT_MS: 20000,
  MAX_REDIRECTS: 4,
  MAX_UPSTREAM_BYTES: 256 * 1024,

  // A resolved MP4 URL is signed and expires; cache it briefly, re-resolve on miss.
  RESOLVE_TTL_MS: 10 * 60 * 1000,
  // Backpressure ceiling: more pipes than this on 512 MiB starves every one of them.
  MAX_CONCURRENT_STREAMS: 8,

  // Thumb proxy: only these image hosts are fetched, never an arbitrary URL.
  THUMB_HOSTS: ['eporner.com', 'cdntrex.com', 'porntrex.com', 'fpo.xxx', 'faplane.com', 'fullporner.com', 'xiaoshenke.net'],
  THUMB_CACHE_DIR: '/tmp/thumbs',
  THUMB_CACHE_MAX: 400,
  THUMB_MAX_BYTES: 3 * 1024 * 1024,
  THUMB_TIMEOUT_MS: 7000,

  // Reports and the diag probe.
  REPORT_FILE: '/tmp/reports.jsonl',
  REPORT_MAX: 5000,
  REPORT_NOTE_LEN: 300,

  UA: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
};
