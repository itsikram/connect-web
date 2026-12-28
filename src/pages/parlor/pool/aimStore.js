// The cue: where it points, how far it is pulled back, spin and the called
// pocket. A small store outside React's state, so a moving finger redraws the
// cue and the aim line and nothing else.
import { useEffect } from "react";
import { wholeAim } from "./geometry";

const SHARE_EVERY_MS = 90;
const SHARE_AGAIN_MS = 300; // the last one once more: any single one may get lost

export const BLANK = { ux: 1, uy: 0, cue: null, power: 0, top: 0, side: 0, call: null, by: "me" };

export const createAim = () => {
  let now = BLANK;
  const listeners = new Set();
  return {
    get: () => now,
    set: (change) => {
      now = { ...now, ...change };
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

/** The whole numbers of the shot this aim stands for. */
export const shotOf = (aim, { inHand, mustCall }) => ({
  ...wholeAim(aim.ux, aim.uy),
  power: Math.round(aim.power),
  top: Math.round(aim.top),
  side: Math.round(aim.side),
  ...(inHand && aim.cue ? { x: Math.round(aim.cue.x), y: Math.round(aim.cue.y) } : null),
  ...(mustCall && aim.call !== null ? { call: aim.call } : null),
});

/** Passes this player's aim on to the other one, now and then. */
export const useShareAim = (aim, sendAim, active, inHand, mustCall) => {
  useEffect(() => {
    if (!active) return undefined;
    let timer = null;
    let again = null;
    let last = 0;
    const tell = () => {
      last = Date.now();
      sendAim(shotOf(aim.get(), { inHand, mustCall }));
    };
    const soon = () => {
      clearTimeout(again);
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        tell();
        again = setTimeout(tell, SHARE_AGAIN_MS);
      }, Math.max(0, SHARE_EVERY_MS - (Date.now() - last)));
    };
    soon();
    const stop = aim.subscribe(soon);
    return () => {
      stop();
      clearTimeout(timer);
      clearTimeout(again);
    };
  }, [aim, sendAim, active, inHand, mustCall]);
};
