import { useEffect, useRef, useState } from "react";
import { thinkAhead } from "../lib/bot";
import { tableOf } from "../lib/tableFeed";

const THINK_MS = { easy: 500, medium: 600, hard: 750 }; // shooting at once feels unfair
const GLIDE_MS = 320; // the striker goes to its place
const SHOW_MS = 600; // and the line shows where it will go
const RETRY_MS = 1500;

/**
 * Plays the computer's side of a game. The player's own device works out the
 * shot, shows it being aimed, and sends it to the server like any other.
 */
export const useComputerPlayer = ({ snapshot, active, aim, play }) => {
  const { state, settled } = snapshot;
  const seat = state?.players?.[state.turnSeat];
  const mine = Boolean(active && settled && seat?.kind === "bot" && state.status === "playing" && !state.paused);
  const level = seat?.level || "medium";
  const { gameId, epoch, round, shots } = state || {};
  const live = useRef({});
  live.current = { state, play };
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!mine) return undefined;
    const thinking = thinkAhead(tableOf(live.current.state), level);
    const started = Date.now();
    let alive = true;
    let timer = null;
    const later = (ms, fn) => {
      timer = setTimeout(fn, Math.max(0, ms));
    };
    const tryAgain = () => alive && later(RETRY_MS, () => setAttempt((n) => n + 1));
    thinking.promise.then((shot) => {
      if (!alive || !shot) return;
      const { x, dx, dy, power } = shot;
      later(THINK_MS[level] - (Date.now() - started), () => {
        aim.set({ x, shot: null, by: "other", glide: GLIDE_MS });
        later(GLIDE_MS, () => {
          aim.set({ shot: { dx, dy, power } });
          later(SHOW_MS, async () => {
            const result = await live.current.play(shot);
            // The connection was gone for a moment.
            if (result && !result.ok) tryAgain();
          });
        });
      });
    }, tryAgain);
    return () => {
      alive = false;
      clearTimeout(timer);
      thinking.cancel();
      // Paused while it aimed: the line goes.
      if (aim.get().by === "other") aim.set({ shot: null });
    };
  }, [mine, level, gameId, epoch, round, shots, attempt, aim]);

  return mine;
};
