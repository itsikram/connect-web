// Full page loads. An account switch needs one: the Redux store, the socket,
// the caches and every open component hold the previous account's data, and
// starting the app fresh is the one way to be sure none of it is left.

/** Loads `url` and never resolves, so nothing after it runs on the old page. */
export const leavePage = (url) => {
  window.location.replace(url);
  return new Promise(() => {});
};
