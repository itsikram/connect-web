const AGAIN_MS = 4000;
// Asking again changes nothing: the game is gone, or its room has a password.
const FINAL = new Set(["not_found", "password"]);

/**
 * Asks the game server for something a page can't do without, and again while
 * it refuses for the moment or doesn't answer. Returns the function that stops it.
 */
export const keepAskingGameServer = (ask) => {
  let stopped = false;
  let timer;
  const run = async () => {
    const result = await ask();
    if (stopped || result?.ok || FINAL.has(result?.error)) return;
    timer = setTimeout(run, AGAIN_MS);
  };
  run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};
