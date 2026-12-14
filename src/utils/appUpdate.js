import { isCallBusy } from './callSession';

// A page that stays open keeps running the version it was opened with. On an
// iPhone the home-screen app can stay open for days, so when the visitor comes
// back after a while, reload it if a newer version is live.
export const AWAY_MS = 5 * 60 * 1000;
const TRIED_KEY = 'connect_update_tried';

const runningBundle = () => {
  const script = document.querySelector('script[src*="/static/js/main."]');
  return script ? new URL(script.src, window.location.href).pathname : '';
};

const liveBundle = async () => {
  const response = await fetch('/asset-manifest.json', { cache: 'no-store' });
  if (!response.ok) return '';
  const manifest = await response.json();
  const file = manifest?.files?.['main.js'];
  return file ? new URL(file, window.location.href).pathname : '';
};

// Never throw away something the visitor is in the middle of.
export const isBusy = () =>
  isCallBusy() ||
  navigator.mediaSession?.playbackState === 'playing' ||
  Array.from(document.querySelectorAll('audio, video')).some(
    (media) => !media.paused && !media.ended
  ) ||
  Array.from(document.querySelectorAll('input, textarea')).some((field) =>
    ['checkbox', 'radio', 'range', 'hidden', 'submit', 'button'].includes(field.type)
      ? false
      : !field.readOnly && field.value !== ''
  ) ||
  // A dialog may hold something that is not in a text box, like a picture.
  Boolean(document.querySelector('[aria-modal="true"], .modal.show'));

export const updateIfNewer = async (reload = () => window.location.reload()) => {
  const running = runningBundle();
  if (!running || isBusy()) return false;
  const live = await liveBundle().catch(() => '');
  if (!live || live === running || isBusy()) return false;
  // Once per version: if a reload did not bring it, do not keep reloading.
  try {
    if (sessionStorage.getItem(TRIED_KEY) === live) return false;
    sessionStorage.setItem(TRIED_KEY, live);
  } catch (_) {
    return false;
  }
  reload();
  return true;
};

export const startUpdateChecks = () => {
  let hiddenAt = document.hidden ? Date.now() : 0;
  const onVisibility = () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      return;
    }
    if (!hiddenAt || Date.now() - hiddenAt < AWAY_MS) return;
    hiddenAt = 0;
    navigator.serviceWorker
      ?.getRegistration?.()
      .then((registration) => registration?.update())
      .catch(() => {});
    updateIfNewer();
  };
  document.addEventListener('visibilitychange', onVisibility);
  return () => document.removeEventListener('visibilitychange', onVisibility);
};
