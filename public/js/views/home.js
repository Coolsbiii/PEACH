// Home: bento grid — Cake of the Day, long & new picks, stat tiles, marquee, shelves.

import { h, money } from '../dom.js';
import { api } from '../api.js';
import { card, shelf, skeletons, marquee, modelCard, emptyState } from '../ui.js';

export async function render(ctx) {
  const el = h('div', { class: 'wrap' });
  const heroHost = h('div', null, skeletons(4, 'bento'));
  el.appendChild(heroHost);
  const restHost = h('div', null);
  el.appendChild(restHost);

  let stats, fresh, longOnes, models, tags;
  try {
    [stats, fresh, longOnes, models, tags] = await Promise.all([
      api('/api/stats', { signal: ctx.signal }),
      api('/api/scenes?sort=new&per=12', { signal: ctx.signal }),
      api('/api/scenes?dur=60-&per=10&sort=long', { signal: ctx.signal }),
      api('/api/models', { signal: ctx.signal }),
      api('/api/tags', { signal: ctx.signal }),
    ]);
  } catch (err) {
    if (err && err.name === 'AbortError') return { el, title: '' };
    heroHost.replaceChildren(emptyState('Warming up the stash…', 'The catalogue did not answer. Give it a second and reload.', { href: '/scenes', label: 'Try the stash' }));
    return { el, title: '' };
  }

  const scenes = fresh.scenes || [];
  if (!scenes.length) {
    heroHost.replaceChildren(emptyState('No cake on this shelf.', 'The catalogue is still filling up. Check back in a moment.', { href: '/scenes', label: 'Browse scenes' }));
    return { el, title: '' };
  }

  heroHost.replaceChildren(bento(scenes, longOnes.scenes || [], stats));
  restHost.replaceChildren(
    marquee('FULL LENGTH · BIG ASS · ALL COLORS ·'),
    shelf('New drops', scenes.map(card), { href: '/scenes?sort=new' }),
    shelf('The 60+ club', (longOnes.scenes || []).map(card), { href: '/scenes?dur=60-' }),
    shelf('PAWG hall of fame', (models || []).slice(0, 12).map(modelCard), { href: '/models' }),
    shelf('30+ min shelf', scenes.slice().sort((a, b) => b.runtime - a.runtime).slice(0, 10).map(card), { href: '/scenes?dur=30-45' }),
    tagWall(tags || []),
  );
  return { el, title: '' };
}

function bento(scenes, longOnes, stats) {
  const pick = cakeOfTheDay(scenes.concat(longOnes));
  const longPick = longOnes[0] || scenes[0];
  const newPick = scenes[1] || scenes[0];
  return h('section', { class: 'bento', 'aria-label': 'Featured' },
    heroTile(pick),
    midTile(longPick, 'Long & uncut', '60:00+'),
    midTile(newPick, 'New drop', 'Fresh on the shelf'),
    statTile(money(stats.scenes), 'scenes'),
    statTile(money(stats.stars), 'stars'),
    statTile(money(stats.hours), 'hours'),
  );
}

function cakeOfTheDay(list) {
  // Deterministic per-day pick: the same cake all day, a new one at midnight UTC.
  const day = Math.floor(Date.now() / 86400000);
  let hash = 0;
  const stamp = `${day}`;
  for (let i = 0; i < stamp.length; i += 1) hash = (hash * 31 + stamp.charCodeAt(i)) % 9973;
  return list[hash % list.length];
}

function heroTile(scene) {
  return h('a', { class: 'tile tile--hero tile--media', href: `/watch/${scene.slug}` },
    h('img', { src: scene.thumb || '', alt: '', decoding: 'async', on: { error: (e) => { e.currentTarget.style.display = 'none'; } } }),
    h('div', { class: 'tile__body' },
      h('span', { class: 'tile__meta', text: `CAKE OF THE DAY · ${scene.durText}` }),
      h('h1', { class: 'tile__title', text: scene.title }),
      h('span', { class: 'btn btn--play', text: 'PLAY' }),
    ),
  );
}

function midTile(scene, label, sub) {
  const cls = `tile tile--mid${scene.thumb ? ' tile--media' : ''}`;
  return h('a', { class: cls, href: `/watch/${scene.slug}` },
    h('img', { src: scene.thumb || '', alt: '', loading: 'lazy', decoding: 'async', on: { error: (e) => { e.currentTarget.style.display = 'none'; } } }),
    h('div', { class: 'tile__body' },
      h('span', { class: 'tile__meta', text: `${label.toUpperCase()} · ${sub}` }),
      h('h2', { class: 'tile__title', text: scene.title }),
    ),
  );
}

function statTile(value, label) {
  return h('div', { class: 'tile tile--stat' }, h('strong', { text: value }), h('span', { text: label }));
}

function tagWall(tags) {
  if (!tags.length) return null;
  return h('section', { class: 'section' },
    h('div', { class: 'section__head' }, h('h2', { text: 'Browse by tag' }), h('a', { class: 'section__link', href: '/tags', text: 'All tags →' })),
    h('div', { class: 'chips' }, tags.slice(0, 18).map((tag) => h('a', { class: 'pill', href: `/tag/${tag.tag}` }, `${tag.label} · ${tag.count}`))),
  );
}
