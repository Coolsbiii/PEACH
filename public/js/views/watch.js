// Watch page: native <video> on /api/stream/:id, resume, mirror fallback, hotkeys,
// performer plaques, tags, share, report and the Up next rail.

import { h, fmtDur } from '../dom.js';
import { api, post } from '../api.js';
import { toast, shelf } from '../ui.js';
import { store } from '../store.js';
import { navigate } from '../router.js';

const SAVE_EVERY_MS = 5000;
const SEEK_STEP_S = 5;
// Resolving a tube page and reaching its CDN can take several seconds; a stream that
// has not started after this long is dead, not slow.
const STREAM_START_TIMEOUT_MS = 25000;

export async function render(ctx) {
  const slug = ctx.params[0];
  let data;
  try {
    data = await api(`/api/scene/${slug}`, { signal: ctx.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    return missingView();
  }
  const scene = data.scene;
  const related = data.related || [];
  store.pushHistory(scene);

  const el = h('div', { class: 'wrap' });
  const theater = h('div', { class: 'theater' });
  const spinner = h('div', { class: 'theater__spinner' }, h('i'), h('span', { text: 'Warming up the stash…' }));
  const video = h('video', {
    controls: true, playsinline: true, preload: 'metadata', poster: scene.thumb || '',
    src: `/api/stream/${scene.id}`,
  });
  video.setAttribute('playsinline', '');
  theater.append(video, spinner);

  let mirrorTried = false;
  let lastSaved = 0;
  const cleanup = [];

  video.addEventListener('loadeddata', () => { spinner.hidden = true; });
  video.addEventListener('playing', () => { spinner.hidden = true; });
  video.addEventListener('waiting', () => { spinner.hidden = false; });
  video.addEventListener('error', () => fail('That host did not answer. Try again in a moment.'));

  video.addEventListener('timeupdate', () => {
    const now = Date.now();
    if (now - lastSaved < SAVE_EVERY_MS) return;
    lastSaved = now;
    if (video.currentTime > 5) store.setProgress(scene.slug, video.currentTime);
  });
  video.addEventListener('ended', () => store.clearProgress(scene.slug));

  // A player that never starts is a dead stream, not a slow one: say so instead of spinning forever.
  const watchdog = setTimeout(() => {
    if (video.readyState >= 1) return;
    fail('The stream did not start. Refresh to try again.');
  }, STREAM_START_TIMEOUT_MS);
  cleanup.push(() => clearTimeout(watchdog));
  video.addEventListener('loadedmetadata', () => clearTimeout(watchdog));

  function fail(message) {
    clearTimeout(watchdog);
    if (mirrorTried) return;
    const embed = scene.sources.find((s) => s.embed && s.kind === 'embed');
    if (embed) {
      mirrorTried = true;
      toast('Switching to mirror');
      const frame = h('iframe', { src: embed.embed, allowfullscreen: '', referrerpolicy: 'origin' });
      frame.setAttribute('allowfullscreen', '');
      theater.replaceChildren(frame);
      cleanup.push(() => frame.remove());
      return;
    }
    spinner.hidden = false;
    spinner.replaceChildren(h('span', { text: message }));
  }

  const firstSource = scene.sources[0];
  const resumeAt = store.progress(scene.slug);
  const canResume = resumeAt > 40 && resumeAt < scene.runtime * 0.95;
  if (canResume) {
    theater.appendChild(h('button', {
      class: 'resume-pill', type: 'button', text: `Continue from ${fmtDur(resumeAt)}`,
      on: { click: (e) => { e.currentTarget.remove(); video.currentTime = resumeAt; video.play().catch(() => {}); } },
    }));
  }

  const favBtn = h('button', {
    class: 'btn btn--sm', type: 'button', text: store.isFavorite(scene.slug) ? 'Saved ✓' : 'Save scene',
    on: { click: () => { const on = store.toggleFavorite(scene.slug); favBtn.textContent = on ? 'Saved ✓' : 'Save scene'; toast(on ? 'Saved to favourites' : 'Removed from favourites'); } },
  });

  const body = h('div', null,
    h('span', { class: 'watch__overline', text: `${scene.durText} · ${scene.dateText || 'full length'} · ${scene.sources.length} source${scene.sources.length === 1 ? '' : 's'}` }),
    h('h1', { class: 'watch__title', text: scene.title }),
    h('div', { class: 'watch__row' },
      (scene.performers || []).map((p) => h('a', { class: 'plaque', href: `/model/${p.slug}`, text: p.name })),
    ),
    h('div', { class: 'watch__row' },
      (scene.tags || []).map((tag) => h('a', { class: 'pill pill--mint', href: `/tag/${tag}`, text: tag })),
    ),
    h('div', { class: 'watch__row' },
      favBtn,
      h('button', { class: 'btn btn--sm', type: 'button', text: 'Copy link', on: { click: copyLink } }),
      h('a', { class: 'btn btn--sm', href: xIntent(scene), target: '_blank', rel: 'noopener', text: 'Share on X' }),
      h('button', { class: 'btn btn--sm', type: 'button', text: 'Report', on: { click: reportScene } }),
    ),
    h('p', { class: 'watch__host', text: `Full length — streaming from ${(firstSource && firstSource.name) || 'free hosts'}` }),
    h('div', { class: 'watch__hotkeys' },
      h('span', { class: 'kbd', text: 'Space' }), ' play/pause · ',
      h('span', { class: 'kbd', text: '←' }), h('span', { class: 'kbd', text: '→' }), ' 5 s · ',
      h('span', { class: 'kbd', text: 'F' }), ' fullscreen · ',
      h('span', { class: 'kbd', text: 'M' }), ' mute · ',
      h('span', { class: 'kbd', text: 'N' }), ' next · ',
      h('span', { class: 'kbd', text: 'R' }), ' random · ',
      h('span', { class: 'kbd', text: 'S' }), ' save',
    ),
  );

  const rail = related.length
    ? h('section', { class: 'rail', 'aria-label': 'Up next' },
      h('h2', { text: 'Up next' }),
      related.map((item) => h('a', { class: 'rail__item', href: `/watch/${item.slug}` },
        h('img', {
          src: item.thumb || '', alt: '', loading: 'lazy', decoding: 'async',
          on: { error: (e) => { e.currentTarget.style.visibility = 'hidden'; } },
        }),
        h('span', null, h('strong', { text: item.title }), h('span', { text: item.durText })),
      )))
    : h('div', null);

  el.appendChild(h('div', { class: 'watch' },
    h('div', null, theater, body),
    h('aside', null, rail),
  ));

  function copyLink() {
    const url = `${window.location.origin}/watch/${scene.slug}`;
    navigator.clipboard?.writeText(url).then(() => toast('Link copied'), () => toast('Copy failed — long-press the page'));
  }
  function reportScene() {
    post('/api/report', { id: scene.id, source: 'watch', note: 'player report' })
      .then(() => toast('Reported — thanks, three eyes on it'))
      .catch(() => toast('Report did not send'));
  }

  const onKey = (event) => {
    const tag = (event.target && event.target.tagName) || '';
    if (/^(input|textarea|select)$/i.test(tag) || event.metaKey || event.ctrlKey) return;
    if (event.key === ' ' || event.code === 'Space') { event.preventDefault(); if (video.paused) video.play().catch(() => {}); else video.pause(); }
    else if (event.key === 'ArrowRight') { video.currentTime = Math.min(video.duration || 1e9, video.currentTime + SEEK_STEP_S); }
    else if (event.key === 'ArrowLeft') { video.currentTime = Math.max(0, video.currentTime - SEEK_STEP_S); }
    else if (event.key === 'f' || event.key === 'F') { theater.requestFullscreen?.().catch(() => {}); }
    else if (event.key === 'm' || event.key === 'M') { video.muted = !video.muted; }
    else if (event.key === 'n' || event.key === 'N') { const next = related[0]; if (next) navigate(`/watch/${next.slug}`); }
    else if (event.key === 'r' || event.key === 'R') { navigate('/random'); }
    else if (event.key === 's' || event.key === 'S') { favBtn.click(); }
  };
  document.addEventListener('keydown', onKey);
  cleanup.push(() => document.removeEventListener('keydown', onKey));

  const ld = h('script', { type: 'application/ld+json' });
  ld.textContent = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'VideoObject',
    name: scene.title, description: `${scene.title} — full length on PEACH.`,
    thumbnailUrl: scene.thumb ? `${window.location.origin}${scene.thumb}` : undefined,
    duration: `PT${Math.floor(scene.runtime / 60)}M`,
    contentUrl: `${window.location.origin}/api/stream/${scene.id}`,
    uploadDate: scene.addedAt || undefined,
  });
  document.head.appendChild(ld);
  cleanup.push(() => ld.remove());

  return {
    el, title: scene.title,
    cleanup: () => { cleanup.forEach((fn) => { try { fn(); } catch { /* already gone */ } }); video.pause(); video.removeAttribute('src'); },
  };
}

function xIntent(scene) {
  const text = encodeURIComponent(`${scene.title} — full length on PEACH`);
  const url = encodeURIComponent(`${window.location.origin}/watch/${scene.slug}`);
  return `https://twitter.com/intent/tweet?text=${text}&url=${url}`;
}

function missingView() {
  const el = h('div', { class: 'wrap' }, h('div', { class: 'empty' },
    h('h2', { text: 'This one rolled away.' }),
    h('p', { text: 'That scene is not on the shelf any more.' }),
    h('a', { class: 'btn btn--play', href: '/scenes', text: 'Back to the stash' }),
  ));
  return { el, title: 'This one rolled away' };
}

export { shelf };
