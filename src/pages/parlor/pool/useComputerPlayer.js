import { useEffect, useRef, useState } from "react";
import { thinkAhead } from "../lib/poolBot";
import { cueStart } from "./geometry";

const THINK_MS = 500; // shooting at once feels unfair
const SHOW_MS = 650; // the cue is seen before it strikes
const PULL_MS = 300;
const RETRY_MS = 1500;

/**
 * The computer's shot: worked out on this device, shown on the cue, then sent
 * like anybody else's. `seat` is null unless it is the computer's turn and the
 * last shot has been seen.
 */
export const useComputerPlayer = ({ seat, level, match, aim, send }) => {
  const live = useRef({});
  live.current = { match, send };
  const [attempt, setAttempt] = useState(0);
  const seq = match.seq;

  useEffect(() => {
    if (seat === null) return undefined;
    const table = live.current.match;
    const thinking = thinkAhead(table, level);
    const started = Date.now();
    let alive = true;
    let timer = null;
    const later = (ms, fn) => {
      timer = setTimeout(fn, Math.max(0, ms));
    };
    const tryAgain = () => alive && later(RETRY_MS, () => setAttempt((n) => n + 1));
    const play = async (move) => {
      const result = await live.current.send(move);
      // The connection was gone for a moment.
      if (result && !result.ok) tryAgain();
    };
    thinking.promise.then((move) => {
      if (!alive || !move) return;
      later(THINK_MS - (Date.now() - started), () => {
        if (move.type !== "shot") {
          play(move);
          return;
        }
        const length = Math.hypot(move.dx, move.dy);
        aim.set({
          by: "bot",
          ux: move.dx / length,
          uy: move.dy / length,
          cue: move.x === undefined ? cueStart(table) : { x: move.x, y: move.y },
          power: 0,
        });
        later(SHOW_MS, () => {
          aim.set({ power: move.power });
          later(PULL_MS, () => play(move));
        });
      });
    }, tryAgain);
    return () => {
      alive = false;
      clearTimeout(timer);
      thinking.cancel();
    };
  }, [seat, level, seq, attempt, aim]);
};
