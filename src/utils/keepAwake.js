/**
 * Keeps this tab working while nobody looks at it: browsers may freeze a tab
 * in the background, but not one that holds a lock. Used for uploads, which
 * must not stop half way when the person opens another tab or app.
 *
 * Returns the function that lets go. The lock's name is this hold's own:
 * tabs, and uploads, do not wait for each other.
 *
 * A phone's browser still stops a tab some time after the browser itself is
 * closed or put away; nothing on a page can prevent that.
 */
export const holdAwake = (what = 'work') => {
  if (typeof navigator === 'undefined' || !navigator.locks?.request) return () => {};
  let release = null;
  let released = false;
  const name = `connect-${what}-${Date.now()}-${Math.random()}`;
  try {
    Promise.resolve(
      navigator.locks.request(name, () => new Promise((resolve) => {
        if (released) resolve();
        else release = resolve;
      })),
    ).catch(() => {});
  } catch {
    return () => {};
  }
  return () => {
    if (released) return;
    released = true;
    release?.();
  };
};

/**
 * Every upload sent with this axios instance (a request with a form: photos,
 * videos, voice messages, files) keeps the tab awake until it is answered.
 * Call it before the instance's other interceptors: it then runs after them
 * on the way out, and first on the way back.
 */
export const keepAwakeDuringUploads = (instance) => {
  const letGo = (config) => {
    const release = config?._releaseAwake;
    if (!release) return;
    config._releaseAwake = undefined;
    release();
  };
  instance.interceptors.request.use((config) => {
    letGo(config); // a request that is sent again
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      config._releaseAwake = holdAwake('upload');
    }
    return config;
  });
  instance.interceptors.response.use(
    (response) => {
      letGo(response?.config);
      return response;
    },
    (error) => {
      letGo(error?.config);
      return Promise.reject(error);
    },
  );
};
