// Static pages, /random and the two failure views. Copy is real: who to write to,
// what the record says, and what we keep.

import { h } from '../dom.js';
import { api } from '../api.js';
import { navigate } from '../router.js';

const CONTACT = 'contact@peach.tube';

const PAGES = {
  '2257': {
    title: '2257 Statement',
    body: [
      ['Records', 'All performers appearing on PEACH are 18 years of age or older at the time of production. Primary age records for every depicted performer are held by the producing studios and are available for inspection on request.'],
      ['Custodian of records', `Requests for the records required under 18 U.S.C. § 2257 should be sent to ${CONTACT} with the scene title in the subject line. We answer within 5 business days.`],
      ['What PEACH is', 'PEACH is a catalogue that points at full-length scenes hosted by third-party services and streams them in the page. We are not the primary producer of the scenes.'],
    ],
  },
  dmca: {
    title: 'DMCA',
    body: [
      ['Takedown', `If you own the rights to a scene listed here and want it removed, write to ${CONTACT} with the scene URL, the proof of ownership and the host carrying it.`],
      ['What happens next', 'We remove the listing from the catalogue within 48 hours of a valid notice. The source page on the hosting tube is theirs to change — we can only drop it from our index.'],
      ['Counter-notice', `Send counter-notices to ${CONTACT}. We forward them to the original notifier and restore the listing after 14 days unless a court action is filed.`],
    ],
  },
  terms: {
    title: 'Terms',
    body: [
      ['Adult only', 'PEACH is an 18+ site. By using it you confirm you are of legal age in your jurisdiction and that adult material is legal where you are.'],
      ['What we promise', 'Every scene in the catalogue is listed at full length (20 minutes or more) and streams from a free host. Nothing here is a trailer cut.'],
      ['What we do not promise', 'Hosts change their libraries. A scene can leave the shelf when its source goes. The catalogue is refreshed several times a day.'],
    ],
  },
  privacy: {
    title: 'Privacy',
    body: [
      ['What we store on your device', 'Your favourites, watch history, resume positions and whether you passed the age gate. All of it stays in localStorage on your device.'],
      ['What we do not have', 'No accounts, no sign-up, no trackers, no ad networks. The server keeps no profile of you.'],
      ['Reports', 'If you press Report on a scene, the server logs the scene id, a short note and a timestamp for 10 minutes of traffic, nothing more.'],
    ],
  },
  contact: {
    title: 'Contact',
    body: [
      ['Email', CONTACT],
      ['Takedowns and records', `Use the subject line “2257” or “DMCA” so it reaches the right desk: ${CONTACT}.`],
      ['Found a broken scene?', 'Press Report on the watch page. It lands in the daily queue.'],
    ],
  },
};

export function renderStatic(ctx) {
  const key = ctx.params[0];
  const page = PAGES[key] || PAGES.contact;
  const el = h('div', { class: 'wrap' },
    h('article', { class: 'prose' },
      h('h1', { text: page.title }),
      page.body.map(([head, copy]) => [h('h2', { text: head }), h('p', { text: copy })]),
      h('p', { class: 'overline', text: 'All performers are 18+ adults.' }),
      h('p', null, h('a', { class: 'btn btn--sm', href: '/', text: 'Back to the stash' })),
    ),
  );
  return { el, title: page.title };
}

export async function renderRandom(ctx) {
  try {
    const data = await api('/api/random', { signal: ctx.signal });
    if (data && data.slug) {
      navigate(`/watch/${data.slug}`, { replace: true, force: true });
      return { el: h('div', { class: 'wrap' }, h('p', { class: 'overline', text: 'Rolling the dice…' })), title: 'Random' };
    }
  } catch { /* falls through to the empty view */ }
  return { el: h('div', { class: 'wrap' }, h('div', { class: 'empty' }, h('h2', { text: 'No cake on this shelf.' }), h('p', { text: 'The dice came up empty — the catalogue is still filling.' }))), title: 'Random' };
}

export function notFoundView(pathname) {
  return {
    el: h('div', { class: 'wrap' },
      h('div', { class: 'empty' },
        h('span', { class: 'overline', text: `404 · ${pathname}` }),
        h('h1', { text: 'This one rolled away.' }),
        h('p', { text: 'No scene, star or page at that address.' }),
        h('div', { class: 'chips', style: { justifyContent: 'center' } },
          h('a', { class: 'btn btn--play', href: '/scenes', text: 'Browse the stash' }),
          h('a', { class: 'btn', href: '/search', text: 'Search' }),
          h('a', { class: 'btn', href: '/random', text: 'Random scene' }),
        ),
      ),
    ),
    title: 'This one rolled away',
  };
}

export function errorView(err) {
  return {
    el: h('div', { class: 'wrap' },
      h('div', { class: 'empty' },
        h('h2', { text: 'Warming up the stash…' }),
        h('p', { text: (err && err.message) || 'Something did not answer. Try again in a second.' }),
        h('a', { class: 'btn btn--play', href: '/', text: 'Back home' }),
      ),
    ),
    title: 'Error',
  };
}
