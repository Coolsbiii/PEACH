'use strict';
// PEACH — the big-ass tube. Node stdlib only: serves the zero-build SPA, the
// catalogue from data/scenes.json, and the stream/thumb proxies that resolve a
// free host's direct MP4 server-side (tokens and referers) and pipe the bytes
// with Range support.

const http = require('node:http');
const dns = require('node:dns');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const CFG = require('./config.js');

// Cloud Run resolves AAAA first; tube CDNs stall on IPv6 from Google egress.
dns.setDefaultResultOrder('ipv4first');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const SCENES_FILE = path.join(DATA_DIR, 'scenes.json');
const STATUS_FILE = path.join(DATA_DIR, 'status.json');

// Where each source lives and how its player is read. referer is what the tube
// checks; `kind` picks the resolver below. Kept in one block because these
// depend on the hosts' URL schemes, which is the thing that changes.
const HOSTS = {
  ep: { code: 'ep', name: 'Eporner', referer: 'https://www.eporner.com/', kind: 'ep' },
  pt: { code: 'pt', name: 'PornTrex', referer: 'https://www.porntrex.com/', kind: 'kvs' },
  fpo: { code: 'fpo', name: 'FPO.XXX', referer: 'https://www.fpo.xxx/', kind: 'kvs' },
  fp: { code: 'fp', name: 'FapLane', referer: 'https://faplane.com/', kind: 'kvs' },
  fl: { code: 'fl', name: 'FullPorner', referer: 'https://fullporner.com/', kind: 'embed' },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FRESH_COUNT = 24; // how many newest scenes wear the NEW DROP sticker
const PLACEHOLDER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" width="320" height="200">' +
  '<rect width="320" height="200" fill="#FFE3CF"/>' +
  '<circle cx="160" cy="118" r="52" fill="#FF7A59"/>' +
  '<circle cx="176" cy="104" r="46" fill="#FFE3CF"/>' +
  '<path d="M160 42c8 14 18 18 26 14-6 10-16 14-26 14s-20-4-26-14c8 4 18 0 26-14z" fill="#B8F2D8" stroke="#191114" stroke-width="5" stroke-linejoin="round"/>' +
  '<rect x="2" y="2" width="316" height="196" fill="none" stroke="#191114" stroke-width="4"/></svg>';

function slugify(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72) || 'scene';
}

function formatDur(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function dateText(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function clampInt(value, lo, hi, fallback) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

// ------------------------------------------------------------------ catalogue

function emptyCatalogue() {
  return {
    scenes: [], byId: new Map(), bySlug: new Map(), models: [], modelsBySlug: new Map(),
    tags: [], generatedAt: '', floorSeconds: CFG.FLOOR_SECONDS, loadError: '',
  };
}

function loadCatalogue() {
  const cat = emptyCatalogue();
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(SCENES_FILE, 'utf8'));
  } catch (err) {
    // Fail closed: a corrupt catalogue is an empty shelf, never half a shelf of garbage.
    cat.loadError = err.message;
    console.warn(`[catalogue] data/scenes.json not usable: ${err.message}`);
    return cat;
  }
  cat.generatedAt = parsed.generatedAt || '';
  const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
  for (const raw of rawScenes) {
    const scene = normaliseScene(raw, cat);
    if (!scene) continue;
    cat.scenes.push(scene);
    cat.byId.set(scene.id, scene);
    cat.bySlug.set(scene.slug, scene);
  }
  cat.scenes.sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || '') || (b.runtime || 0) - (a.runtime || 0));
  // Only the newest handful carry the NEW DROP sticker: a badge on every card is noise.
  cat.scenes.forEach((scene, index) => { scene.fresh = index < FRESH_COUNT; });
  buildDerived(cat);
  return cat;
}

function normaliseScene(raw, cat) {
  if (!raw || typeof raw !== 'object') return null;
  const runtime = Math.round(Number(raw.runtime) || 0);
  if (runtime < CFG.FLOOR_SECONDS) return null; // the floor holds at the boundary too
  const title = cleanText(raw.title, CFG.MAX_TITLE_LEN);
  if (!title) return null;
  const sources = (Array.isArray(raw.sources) ? raw.sources : [])
    .filter((s) => s && HOSTS[s.host] && (s.page || s.embed))
    .map((s) => ({
      host: s.host, name: HOSTS[s.host].name, kind: s.kind === 'embed' ? 'embed' : 'mp4',
      page: s.page || '', embed: s.embed || '', quality: s.quality || '', mime: s.mime || '',
    }))
    .slice(0, 8);
  if (!sources.length) return null;
  let id = String(raw.id || '').slice(0, 16);
  let slug = raw.slug ? slugify(raw.slug) : slugify(raw.title);
  if (!id || cat.byId.has(id)) id = crypto.randomBytes(6).toString('hex');
  if (cat.bySlug.has(slug)) slug = `${slug}-${id.slice(0, 4)}`;
  if (cat.bySlug.has(slug)) return null;
  const performers = (Array.isArray(raw.performers) ? raw.performers : [])
    .map((p) => (typeof p === 'string' ? { slug: slugify(p), name: p } : p))
    .filter((p) => p && p.name)
    .map((p) => ({ slug: p.slug || slugify(p.name), name: cleanText(p.name, 60) }))
    .slice(0, 6);
  return {
    id, slug, title, runtime, durText: formatDur(runtime),
    date: raw.date || '', dateText: dateText(raw.date), addedAt: raw.addedAt || '',
    studio: cleanText(raw.studio || '', 60),
    performers,
    tags: (Array.isArray(raw.tags) ? raw.tags : []).map((t) => cleanText(t, 36)).filter(Boolean).slice(0, 24),
    sources,
    thumb: raw.thumb || '',
    verified: raw.verified || null,
    primary: sources.find((s) => s.kind === 'mp4') || sources[0],
  };
}

function buildDerived(cat) {
  const modelMap = new Map();
  const tagMap = new Map();
  for (const scene of cat.scenes) {
    for (const p of scene.performers) {
      const entry = modelMap.get(p.slug) || { slug: p.slug, name: p.name, count: 0, minutes: 0, thumb: '' };
      entry.count += 1;
      entry.minutes += Math.round(scene.runtime / 60);
      if (!entry.thumb && scene.thumb) entry.thumb = `/api/thumb/${scene.id}`;
      modelMap.set(p.slug, entry);
    }
    for (const tag of scene.tags) {
      const key = slugify(tag);
      if (!key) continue;
      const entry = tagMap.get(key) || { tag: tag.toLowerCase(), label: tag, count: 0 };
      entry.count += 1;
      tagMap.set(key, entry);
    }
  }
  cat.models = [...modelMap.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, CFG.MODELS_LIMIT);
  cat.modelsBySlug = new Map(cat.models.map((m) => [m.slug, m]));
  cat.tags = [...tagMap.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, CFG.TAGS_LIMIT);
}

let catalogue = loadCatalogue();
console.log(`[catalogue] ${catalogue.scenes.length} scenes, ${catalogue.models.length} stars, ${catalogue.tags.length} tags`);
if (catalogue.loadError) console.warn(`[catalogue] load error: ${catalogue.loadError}`);

// ------------------------------------------------------------------- responses

function json(res, status, body, extra) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    ...(extra || {}),
  });
  res.end(text);
}

function svgPlaceholder(res) {
  // Served straight out as 200 rather than redirected: a data: redirect is a broken
  // image in WebKit, and a broken image is worse than a peach tile.
  res.writeHead(200, {
    'Content-Type': 'image/svg+xml; charset=utf-8',
    'Content-Length': Buffer.byteLength(PLACEHOLDER_SVG),
    'Cache-Control': 'public, max-age=300',
  });
  res.end(PLACEHOLDER_SVG);
}

// ------------------------------------------------------------------ upstream

function baseHeaders(referer) {
  return {
    'User-Agent': CFG.UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: referer,
    Origin: new URL(referer).origin,
  };
}

async function fetchText(url, referer) {
  const r = await fetch(url, {
    headers: baseHeaders(referer),
    redirect: 'follow',
    signal: AbortSignal.timeout(CFG.FETCH_TIMEOUT_MS),
  });
  if (!r.ok) throw new Error(`upstream ${r.status} for ${url}`);
  const reader = r.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > CFG.MAX_UPSTREAM_BYTES) {
      await reader.cancel();
      break; // watch pages sit well under the cap; stop rather than buffer forever
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function absolutise(u) {
  return u.startsWith('//') ? `https:${u}` : u;
}

// KVS tubes (porntrex, fpo, faplane) print their mp4 URLs in the player's flashvars.
function extractKvsList(html) {
  const text = String(html || '').replace(/\\\//g, '/');
  const out = [];
  for (const name of ['video_alt_url3', 'video_alt_url2', 'video_alt_url', 'video_url']) {
    const m = text.match(new RegExp(`${name}\\s*:\\s*'([^']+)'`));
    const u = m ? absolutise(m[1]) : null;
    if (u && /^https?:\/\//i.test(u) && !out.includes(u)) out.push(u);
  }
  return out;
}

// Eporner prints its player MP4 as contentUrl in the page's JSON-LD; the /dload/
// links are the download endpoint and now answer with a login page for most videos,
// so they are the fallback rather than the first choice.
function extractEpornerList(html) {
  const text = String(html || '');
  const out = [];
  const content = text.match(/"contentUrl"\s*:\s*"([^"]+)"/);
  if (content && /^https?:\/\//.test(content[1])) out.push(content[1].replace(/\\\//g, '/'));
  const linkRe = /(?:https?:\/\/(?:www\.)?eporner\.com)?(\/dload\/[A-Za-z0-9]+\/\d+\/\d+-\d+p)(-av1)?\.mp4/g;
  const found = new Map();
  let m;
  while ((m = linkRe.exec(text))) {
    if (m[2]) continue; // skip the av1 variant
    const q = Number(m[1].match(/-(\d+)p$/)[1]);
    if (!found.has(q)) found.set(q, `https://www.eporner.com${m[1]}.mp4`);
  }
  for (const q of [1080, 720, 480, 360, 240]) if (found.has(q)) out.push(found.get(q));
  for (const url of found.values()) if (!out.includes(url)) out.push(url);
  return out;
}

const resolveCache = new Map(); // sceneId -> { urls, host, referer, at }

// Every mp4 the player could give us, best first. A tube sometimes hands back a
// premium-only or expired variant, so the caller walks the list.
async function resolveSource(source) {
  const cfg = HOSTS[source.host];
  if (!cfg) return [];
  if (cfg.kind === 'embed') return [];
  const pageUrl = source.page || source.embed;
  if (!pageUrl) return [];
  if (cfg.kind === 'ep') {
    const html = await fetchText(pageUrl, cfg.referer);
    return extractEpornerList(html);
  }
  // kvs
  const html = await fetchText(pageUrl, cfg.referer);
  const direct = extractKvsList(html);
  if (direct.length) return direct;
  if (source.embed) {
    // KVS watch pages sometimes serve the site shell; the embed carries the flashvars.
    const embedHtml = await fetchText(source.embed, cfg.referer);
    return extractKvsList(embedHtml);
  }
  return [];
}

// Resolve the first source that yields direct MP4 candidates; remember it for RESOLVE_TTL_MS.
async function resolveScene(scene) {
  const cached = resolveCache.get(scene.id);
  if (cached && Date.now() - cached.at < CFG.RESOLVE_TTL_MS) return cached;
  let entry = null;
  for (const source of scene.sources) {
    if (source.kind === 'embed') continue;
    try {
      const urls = await resolveSource(source);
      if (urls.length) {
        // The CDN wants the video's own page as the referer, not the site root.
        entry = { urls, host: source.host, referer: source.page || HOSTS[source.host].referer, at: Date.now() };
        break;
      }
    } catch (err) {
      console.error(`[resolve] ${scene.slug} (${source.host}): ${err.message}`);
    }
  }
  if (entry) resolveCache.set(scene.id, entry);
  return entry;
}

// Follow the tube's redirect chain by hand so the Referer survives to the CDN.
async function followSigned(url, referer, range, signal) {
  const headers = { 'User-Agent': CFG.UA, Referer: referer, Accept: '*/*' };
  if (range) headers.Range = range;
  let current = url;
  for (let hop = 0; hop < CFG.MAX_REDIRECTS; hop++) {
    let r;
    try {
      r = await fetch(current, { headers, redirect: 'manual', signal });
    } catch (err) {
      if (signal && signal.aborted) throw err;
      return fetch(current, { headers, redirect: 'follow', signal });
    }
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get('location');
      if (!loc) return r;
      current = new URL(loc, current).href;
      if (r.body) r.body.cancel().catch(() => {});
      continue;
    }
    return r;
  }
  return fetch(current, { headers, redirect: 'follow', signal });
}

let activeStreams = 0;

async function handleStream(req, res, scene, query) {
  if (query.get('probe') === '1') return probeScene(res, scene);
  if (activeStreams >= CFG.MAX_CONCURRENT_STREAMS) {
    return json(res, 503, { ok: false, error: 'busy', message: 'Too many streams right now — try again in a second.' });
  }
  activeStreams += 1;
  try {
    await pipeStream(req, res, scene);
  } finally {
    activeStreams -= 1;
  }
}

// A <video> element opens with `Range: bytes=0-` (open ended). Some tube CDNs answer
// that with a slow or non-video response, so ask for the first chunk instead: the
// browser sees the full length in Content-Range and walks the rest itself.
const RANGE_CHUNK = 8 * 1024 * 1024;

function boundedRange(range) {
  const open = /^bytes=(\d+)-$/.exec(range || '');
  if (!open) return range || 'bytes=0-';
  const start = Number(open[1]);
  return `bytes=${start}-${start + RANGE_CHUNK - 1}`;
}

async function pipeStream(req, res, scene) {
  const embed = scene.sources.find((s) => s.embed) || null;
  const range = boundedRange(req.headers.range);
  const found = await resolveAndFetch(scene, range);
  if (!found.upstream) {
    return json(res, 502, { ok: false, error: 'no stream', seen: found.seen, embed: embed ? embed.embed : '', host: embed ? embed.host : '' });
  }
  const upstream = found.upstream;
  // Some CDNs join two content-types ("video/mp4, application/octet-stream") and
  // iOS video rejects that, so keep only the first one.
  const rawType = (upstream.headers.get('content-type') || 'video/mp4').split(',')[0].trim();
  const headers = {
    'Content-Type': rawType === 'application/octet-stream' ? 'video/mp4' : rawType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  };
  const cr = upstream.headers.get('content-range');
  const cl = upstream.headers.get('content-length');
  if (cr) headers['Content-Range'] = cr;
  if (cl) headers['Content-Length'] = cl;
  res.writeHead(upstream.status === 206 ? 206 : upstream.status === 200 ? 200 : upstream.status, headers);
  if (req.method === 'HEAD') {
    upstream.body.cancel().catch(() => {});
    return res.end();
  }
  const nodeStream = Readable.fromWeb(upstream.body);
  nodeStream.on('error', () => res.destroy());
  res.on('close', () => nodeStream.destroy());
  nodeStream.pipe(res);
}

// Walk the candidate URLs until one answers with video bytes. A tube will happily
// return its own HTML for a premium-only or expired variant, so nothing here throws:
// one dead candidate is the next candidate's turn. `seen` records what each answered
// so a 502 can say why.
async function firstVideo(urls, referer, range, seen) {
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CFG.HEADERS_TIMEOUT_MS);
    try {
      const r = await followSigned(url, referer, range, controller.signal);
      clearTimeout(timer);
      const type = (r.headers.get('content-type') || '').split(',')[0].trim();
      const usable = r.ok && r.body && (r.status === 206 || /video/i.test(type) || /octet-stream/i.test(type) || !type);
      seen.push({ status: r.status, type });
      if (usable) return r;
      if (r.body) r.body.cancel().catch(() => {});
    } catch (err) {
      clearTimeout(timer);
      seen.push({ error: err.message });
      console.error(`[stream] ${url.slice(0, 80)}: ${err.message}`);
    }
  }
  return null;
}

// Resolve, walk the candidates, and if the whole set is dead re-resolve once with
// fresh hashes (KVS get_file links expire; a page load mints new ones).
async function resolveAndFetch(scene, range) {
  const seen = [];
  for (let pass = 0; pass < 2; pass += 1) {
    const entry = await resolveScene(scene);
    if (!entry) return { upstream: null, seen };
    const referer = entry.referer || HOSTS[entry.host].referer;
    const upstream = await firstVideo(entry.urls, referer, range, seen);
    if (upstream) return { upstream, entry, seen };
    resolveCache.delete(scene.id);
  }
  return { upstream: null, seen };
}

async function probeScene(res, scene) {
  try {
    const found = await resolveAndFetch(scene, 'bytes=0-1023');
    if (!found.upstream) return json(res, 200, { ok: false, status: 0, mime: '', bytes: 0, seen: found.seen });
    const r = found.upstream;
    const mime = (r.headers.get('content-type') || '').split(',')[0].trim();
    const bytes = Number(r.headers.get('content-length') || 0);
    if (r.body) r.body.cancel().catch(() => {});
    return json(res, 200, { ok: true, status: r.status, mime, bytes, host: found.entry.host });
  } catch (err) {
    return json(res, 200, { ok: false, status: 0, mime: '', bytes: 0, error: err.message });
  }
}

// ------------------------------------------------------------------- thumbs

function thumbAllowed(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    return CFG.THUMB_HOSTS.some((host) => u.hostname === host || u.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

async function handleThumb(res, scene) {
  if (!scene.thumb || !thumbAllowed(scene.thumb)) return svgPlaceholder(res);
  const key = crypto.createHash('sha1').update(scene.thumb).digest('hex');
  const file = path.join(CFG.THUMB_CACHE_DIR, `${key}.img`);
  if (await serveCachedThumb(res, file)) return;
  try {
    const r = await fetch(scene.thumb, {
      // Picture CDNs hotlink-protect: ask with the tube's own page as the referer.
      headers: {
        'User-Agent': CFG.UA, Accept: 'image/*, */*;q=0.8',
        Referer: new URL(scene.thumb).origin + '/',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(CFG.THUMB_TIMEOUT_MS),
    });
    if (!r.ok) return svgPlaceholder(res);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 64 || buf.length > CFG.THUMB_MAX_BYTES) return svgPlaceholder(res);
    const type = (r.headers.get('content-type') || 'image/jpeg').split(',')[0].trim();
    cacheThumb(file, buf);
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=86400' });
    res.end(buf);
  } catch (err) {
    console.warn(`[thumb] ${scene.slug}: ${err.message}`);
    svgPlaceholder(res);
  }
}

async function serveCachedThumb(res, file) {
  try {
    const buf = await fs.promises.readFile(file);
    if (!buf.length) return false;
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=86400' });
    res.end(buf);
    return true;
  } catch {
    return false;
  }
}

function cacheThumb(file, buf) {
  // Bounded disk cache: trim to THUMB_CACHE_MAX instead of growing with traffic.
  fs.promises.mkdir(CFG.THUMB_CACHE_DIR, { recursive: true })
    .then(() => fs.promises.writeFile(file, buf))
    .then(() => fs.promises.readdir(CFG.THUMB_CACHE_DIR))
    .then((names) => {
      if (names.length <= CFG.THUMB_CACHE_MAX) return null;
      const drop = names.slice(0, names.length - CFG.THUMB_CACHE_MAX);
      return Promise.all(drop.map((n) => fs.promises.unlink(path.join(CFG.THUMB_CACHE_DIR, n)).catch(() => {})));
    })
    .catch(() => {});
}

// -------------------------------------------------------------------- report

function reportCount() {
  try {
    return fs.readFileSync(CFG.REPORT_FILE, 'utf8').split('\n').filter(Boolean).length;
  } catch {
    return 0;
  }
}

function handleReport(body, res) {
  const record = {
    at: new Date().toISOString(),
    id: cleanText(body && body.id, 24),
    source: cleanText(body && body.source, 24),
    note: cleanText(body && body.note, CFG.REPORT_NOTE_LEN),
  };
  if (!record.id) return json(res, 400, { error: 'id required' });
  try {
    if (reportCount() < CFG.REPORT_MAX) {
      fs.appendFileSync(CFG.REPORT_FILE, `${JSON.stringify(record)}\n`);
    }
  } catch (err) {
    console.warn(`[report] ${err.message}`);
  }
  return json(res, 202, { ok: true });
}

// ------------------------------------------------------------------- views

function cardOf(scene) {
  return {
    id: scene.id, slug: scene.slug, title: scene.title, runtime: scene.runtime, durText: scene.durText,
    date: scene.date, addedAt: scene.addedAt, thumb: `/api/thumb/${scene.id}`,
    performers: scene.performers.slice(0, 4), tags: scene.tags.slice(0, 6),
    hosts: [...new Set(scene.sources.map((s) => s.name))],
    fresh: Boolean(scene.fresh),
    verified: Boolean(scene.verified && scene.verified.status),
  };
}

function fullScene(scene) {
  return {
    ...cardOf(scene),
    performers: scene.performers,
    tags: scene.tags,
    studio: scene.studio,
    sources: scene.sources.map((s) => ({ host: s.host, name: s.name, kind: s.kind, quality: s.quality, page: s.page })),
    stream: `/api/stream/${scene.id}`,
    verified: scene.verified || null,
  };
}

function relatedTo(scene) {
  const performers = new Set(scene.performers.map((p) => p.slug));
  const tags = new Set(scene.tags.map(slugify));
  return catalogue.scenes
    .filter((s) => s.id !== scene.id)
    .map((s) => ({
      s,
      score: s.performers.reduce((n, p) => n + (performers.has(p.slug) ? 5 : 0), 0)
        + s.tags.reduce((n, t) => n + (tags.has(slugify(t)) ? 1 : 0), 0),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.s.runtime - a.s.runtime)
    .slice(0, CFG.RELATED_COUNT)
    .map((x) => cardOf(x.s));
}

const DUR_BANDS = {
  '20-30': [1200, 1800],
  '30-45': [1800, 2700],
  '45-60': [2700, 3600],
  '60-': [3600, Number.MAX_SAFE_INTEGER],
};

function filterScenes(params) {
  const q = cleanText(params.get('q'), CFG.MAX_QUERY_LEN).toLowerCase();
  // slugify('') falls back to 'scene', so only slugify when the filter is actually set.
  const performerRaw = params.get('performer') || '';
  const tagRaw = params.get('tag') || '';
  const performer = performerRaw ? slugify(performerRaw) : '';
  const tag = tagRaw ? slugify(tagRaw) : '';
  const dur = DUR_BANDS[params.get('dur') || ''] || null;
  const sort = params.get('sort') || 'new';
  let list = catalogue.scenes;
  if (performer) list = list.filter((s) => s.performers.some((p) => p.slug === performer));
  if (tag) list = list.filter((s) => s.tags.some((t) => slugify(t) === tag));
  if (dur) list = list.filter((s) => s.runtime >= dur[0] && s.runtime < dur[1]);
  if (q) {
    list = list.filter((s) => matchesQuery(s.title, q)
      || s.performers.some((p) => matchesQuery(p.name, q))
      || s.tags.some((t) => matchesQuery(t, q)));
  }
  return sortScenes(list, sort);
}

// A search word must start a word in the title: "abella" finds Abella Danger,
// not Isabella Nice. A query with a space is matched as a phrase.
function matchesQuery(text, q) {
  const hay = String(text || '').toLowerCase();
  if (q.includes(' ')) return hay.includes(q);
  return hay.split(/[^a-z0-9]+/).some((word) => word.startsWith(q));
}

function sortScenes(list, sort) {
  const out = list.slice();
  if (sort === 'long') out.sort((a, b) => b.runtime - a.runtime);
  else if (sort === 'az') out.sort((a, b) => a.title.localeCompare(b.title));
  else out.sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || '') || (b.date || '').localeCompare(a.date || '') || b.runtime - a.runtime);
  return out;
}

function pageOf(list, params) {
  const per = clampInt(params.get('per'), 1, CFG.MAX_PER, CFG.PAGE_SIZE);
  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / per));
  const page = clampInt(params.get('page'), 1, pages, 1);
  const start = (page - 1) * per;
  return { page, per, total, pages, scenes: list.slice(start, start + per).map(cardOf) };
}

// ------------------------------------------------------------------- routing

const STATIC_ROUTES = new Set(['/', '/scenes', '/models', '/tags', '/search', '/favorites', '/history',
  '/random', '/2257', '/dmca', '/terms', '/privacy', '/contact']);
const ROUTE_RES = [/^\/watch\/[a-z0-9-]{1,90}$/, /^\/model\/[a-z0-9-]{1,90}$/, /^\/tag\/[a-z0-9-]{1,60}$/];

function isSpaRoute(pathname) {
  return STATIC_ROUTES.has(pathname) || ROUTE_RES.some((re) => re.test(pathname));
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

function serveFile(res, baseDir, relPath) {
  const safe = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(baseDir, safe);
  if (!file.startsWith(baseDir)) return false;
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  const ext = path.extname(file).toLowerCase();
  // Code is revalidated every load: the site changes often and a stale cached
  // module graph is a blank page on iOS. Fonts and images can sit in the cache.
  const immutable = ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.ico', '.woff2', '.ttf'].includes(ext);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': immutable ? 'public, max-age=86400' : 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
  return true;
}

function serveShell(res, status) {
  const file = path.join(PUBLIC_DIR, 'index.html');
  let html;
  try {
    html = fs.readFileSync(file, 'utf8');
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('index.html missing');
  }
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html),
    'Cache-Control': 'no-cache',
  });
  res.end(html);
}

function siteOrigin(req) {
  // Cloud Run terminates TLS upstream; the client's Host header is the real name.
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'peach.freemilk.app';
  return `https://${String(host).split(',')[0].trim()}`;
}

function buildSitemap(origin) {
  const urls = [...STATIC_ROUTES].filter((r) => r !== '/random').map((r) => ({ loc: `${origin}${r}`, pri: r === '/' ? '1.0' : '0.6' }));
  for (const s of catalogue.scenes) {
    urls.push({ loc: `${origin}/watch/${s.slug}`, pri: '0.8', mod: s.addedAt ? s.addedAt.slice(0, 10) : '' });
  }
  for (const m of catalogue.models) urls.push({ loc: `${origin}/model/${m.slug}`, pri: '0.5' });
  for (const t of catalogue.tags.slice(0, 120)) urls.push({ loc: `${origin}/tag/${slugify(t.tag)}`, pri: '0.4' });
  const body = urls.slice(0, 45000).map((u) =>
    `  <url><loc>${u.loc.replace(/&/g, '&amp;')}</loc>${u.mod ? `<lastmod>${u.mod}</lastmod>` : ''}<priority>${u.pri}</priority></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

function hostCounts() {
  const counts = {};
  for (const scene of catalogue.scenes) {
    for (const s of scene.sources) counts[s.name] = (counts[s.name] || 0) + 1;
  }
  return counts;
}

function diagPayload() {
  let status = null;
  try {
    status = JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8'));
  } catch {
    status = null;
  }
  return {
    ok: true,
    scenes: catalogue.scenes.length,
    models: catalogue.models.length,
    tags: catalogue.tags.length,
    generatedAt: catalogue.generatedAt,
    loadError: catalogue.loadError || null,
    activeStreams,
    reports: reportCount(),
    sourcesByHost: hostCounts(),
    lastCrawl: status ? { at: status.generated || '', hosts: status.hosts || {}, notes: status.notes || [] } : null,
  };
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function route(req, res) {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname;
  try {
    pathname = decodeURIComponent(urlObj.pathname);
  } catch {
    return json(res, 400, { error: 'bad path' });
  }
  const query = urlObj.searchParams;

  if (pathname === '/api/report') {
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
    const raw = await readBody(req, 4096).catch(() => '');
    let body = {};
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      return json(res, 400, { error: 'bad json' });
    }
    return handleReport(body, res);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method not allowed' });

  if (pathname === '/api/scenes') return json(res, 200, pageOf(filterScenes(query), query));
  if (pathname === '/api/stats') {
    const minutes = catalogue.scenes.reduce((n, s) => n + s.runtime, 0) / 60;
    return json(res, 200, {
      scenes: catalogue.scenes.length, stars: catalogue.models.length, tags: catalogue.tags.length,
      hours: Math.round(minutes / 60), generatedAt: catalogue.generatedAt,
      floorSeconds: CFG.FLOOR_SECONDS,
    });
  }
  if (pathname === '/api/tags') return json(res, 200, catalogue.tags.map((t) => ({ tag: slugify(t.tag), label: t.label, count: t.count })));
  if (pathname === '/api/random') {
    if (!catalogue.scenes.length) return json(res, 404, { error: 'empty catalogue' });
    const pick = catalogue.scenes[crypto.randomInt(catalogue.scenes.length)];
    return json(res, 200, { slug: pick.slug, id: pick.id });
  }
  if (pathname === '/api/models') {
    const q = cleanText(query.get('q'), CFG.MAX_QUERY_LEN).toLowerCase();
    const letter = cleanText(query.get('letter'), 1).toLowerCase();
    let list = catalogue.models;
    if (q) list = list.filter((m) => m.name.toLowerCase().includes(q));
    if (letter) list = list.filter((m) => m.name.toLowerCase().startsWith(letter));
    return json(res, 200, list.map((m) => ({ slug: m.slug, name: m.name, count: m.count, minutes: m.minutes, thumb: m.thumb })));
  }
  if (pathname === '/api/diag') return json(res, 200, diagPayload());

  const modelMatch = pathname.match(/^\/api\/model\/([a-z0-9-]{1,90})$/);
  if (modelMatch) {
    const model = catalogue.modelsBySlug.get(modelMatch[1]);
    if (!model) return json(res, 404, { error: 'model not found' });
    const list = catalogue.scenes.filter((s) => s.performers.some((p) => p.slug === model.slug));
    return json(res, 200, { model: { ...model, thumb: `/api/model-thumb/${model.slug}` }, ...pageOf(sortScenes(list, query.get('sort') || 'new'), query) });
  }
  const sceneMatch = pathname.match(/^\/api\/scene\/([a-z0-9-]{1,90})$/);
  if (sceneMatch) {
    const scene = catalogue.bySlug.get(sceneMatch[1]);
    if (!scene) return json(res, 404, { error: 'scene not found' });
    return json(res, 200, { scene: fullScene(scene), related: relatedTo(scene) });
  }
  const streamMatch = pathname.match(/^\/api\/stream\/([a-z0-9-]{1,90})$/);
  if (streamMatch) {
    const scene = catalogue.byId.get(streamMatch[1]) || catalogue.bySlug.get(streamMatch[1]);
    if (!scene) return json(res, 404, { error: 'scene not found' });
    return handleStream(req, res, scene, query);
  }
  const thumbMatch = pathname.match(/^\/api\/thumb\/([a-z0-9-]{1,90})$/);
  if (thumbMatch) {
    const scene = catalogue.byId.get(thumbMatch[1]) || catalogue.bySlug.get(thumbMatch[1]);
    if (!scene) return svgPlaceholder(res);
    return handleThumb(res, scene);
  }
  const modelThumb = pathname.match(/^\/api\/model-thumb\/([a-z0-9-]{1,90})$/);
  if (modelThumb) {
    const model = catalogue.modelsBySlug.get(modelThumb[1]);
    const scene = model && catalogue.scenes.find((s) => s.thumb && s.performers.some((p) => p.slug === model.slug));
    if (!scene || !thumbAllowed(scene.thumb)) return svgPlaceholder(res);
    return handleThumb(res, scene);
  }

  if (pathname === '/sitemap.xml') {
    const xml = buildSitemap(siteOrigin(req));
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Content-Length': Buffer.byteLength(xml), 'Cache-Control': 'public, max-age=3600' });
    return res.end(xml);
  }
  if (pathname === '/robots.txt') {
    const body = `User-agent: *\nAllow: /\nSitemap: ${siteOrigin(req)}/sitemap.xml\n`;
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
    return res.end(body);
  }
  if (pathname === '/manifest.webmanifest') {
    if (serveFile(res, PUBLIC_DIR, 'manifest.webmanifest')) return;
  }
  if (pathname.startsWith('/fonts/') || pathname.startsWith('/img/') || pathname.startsWith('/css/') || pathname.startsWith('/js/')) {
    if (serveFile(res, PUBLIC_DIR, pathname.slice(1))) return;
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('not found');
  }
  if (pathname === '/favicon.ico' || pathname === '/favicon.png' || pathname === '/apple-touch-icon.png') {
    if (serveFile(res, PUBLIC_DIR, pathname.slice(1))) return;
  }
  if (isSpaRoute(pathname)) return serveShell(res, 200);
  if (serveFile(res, PUBLIC_DIR, pathname.slice(1))) return;
  // Unknown path: 404 status with the shell, so the client renders "This one rolled away."
  return serveShell(res, 404);
}

const server = http.createServer((req, res) => {
  route(req, res).catch((err) => {
    console.error(`[http] ${req.method} ${req.url}: ${err && err.stack ? err.stack : err}`);
    if (!res.headersSent) json(res, 500, { error: 'server error' });
    else res.end();
  });
});

server.listen(CFG.PORT, CFG.HOST, () => {
  console.log(`[peach] listening on ${CFG.HOST}:${CFG.PORT}`);
});

process.on('SIGTERM', () => {
  // Ordered teardown: stop accepting, let in-flight pipes drain, then exit.
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
});
