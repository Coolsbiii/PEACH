// Local state: age gate, favourites, watch history and resume positions.
// One namespaced key per concern; every read is guarded so private mode cannot break a page.

const AGE_KEY = 'peach.age';
const FAV_KEY = 'peach.favs';
const HIST_KEY = 'peach.history';
const PROG_KEY = 'peach.progress';

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const store = {
  ageAccepted: () => read(AGE_KEY, false) === true,
  acceptAge: () => write(AGE_KEY, true),

  favorites: () => read(FAV_KEY, []),
  isFavorite: (slug) => read(FAV_KEY, []).includes(slug),
  toggleFavorite: (slug) => {
    const list = read(FAV_KEY, []);
    const next = list.includes(slug) ? list.filter((s) => s !== slug) : [slug, ...list].slice(0, 500);
    write(FAV_KEY, next);
    return next.includes(slug);
  },

  history: () => read(HIST_KEY, []),
  pushHistory: (scene) => {
    if (!scene || !scene.slug) return;
    const list = read(HIST_KEY, []).filter((s) => s.slug !== scene.slug);
    list.unshift({
      slug: scene.slug, title: scene.title, thumb: scene.thumb, durText: scene.durText,
      at: Date.now(),
    });
    write(HIST_KEY, list.slice(0, 120));
  },

  progress: (slug) => Number(read(PROG_KEY, {})[slug] || 0),
  setProgress: (slug, seconds) => {
    const map = read(PROG_KEY, {});
    if (!slug) return;
    map[slug] = Math.round(seconds);
    write(PROG_KEY, map);
  },
  clearProgress: (slug) => {
    const map = read(PROG_KEY, {});
    delete map[slug];
    write(PROG_KEY, map);
  },
};
