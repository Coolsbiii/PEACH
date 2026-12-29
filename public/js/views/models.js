// Stars: /models grid with A–Z jump and search, /model/:slug profile with paged scenes.

import { h, money } from '../dom.js';
import { api } from '../api.js';
import { card, modelCard, skeletons, emptyState } from '../ui.js';
import { navigate } from '../router.js';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');

export async function renderModels(ctx) {
  const el = h('div', { class: 'wrap' });
  el.appendChild(h('h1', { text: 'The stars' }));
  el.appendChild(h('p', { class: 'overline', text: 'Every star 18+. Sorted by how much of the stash is theirs.' }));

  const state = { q: ctx.query.get('q') || '', letter: ctx.query.get('letter') || '', sort: ctx.query.get('sort') || 'count' };
  const grid = h('div', { class: 'grid grid--models' }, skeletons(8));
  const input = h('input', { class: 'input', type: 'search', placeholder: 'Search stars…', value: state.q, 'aria-label': 'Search stars' });
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = input.value.trim(); load(); }, 220);
  });

  const letterRow = h('div', { class: 'chips' },
    h('button', { class: 'pill', type: 'button', text: 'All', 'aria-pressed': state.letter ? 'false' : 'true', on: { click: () => { state.letter = ''; sync(); load(); } } }),
    LETTERS.map((letter) => h('button', {
      class: 'pill', type: 'button', text: letter.toUpperCase(), 'data-letter': letter,
      'aria-pressed': state.letter === letter ? 'true' : 'false',
      on: { click: () => { state.letter = state.letter === letter ? '' : letter; sync(); load(); } },
    })));

  const sortRow = h('div', { class: 'filters__row' }, h('span', { class: 'overline', text: 'Sort' }),
    [['count', 'Most scenes'], ['name', 'A–Z'], ['minutes', 'Longest library']].map(([value, label]) => h('button', {
      class: 'pill', type: 'button', text: label, 'data-sort': value, 'aria-pressed': state.sort === value ? 'true' : 'false',
      on: { click: () => { state.sort = value; sync(); load(); } },
    })));

  el.append(h('div', { class: 'filters__row', style: { marginTop: '24px' } }, input), letterRow, sortRow, grid);

  function sync() {
    for (const node of letterRow.querySelectorAll('[data-letter]')) node.setAttribute('aria-pressed', state.letter === node.dataset.letter ? 'true' : 'false');
    for (const node of sortRow.querySelectorAll('[data-sort]')) node.setAttribute('aria-pressed', state.sort === node.dataset.sort ? 'true' : 'false');
  }

  async function load() {
    try {
      const params = new URLSearchParams();
      if (state.q) params.set('q', state.q);
      if (state.letter) params.set('letter', state.letter);
      let models = await api(`/api/models?${params.toString()}`, { signal: ctx.signal });
      if (state.sort === 'name') models = models.slice().sort((a, b) => a.name.localeCompare(b.name));
      else if (state.sort === 'minutes') models = models.slice().sort((a, b) => b.minutes - a.minutes);
      if (!models.length) {
        grid.replaceChildren(emptyState('No stars here yet.', 'Nothing matches that filter.', { href: '/models', label: 'All stars' }));
        return;
      }
      grid.replaceChildren(...models.map((model) => modelCard(model)));
      const clean = new URLSearchParams();
      if (state.q) clean.set('q', state.q);
      if (state.letter) clean.set('letter', state.letter);
      if (state.sort !== 'count') clean.set('sort', state.sort);
      const qs = clean.toString();
      window.history.replaceState({}, '', `/models${qs ? `?${qs}` : ''}`);
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      grid.replaceChildren(emptyState('No stars here yet.', 'The roster did not answer.', { href: '/models', label: 'Reload' }));
    }
  }

  await load();
  return { el, title: 'Stars' };
}

export async function renderModel(ctx) {
  const slug = ctx.params[0];
  const page = Number(ctx.query.get('page')) || 1;
  const el = h('div', { class: 'wrap' });
  let data;
  try {
    data = await api(`/api/model/${slug}?page=${page}&per=48`, { signal: ctx.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    return { el: h('div', { class: 'wrap' }, emptyState('This one rolled away.', 'That star is not in the roster any more.', { href: '/models', label: 'All stars' })), title: 'Not found' };
  }
  const model = data.model;
  el.appendChild(h('section', { class: 'section' },
    h('div', { class: 'watch__row' },
      h('div', { class: 'model-card__portrait', style: { width: '120px', height: '120px' } },
        h('img', { src: model.thumb || '', alt: '', on: { error: (e) => { e.currentTarget.style.opacity = '0'; } } })),
      h('div', null,
        h('span', { class: 'overline', text: 'STAR' }),
        h('h1', { text: model.name }),
      ),
    ),
    h('div', { class: 'stat-plaques' },
      plaque(money(model.count), 'scenes'),
      plaque(money(model.minutes), 'minutes'),
      plaque(money(Math.round(model.minutes / 60)), 'hours'),
    ),
  ));
  const grid = h('div', { class: 'grid' });
  grid.replaceChildren(...(data.scenes || []).map(card));
  el.appendChild(h('section', { class: 'section' }, h('div', { class: 'section__head' }, h('h2', { text: `The whole stash — ${model.name}` })), grid));
  if (data.pages > 1) {
    el.appendChild(h('div', { class: 'pager' },
      h('button', { class: 'btn btn--sm', type: 'button', text: '← Prev', disabled: data.page <= 1 ? 'disabled' : null, on: { click: () => navigate(`/model/${slug}?page=${data.page - 1}`) } }),
      h('span', { class: 'pager__info', text: `Page ${data.page} of ${data.pages}` }),
      h('button', { class: 'btn btn--sm', type: 'button', text: 'Next →', disabled: data.page >= data.pages ? 'disabled' : null, on: { click: () => navigate(`/model/${slug}?page=${data.page + 1}`) } }),
    ));
  }
  return { el, title: model.name };
}

function plaque(value, label) {
  return h('div', { class: 'stat-plaque' }, h('strong', { text: value }), h('span', { text: label }));
}
