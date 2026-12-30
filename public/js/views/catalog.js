// Catalogue views: /scenes (filters + pagination), /search, /favorites, /history,
// /tags and /tag/:tag. One grid helper, one filter bar, one paginator.

import { h, money } from '../dom.js';
import { api } from '../api.js';
import { card, skeletons, emptyState } from '../ui.js';
import { store } from '../store.js';
import { navigate } from '../router.js';

const DURATIONS = [['20-30', '20–30 min'], ['30-45', '30–45 min'], ['45-60', '45–60 min'], ['60-', '60+ min']];
const SORTS = [['new', 'Newest'], ['long', 'Longest'], ['az', 'A–Z']];

export async function renderScenes(ctx) {
  const query = ctx.query;
  const el = h('div', { class: 'wrap' });
  el.appendChild(h('h1', { text: 'The stash' }));
  el.appendChild(h('p', { class: 'overline', text: 'Every scene full length — the whole cake, never a clip.' }));

  const grid = h('div', { class: 'grid' }, skeletons(8));
  const pager = h('div', { class: 'pager' });
  const activeChips = h('div', { class: 'chips' });
  const bar = filterBar(query, () => readState());
  el.appendChild(bar);
  el.appendChild(activeChips);
  el.appendChild(grid);
  el.appendChild(pager);

  const state = {
    q: query.get('q') || '', performer: query.get('performer') || '', tag: query.get('tag') || '',
    dur: query.get('dur') || '', sort: query.get('sort') || 'new', page: Number(query.get('page')) || 1,
  };

  function readState() { return state; }

  function urlFor(next) {
    const params = new URLSearchParams();
    for (const key of ['q', 'performer', 'tag', 'dur', 'sort', 'page']) {
      if (next[key] && !(key === 'page' && next.page === 1) && !(key === 'sort' && next.sort === 'new')) params.set(key, next[key]);
    }
    const qs = params.toString();
    return `/scenes${qs ? `?${qs}` : ''}`;
  }

  function apply(patch, { replace = false } = {}) {
    Object.assign(state, patch);
    const href = urlFor(state);
    if (replace) window.history.replaceState({}, '', href);
    else window.history.pushState({}, '', href);
    if (patch.page) window.scrollTo(0, 0); // a new page starts at the top of the grid
    load();
  }

  async function load() {
    grid.replaceChildren(...Array.from(skeletons(8).children));
    try {
      const params = new URLSearchParams();
      for (const key of ['q', 'performer', 'tag', 'dur', 'sort']) if (state[key]) params.set(key, state[key]);
      params.set('page', String(state.page));
      params.set('per', '48');
      const data = await api(`/api/scenes?${params.toString()}`, { signal: ctx.signal });
      paintGrid(grid, data.scenes);
      paintPager(pager, data, (page) => apply({ page }));
      paintChips(activeChips, state, (key) => apply({ [key]: '', page: 1 }));
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      grid.replaceChildren(emptyState('No cake on this shelf.', 'That filter came back empty. Clear it and try again.', { href: '/scenes', label: 'All scenes' }));
      pager.replaceChildren();
    }
  }

  bar.addEventListener('peach:filter', (event) => apply(event.detail, { replace: event.detail.q !== undefined }));
  await load();
  return { el, title: 'Scenes' };
}

function filterBar(query, getState) {
  const bar = h('div', { class: 'filters' });
  const searchInput = h('input', {
    class: 'input', type: 'search', placeholder: 'Search scenes, stars, tags…', value: query.get('q') || '',
    'aria-label': 'Search scenes',
  });
  let timer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      bar.dispatchEvent(new CustomEvent('peach:filter', { detail: { q: searchInput.value.trim(), page: 1 } }));
    }, 250);
  });

  const durRow = h('div', { class: 'filters__row' }, h('span', { class: 'overline', text: 'Length' }),
    DURATIONS.map(([value, label]) => h('button', {
      class: 'pill', type: 'button', 'data-dur': value, text: label,
      'aria-pressed': query.get('dur') === value ? 'true' : 'false',
      on: { click: (e) => {
        const on = e.currentTarget.getAttribute('aria-pressed') === 'true';
        setPressed(e.currentTarget.parentElement, 'data-dur', on ? '' : value);
        bar.dispatchEvent(new CustomEvent('peach:filter', { detail: { dur: on ? '' : value, page: 1 } }));
      } },
    })));

  const sortRow = h('div', { class: 'filters__row' }, h('span', { class: 'overline', text: 'Sort' }),
    SORTS.map(([value, label]) => h('button', {
      class: 'pill', type: 'button', 'data-sort': value, text: label,
      'aria-pressed': (query.get('sort') || 'new') === value ? 'true' : 'false',
      on: { click: (e) => {
        setPressed(e.currentTarget.parentElement, 'data-sort', value);
        bar.dispatchEvent(new CustomEvent('peach:filter', { detail: { sort: value, page: 1 } }));
      } },
    })));

  bar.append(h('div', { class: 'filters__row' }, searchInput), durRow, sortRow);
  bar.addEventListener('peach:filter', () => {
    // Keep the visible pressed state in step with the state we just applied.
    const state = getState();
    setPressed(durRow, 'data-dur', state.dur || '');
    setPressed(sortRow, 'data-sort', state.sort || 'new');
  });
  return bar;
}

function setPressed(row, attr, value) {
  for (const node of row.querySelectorAll(`[${attr}]`)) {
    node.setAttribute('aria-pressed', node.getAttribute(attr) === value ? 'true' : 'false');
  }
}

function paintGrid(grid, scenes) {
  if (!scenes || !scenes.length) {
    grid.replaceChildren(emptyState('No cake on this shelf.', 'Nothing matches that yet — clear a filter and go again.', { href: '/scenes', label: 'All scenes' }));
    return;
  }
  grid.replaceChildren(...scenes.map(card));
}

function paintPager(pager, data, go) {
  pager.replaceChildren();
  if (!data || data.pages <= 1) return;
  const add = (label, page, disabled) => h('button', {
    class: 'btn btn--sm', type: 'button', text: label, disabled: disabled ? 'disabled' : null,
    on: { click: () => { if (!disabled) go(page); } },
  });
  pager.append(
    add('← Prev', data.page - 1, data.page <= 1),
    h('span', { class: 'pager__info', text: `Page ${data.page} of ${data.pages} · ${money(data.total)} scenes` }),
    add('Next →', data.page + 1, data.page >= data.pages),
  );
}

function paintChips(host, state, clear) {
  const chips = [];
  for (const [key, label] of [['q', `search: ${state.q}`], ['performer', `star: ${state.performer}`], ['tag', `tag: ${state.tag}`], ['dur', `length: ${state.dur}`]]) {
    if (!state[key]) continue;
    chips.push(h('button', {
      class: 'pill pill--coral', type: 'button', text: `${label} ×`,
      on: { click: () => clear(key) },
    }));
  }
  host.replaceChildren(...chips);
}

export async function renderSearch(ctx) {
  const q = ctx.query.get('q') || '';
  const el = h('div', { class: 'wrap' });
  el.appendChild(h('h1', { text: 'Search' }));
  const input = h('input', {
    class: 'input', type: 'search', placeholder: 'Search the stash…', value: q, 'aria-label': 'Search',
    style: { marginTop: '16px' },
  });
  const grid = h('div', { class: 'grid', style: { marginTop: '24px' } }, skeletons(8));
  el.append(input, grid);
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const value = input.value.trim();
      window.history.replaceState({}, '', value ? `/search?q=${encodeURIComponent(value)}` : '/search');
      load(value);
    }, 250);
  });
  async function load(value) {
    if (!value) {
      grid.replaceChildren(emptyState('No cake on this shelf.', 'Type a star or a scene title to start searching.', { href: '/scenes', label: 'Browse the stash' }));
      return;
    }
    try {
      const data = await api(`/api/scenes?q=${encodeURIComponent(value)}&per=48`, { signal: ctx.signal });
      paintGrid(grid, data.scenes);
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      grid.replaceChildren(emptyState('No cake on this shelf.', 'That search did not answer. Try again in a moment.', null));
    }
  }
  await load(q);
  return { el, title: q ? `Search: ${q}` : 'Search' };
}

export async function renderFavorites(ctx) {
  const slugs = store.favorites();
  const el = h('div', { class: 'wrap' });
  el.appendChild(h('h1', { text: 'Favourites' }));
  const grid = h('div', { class: 'grid', style: { marginTop: '24px' } });
  el.appendChild(grid);
  if (!slugs.length) {
    grid.replaceChildren(emptyState('Nothing saved yet.', 'Tap S on a watch page, or the save pill, and it lands here.', { href: '/scenes', label: 'Find something' }));
    return { el, title: 'Favourites' };
  }
  const cards = [];
  for (const slug of slugs.slice(0, 24)) {
    try {
      const data = await api(`/api/scene/${slug}`, { signal: ctx.signal });
      cards.push(card({ ...data.scene, performers: data.scene.performers }));
    } catch { /* a scene that left the catalogue just drops off the shelf */ }
  }
  grid.replaceChildren(...(cards.length ? cards : [emptyState('Nothing saved yet.', 'Those saves are no longer on the shelf.', { href: '/scenes', label: 'Find something' })]));
  return { el, title: 'Favourites' };
}

export function renderHistory() {
  const items = store.history();
  const el = h('div', { class: 'wrap' });
  el.appendChild(h('h1', { text: 'History' }));
  const grid = h('div', { class: 'grid', style: { marginTop: '24px' } });
  el.appendChild(grid);
  if (!items.length) {
    grid.replaceChildren(emptyState('Nothing watched yet.', 'The scenes you open land here, newest first.', { href: '/scenes', label: 'Start watching' }));
    return { el, title: 'History' };
  }
  grid.replaceChildren(...items.slice(0, 60).map((scene) => card({ ...scene, runtime: 0, performers: [] })));
  return { el, title: 'History' };
}

export async function renderTags(ctx) {
  const el = h('div', { class: 'wrap' });
  el.appendChild(h('h1', { text: 'Tags' }));
  const host = h('div', { class: 'chips', style: { marginTop: '24px' } });
  el.appendChild(host);
  try {
    const tags = await api('/api/tags', { signal: ctx.signal });
    host.replaceChildren(...tags.map((tag) => h('a', { class: 'pill', href: `/tag/${tag.tag}` }, `${tag.label} · ${tag.count}`)));
  } catch {
    host.replaceChildren(emptyState('No tags yet.', 'The catalogue is still warming up.', { href: '/scenes', label: 'Browse scenes' }));
  }
  return { el, title: 'Tags' };
}

export async function renderTag(ctx) {
  const tag = ctx.params[0];
  const el = h('div', { class: 'wrap' });
  el.appendChild(h('h1', { text: tag.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) }));
  const grid = h('div', { class: 'grid', style: { marginTop: '24px' } }, skeletons(8));
  const pager = h('div', { class: 'pager' });
  el.append(grid, pager);
  const page = Number(ctx.query.get('page')) || 1;
  try {
    const data = await api(`/api/scenes?tag=${encodeURIComponent(tag)}&per=48&page=${page}`, { signal: ctx.signal });
    paintGrid(grid, data.scenes);
    paintPager(pager, data, (next) => navigate(`/tag/${tag}?page=${next}`));
  } catch {
    grid.replaceChildren(emptyState('No cake on this shelf.', 'That tag is empty right now.', { href: '/tags', label: 'All tags' }));
  }
  return { el, title: `#${tag}` };
}

export { navigate };
