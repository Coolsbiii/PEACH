// Router: real paths, pushState mount/unmount, scroll restore, stale-render guard.

import * as home from './views/home.js';
import * as catalog from './views/catalog.js';
import * as watch from './views/watch.js';
import * as models from './views/models.js';
import * as legal from './views/legal.js';

const TABLE = [
  { re: /^\/$/, view: home.render },
  { re: /^\/scenes$/, view: catalog.renderScenes },
  { re: /^\/watch\/([a-z0-9-]{1,90})$/, view: watch.render },
  { re: /^\/models$/, view: models.renderModels },
  { re: /^\/model\/([a-z0-9-]{1,90})$/, view: models.renderModel },
  { re: /^\/tags$/, view: catalog.renderTags },
  { re: /^\/tag\/([a-z0-9-]{1,60})$/, view: catalog.renderTag },
  { re: /^\/search$/, view: catalog.renderSearch },
  { re: /^\/favorites$/, view: catalog.renderFavorites },
  { re: /^\/history$/, view: catalog.renderHistory },
  { re: /^\/random$/, view: legal.renderRandom },
  { re: /^\/(2257|dmca|terms|privacy|contact)$/, view: legal.renderStatic },
];

const origin = () => window.location.origin;
let root = null;
let active = null;
let token = 0;
const scrollMap = new Map();

export function start(el) {
  root = el;
  window.addEventListener('popstate', () => render(window.location.pathname, { fromHistory: true }));
  window.addEventListener('peach:navigate', (event) => navigate(event.detail));
  document.addEventListener('click', interceptLinks);
  render(window.location.pathname, { replace: true });
}

export function navigate(href, options = {}) {
  const url = new URL(href, origin());
  if (url.origin !== origin()) {
    window.location.href = href;
    return;
  }
  const target = url.pathname + url.search;
  if (target === window.location.pathname + window.location.search && !options.force) return;
  if (options.replace) window.history.replaceState({}, '', target);
  else window.history.pushState({}, '', target);
  render(url.pathname, { search: url.search, replace: options.replace });
}

function interceptLinks(event) {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  const anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
  if (!anchor) return;
  const href = anchor.getAttribute('href');
  if (!href || !href.startsWith('/') || anchor.target === '_blank') return;
  event.preventDefault();
  navigate(href);
}

export async function render(pathname, { fromHistory = false, replace = false, search } = {}) {
  if (!root) return;
  const my = ++token;
  if (active && typeof active.cleanup === 'function') active.cleanup();
  active = null;
  if (!fromHistory) scrollMap.set(window.location.pathname + window.location.search, window.scrollY);

  const match = TABLE.map((entry) => ({ entry, m: pathname.match(entry.re) })).find((x) => x.m);
  const controller = new AbortController();
  if (match) {
    const params = match.m.slice(1);
    try {
      const result = await match.entry.view({
        params, path: pathname, query: new URLSearchParams(search || window.location.search),
        signal: controller.signal,
      });
      if (my !== token) return;
      root.replaceChildren(result.el);
      document.title = result.title ? `${result.title} · PEACH` : 'PEACH — the big-ass tube';
      active = { cleanup: result.cleanup, controller };
      restoreScroll(fromHistory, replace);
    } catch (err) {
      if (my !== token) return;
      if (err && err.name === 'AbortError') return;
      root.replaceChildren(legal.errorView(err).el);
      active = { controller };
    }
    return;
  }
  const missing = legal.notFoundView(pathname);
  root.replaceChildren(missing.el);
  document.title = 'This one rolled away · PEACH';
  active = { controller };
}

function restoreScroll(fromHistory, replace) {
  const key = window.location.pathname + window.location.search;
  if (fromHistory && scrollMap.has(key)) {
    window.scrollTo(0, scrollMap.get(key));
    return;
  }
  if (!replace) window.scrollTo(0, 0);
}
