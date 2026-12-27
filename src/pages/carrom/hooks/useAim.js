import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BASE_MAX_X, BASE_MIN_X, SIZE, isFree, nearestFree } from "../lib/physics";

const SHARE_EVERY_MS = 90;
const SHARE_AGAIN_MS = 300; // the last one once more: any single one may get lost on its way

/**
 * Where the striker stands and where it is aimed. A small store outside of
 * React's state: a moving finger redraws the aim and the striker, nothing else.
 *   seat   whose line it stands on
 *   x      its place there, in board units
 *   shot   { dx, dy, power } while somebody aims, else null
 *   by     "hand" | "keys" | "other" (the computer, or the person far away)
 *   glide  how long the striker takes to its new place, in ms
 */
export const createAim = () => {
  let now = { seat: 0, x: SIZE / 2, shot: null, by: "hand", glide: 0 };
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

/** The next free place `by` units further on, over any piece that is in the way. */
export const stepPlace = (pieces, seat, x, by) => {
  const want = Math.max(BASE_MIN_X, Math.min(BASE_MAX_X, x + by));
  for (let at = want; at >= BASE_MIN_X && at <= BASE_MAX_X; at += Math.sign(by)) if (isFree(pieces, seat, at)) return at;
  return nearestFree(pieces, seat, want) ?? x;
};

/**
 * The striker of the game on screen. `share` (or null) passes this player's
 * aim on to the other one.
 */
export const useAim = ({ state, share }) => {
  const [aim] = useState(createAim);
  const places = useRef([SIZE / 2, SIZE / 2]); // where each player left the striker
  const { gameId, epoch, round, shots, turnSeat, pieces } = state || {};
  const piecesRef = useRef([]);
  piecesRef.current = pieces || [];

  // A new turn: the striker stands where its player had it, or right beside a piece there.
  useLayoutEffect(() => {
    if (turnSeat === undefined) return;
    const x = nearestFree(piecesRef.current, turnSeat, places.current[turnSeat]) ?? SIZE / 2;
    aim.set({ seat: turnSeat, x, shot: null, by: "hand", glide: 0 });
  }, [aim, gameId, epoch, round, shots, turnSeat]);

  const put = useCallback(
    (x) => {
      places.current[aim.get().seat] = x;
      aim.set({ x, by: "hand", glide: 0 });
    },
    [aim],
  );
  const moveTo = useCallback(
    (wanted) => {
      const x = nearestFree(piecesRef.current, aim.get().seat, wanted);
      if (x !== null) put(x);
    },
    [aim, put],
  );
  const step = useCallback(
    (by) => {
      const { seat, x } = aim.get();
      put(stepPlace(piecesRef.current, seat, x, by));
    },
    [aim, put],
  );

  useEffect(() => {
    if (!share) return undefined;
    let timer = null;
    let last = 0;
    let again = null;
    const tell = () => {
      last = Date.now();
      const { x, shot } = aim.get();
      share({ x, ...shot });
    };
    const soon = () => {
      clearTimeout(again);
      if (timer !== null) return;
      timer = setTimeout(
        () => {
          timer = null;
          tell();
          again = setTimeout(tell, SHARE_AGAIN_MS);
        },
        Math.max(0, SHARE_EVERY_MS - (Date.now() - last)),
      );
    };
    soon();
    const stop = aim.subscribe(soon);
    return () => {
      stop();
      clearTimeout(timer);
      clearTimeout(again);
    };
  }, [aim, share]);

  return { aim, moveTo, step };
};
