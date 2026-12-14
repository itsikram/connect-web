/**
 * Thumbnails of videos and songs, kept on this device so they also show
 * without a connection: saved ones, and those of tracks loaded ahead.
 *
 * They live in their own Cache Storage, which the service worker (sw.js)
 * answers <img> requests from. The same name is used there.
 */
export const THUMBNAIL_CACHE_NAME = "connect-thumbnails-v1";
export const MAX_THUMBNAILS = 1500; // about 30 KB each
const FETCH_TIMEOUT_MS = 15000;

const pending = new Map(); // url -> Promise<Blob|null>

const absoluteUrl = (url) => {
  try {
    return new URL(url, window.location.href).toString();
  } catch (_) {
    return "";
  }
};

const openCache = async () => {
  try {
    return typeof caches === "undefined"
      ? null
      : await caches.open(THUMBNAIL_CACHE_NAME);
  } catch (_) {
    return null; // private window, or storage is full
  }
};

const keep = async (cache, url, response) => {
  try {
    await cache.put(url, response);
    const keys = await cache.keys();
    await Promise.all(
      keys
        .slice(0, Math.max(0, keys.length - MAX_THUMBNAILS))
        .map((key) => cache.delete(key)),
    );
  } catch (_) {}
};

const load = async (url) => {
  const remote = /^https?:/i.test(url);
  const cache = remote ? await openCache() : null;
  const kept = await cache?.match(url).catch(() => null);
  if (kept) return kept.blob();

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    // Looked at before the rest arrives: some old posts have a video here.
    const type = response.headers?.get("content-type") || "";
    if (!response.ok || (type && !type.startsWith("image/"))) {
      controller.abort();
      return null;
    }
    const copy = response.clone();
    const blob = await response.blob();
    if (blob.type && !blob.type.startsWith("image/")) return null;
    if (cache) await keep(cache, url, copy);
    return blob;
  } finally {
    window.clearTimeout(timer);
  }
};

/** The picture itself, from this device when it is here, or null. */
export const loadThumbnail = (src) => {
  const url = src ? absoluteUrl(src) : "";
  if (!url) return Promise.resolve(null);
  if (!pending.has(url)) {
    // Fails for sites that do not let other pages read their pictures.
    const job = load(url)
      .catch(() => null)
      .finally(() => pending.delete(url));
    pending.set(url, job);
  }
  return pending.get(url);
};

/** Keeps thumbnails on this device; they load one after another. */
export const saveThumbnails = async (urls) => {
  const cache = await openCache();
  if (!cache) return;
  for (const src of new Set(urls.filter(Boolean))) {
    const url = absoluteUrl(src);
    /* eslint-disable no-await-in-loop */
    if (
      /^https?:/i.test(url) &&
      navigator.onLine !== false &&
      !(await cache.match(url).catch(() => null))
    ) {
      await loadThumbnail(url);
    }
    /* eslint-enable no-await-in-loop */
  }
};
