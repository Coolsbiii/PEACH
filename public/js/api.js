// API client: 8 s timeout, one retry for idempotent reads, abort on unmount.

const TIMEOUT_MS = 8000;
const RETRY_DELAY_MS = 350;

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status || 0;
  }
}

export function api(path, { signal, retries = 1 } = {}) {
  return attempt(path, retries, signal);
}

async function attempt(path, retries, outerSignal) {
  try {
    return await one(path, outerSignal);
  } catch (err) {
    if (err && err.name === 'AbortError') throw err;
    if (retries <= 0) throw err;
    await sleep(RETRY_DELAY_MS);
    return attempt(path, retries - 1, outerSignal);
  }
}

async function one(path, outerSignal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const abort = () => controller.abort();
  if (outerSignal) {
    if (outerSignal.aborted) controller.abort();
    else outerSignal.addEventListener('abort', abort, { once: true });
  }
  try {
    const res = await fetch(path, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new ApiError(`request failed (${res.status})`, res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
    if (outerSignal) outerSignal.removeEventListener('abort', abort);
  }
}

export async function post(path, body, { signal } = {}) {
  const res = await fetch(path, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body || {}),
  });
  if (!res.ok) throw new ApiError(`request failed (${res.status})`, res.status);
  return res.json().catch(() => ({}));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
