// Shared UI furniture: header, footer, scene card, model card, toasts, skeletons,
// age gate and the command palette.

import { h, fmtDur, money } from './dom.js';
import { store } from './store.js';
import { api } from './api.js';

export function toast(message) {
  const host = document.getElementById('toasts');
  if (!host) return;
  const node = h('div', { class: 'toast', text: message, role: 'status' });
  host.appendChild(node);
  setTimeout(() => node.remove(), 3200);
}

export function card(scene) {
  // One sticker per card: the newest drops wear NEW DROP, the rest get the 60+ sticker.
  const badge = scene.fresh
    ? h('span', { class: 'card__badge card__badge--new', text: 'NEW DROP' })
    : (scene.runtime >= 3600 ? h('span', { class: 'card__badge', text: '60+ MIN' }) : null);
  const img = h('img', {
    src: scene.thumb || '', alt: '', loading: 'lazy', decoding: 'async', width: '320', height: '200',
    on: { error: (e) => { e.currentTarget.style.opacity = '0'; } },
  });
  return h('a', { class: 'card', href: `/watch/${scene.slug}`, 'aria-label': `${scene.title} — ${scene.durText}` },
    h('div', { class: 'card__media' },
      img, badge,
      h('span', { class: 'card__dur', text: scene.durText || fmtDur(scene.runtime) }),
      h('span', { class: 'card__watch', text: 'WATCH THE WHOLE THING' }),
    ),
    h('div', { class: 'card__body' },
      h('strong', { class: 'card__title', text: scene.title }),
      h('span', { class: 'card__who', text: (scene.performers || []).map((p) => p.name).slice(0, 2).join(' · ') }),
    ),
  );
}

export function modelCard(model) {
  return h('a', { class: 'model-card', href: `/model/${model.slug}` },
    h('div', { class: 'model-card__portrait' },
      h('img', { src: model.thumb || '', alt: '', loading: 'lazy', decoding: 'async', width: '200', height: '200',
        on: { error: (e) => { e.currentTarget.style.opacity = '0'; } } }),
    ),
    h('strong', { class: 'model-card__name', text: model.name }),
    h('span', { class: 'model-card__stat', text: `${model.count} scenes · ${money(model.minutes)} min` }),
  );
}

export function shelf(title, items, { href } = {}) {
  if (!items.length) return null;
  return h('section', { class: 'section' },
    h('div', { class: 'section__head' },
      h('h2', { text: title }),
      href ? h('a', { class: 'section__link', href, text: 'View all →' }) : null,
    ),
    h('div', { class: 'shelf' }, items),
  );
}

export function skeletons(n, gridClass = 'grid') {
  const list = [];
  for (let i = 0; i < n; i += 1) {
    list.push(h('div', { class: 'sk' }, h('div', { class: 'sk__img' }), h('div', { class: 'sk__bar' }), h('div', { class: 'sk__bar sk__bar--short' })));
  }
  return h('div', { class: gridClass }, list);
}

export function marquee(text) {
  const run = h('span', { text: `${text} ${text} ${text} ${text}` });
  return h('div', { class: 'marquee', 'aria-hidden': 'true' },
    h('div', { class: 'marquee__track' }, run, run),
  );
}

export function renderHeader() {
  const host = document.getElementById('site-header');
  if (!host) return;
  const favCount = store.favorites().length;
  const header = h('header', { class: 'header' },
    h('div', { class: 'header__inner' },
      h('a', { class: 'wordmark', href: '/', 'aria-label': 'PEACH home' }, 'PE', h('span', { text: 'A' }), 'CH'),
      h('nav', { class: 'header__nav', 'aria-label': 'Primary' },
        h('a', { href: '/scenes', text: 'Scenes' }),
        h('a', { href: '/models', text: 'Models' }),
        h('a', { href: '/tags', text: 'Tags' }),
        h('a', { href: '/random', text: 'Random' }),
      ),
      h('div', { class: 'header__spacer' }),
      h('a', { class: 'header__action', href: '/search', 'aria-label': 'Search' }, 'SEARCH'),
      h('a', { class: 'header__action', href: '/favorites', 'aria-label': 'Favourites' },
        'SAVED', h('span', { class: 'header__count', text: String(favCount) }),
      ),
      h('button', { class: 'header__action header__menu', type: 'button', 'aria-label': 'Open menu', on: { click: openMenu } }, 'MENU'),
    ),
  );
  host.replaceChildren(header);
  window.addEventListener('scroll', () => {
    header.classList.toggle('header--stuck', window.scrollY > 8);
  }, { passive: true });
}

function openMenu() {
  const sheet = h('div', { class: 'menu-sheet', on: { click: (e) => { if (e.target === sheet) sheet.remove(); } } },
    h('div', { class: 'menu-sheet__panel' },
      h('a', { href: '/scenes', text: 'Scenes' }),
      h('a', { href: '/models', text: 'Models' }),
      h('a', { href: '/tags', text: 'Tags' }),
      h('a', { href: '/search', text: 'Search' }),
      h('a', { href: '/favorites', text: 'Favourites' }),
      h('a', { href: '/history', text: 'History' }),
      h('a', { href: '/random', text: 'Random' }),
    ),
  );
  document.body.appendChild(sheet);
}

export function renderFooter() {
  const host = document.getElementById('site-footer');
  if (!host) return;
  host.replaceChildren(h('footer', { class: 'footer' },
    h('div', { class: 'wrap' },
      h('div', { class: 'footer__grid' },
        h('div', null,
          h('div', { class: 'footer__mark', text: 'PEACH' }),
          h('div', { class: 'footer__tag', text: 'Thick is the point.' }),
          h('div', { class: 'footer__tag', text: 'Every scene full length. Every star 18+.' }),
        ),
        footerColumn('The stash', [['Scenes', '/scenes'], ['Models', '/models'], ['Tags', '/tags'], ['Random', '/random']]),
        footerColumn('Yours', [['Favourites', '/favorites'], ['History', '/history'], ['Search', '/search']]),
        footerColumn('The fine print', [['2257', '/2257'], ['DMCA', '/dmca'], ['Terms', '/terms'], ['Privacy', '/privacy'], ['Contact', '/contact']]),
      ),
      h('div', { class: 'footer__bottom' },
        h('span', { text: '© PEACH' }),
        h('span', { text: '18+ ONLY · ALL PERFORMERS ARE 18+ ADULTS' }),
      ),
    ),
  ));
}

function footerColumn(title, links) {
  return h('div', null,
    h('h3', { text: title }),
    h('ul', null, links.map(([label, href]) => h('li', null, h('a', { href, text: label })))),
  );
}

export function showAgeGate() {
  const host = document.getElementById('age-gate');
  if (!host || store.ageAccepted()) return;
  host.hidden = false;
  host.replaceChildren(h('div', { class: 'age-gate__card', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Age check' },
    h('div', { class: 'age-gate__mark' }, 'PE', h('span', { text: 'A' }), 'CH'),
    h('h2', { text: '18+ only. Bring your appetite.' }),
    h('p', { class: 'overline', text: 'This site contains adult material.' }),
    h('div', { class: 'age-gate__actions' },
      h('button', { class: 'btn btn--play', type: 'button', text: '18+ — let me in', on: { click: () => { store.acceptAge(); host.hidden = true; } } }),
      h('a', { class: 'btn', href: 'https://www.google.com', text: 'Leave' }),
    ),
  ));
}

// Command palette: ⌘K / Ctrl+K / "/" opens, arrows move, enter goes, esc closes.
export function mountPalette() {
  const host = document.getElementById('palette-root');
  if (!host) return;
  document.addEventListener('keydown', (event) => {
    const typing = /^(input|textarea|select)$/i.test((event.target && event.target.tagName) || '');
    const open = host.firstChild;
    if ((event.key === 'k' && (event.metaKey || event.ctrlKey)) || (event.key === '/' && !typing && !open)) {
      event.preventDefault();
      if (open) closePalette(); else openPalette();
    }
  });
  function closePalette() { host.replaceChildren(); }
  function openPalette() {
    let items = [];
    let selected = 0;
    const list = h('ul', { class: 'palette__list', role: 'listbox' });
    const input = h('input', { class: 'palette__input', type: 'search', placeholder: 'Jump to scenes, stars, tags…', 'aria-label': 'Command palette' });
    let timer = null;

    function paint() {
      list.replaceChildren(...items.map((item, i) => h('li', {
        class: 'palette__item', role: 'option', 'aria-selected': i === selected ? 'true' : 'false',
        on: { click: () => { window.dispatchEvent(new CustomEvent('peach:navigate', { detail: item.href })); closePalette(); } },
      }, h('span', { text: item.label }), h('span', { class: 'palette__kind', text: item.kind }))));
    }
    function move(delta) {
      if (!items.length) return;
      selected = (selected + delta + items.length) % items.length;
      paint();
      const node = list.children[selected];
      if (node && node.scrollIntoView) node.scrollIntoView({ block: 'nearest' });
    }
    async function search(value) {
      const q = value.trim();
      if (!q) { items = [{ label: 'Scenes', kind: 'page', href: '/scenes' }, { label: 'Models', kind: 'page', href: '/models' }, { label: 'Tags', kind: 'page', href: '/tags' }, { label: 'Random scene', kind: 'page', href: '/random' }]; selected = 0; paint(); return; }
      try {
        const [scenes, models] = await Promise.all([
          api(`/api/scenes?q=${encodeURIComponent(q)}&per=6`),
          api(`/api/models?q=${encodeURIComponent(q)}`),
        ]);
        items = [
          ...scenes.scenes.slice(0, 6).map((s) => ({ label: s.title, kind: 'scene', href: `/watch/${s.slug}` })),
          ...models.slice(0, 4).map((m) => ({ label: m.name, kind: 'star', href: `/model/${m.slug}` })),
          { label: `Search “${q}”`, kind: 'search', href: `/search?q=${encodeURIComponent(q)}` },
        ];
      } catch {
        items = [{ label: `Search “${q}”`, kind: 'search', href: `/search?q=${encodeURIComponent(q)}` }];
      }
      selected = 0;
      paint();
    }
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => search(input.value), 180);
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') { event.preventDefault(); move(1); }
      else if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); }
      else if (event.key === 'Enter') { event.preventDefault(); const item = items[selected]; if (item) { window.dispatchEvent(new CustomEvent('peach:navigate', { detail: item.href })); closePalette(); } }
      else if (event.key === 'Escape') { event.preventDefault(); closePalette(); }
    });
    host.replaceChildren(h('div', { class: 'palette', on: { click: (e) => { if (e.target === e.currentTarget) closePalette(); } } },
      h('div', { class: 'palette__box' }, input, list)));
    input.focus();
    search('');
  }
}

export function emptyState(title, copy, cta) {
  return h('div', { class: 'empty' },
    h('h2', { text: title }),
    h('p', { text: copy }),
    cta ? h('a', { class: 'btn btn--play', href: cta.href, text: cta.label }) : null,
  );
}
