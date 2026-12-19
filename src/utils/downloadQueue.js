/**
 * Every download on the site (YouTube, Watch, Saved Videos, music player)
 * goes through this queue: one runs, the others wait for their turn.
 *
 * It lives outside the pages, so downloads go on when another page of the
 * site is opened or the tab is in the background.
 */
export const DOWNLOAD_CANCELLED = 'Download cancelled';

const waiting = [];
let running = null;
let releaseLock = null;

// Browsers may freeze a tab nobody looks at, but not one that holds a lock.
// The name is this tab's own: tabs do not wait for each other.
const keepAwake = () => {
  if (releaseLock || typeof navigator === 'undefined' || !navigator.locks?.request) return;
  const name = `connect-downloads-${Date.now()}-${Math.random()}`;
  navigator.locks
    .request(name, () => new Promise((resolve) => {
      if (!running) resolve();
      else releaseLock = resolve;
    }))
    .catch(() => {});
};

const next = () => {
  if (running) return;
  running = waiting.shift() || null;
  if (!running) {
    releaseLock?.();
    releaseLock = null;
    return;
  }
  keepAwake();
  const done = () => {
    running = null;
    next();
  };
  running.begin().then(done, done);
};

/**
 * Runs `run` when all downloads added before it are done, right away when
 * there are none. Settles like `run`; rejects with DOWNLOAD_CANCELLED when it
 * is cancelled before its turn.
 */
export const enqueueDownload = (id, run) =>
  new Promise((resolve, reject) => {
    waiting.push({
      id: String(id),
      begin: async () => {
        try {
          resolve(await run());
        } catch (error) {
          reject(error);
        }
      },
      drop: () => reject(new Error(DOWNLOAD_CANCELLED)),
    });
    next();
  });

/** Takes a download out of the queue. False when it runs already or is not there. */
export const cancelWaitingDownload = (id) => {
  const index = waiting.findIndex((entry) => entry.id === String(id));
  if (index < 0) return false;
  const [entry] = waiting.splice(index, 1);
  entry.drop();
  return true;
};

export const isCancelled = (error) =>
  error?.name === 'AbortError' || error?.message === DOWNLOAD_CANCELLED;
