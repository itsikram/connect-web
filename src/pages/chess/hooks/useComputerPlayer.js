import { useEffect, useRef, useState } from "react";
import { positionsOf } from "../lib/boardFeed";
import { createThinker } from "../lib/thinker";

const MIN_THINK_MS = { easy: 550, medium: 700, hard: 850 }; // answering at once feels unfair

/**
 * Plays the computer's side of a game. The player's own device works out the
 * move and sends it to the server, which checks it like any other.
 */
export const useComputerPlayer = ({ state, active, play }) => {
  const thinkerRef = useRef(null);
  const playRef = useRef(play);
  playRef.current = play;
  const [attempt, setAttempt] = useState(0);

  useEffect(
    () => () => {
      thinkerRef.current?.dispose();
      thinkerRef.current = null;
    },
    [],
  );

  const seat = state?.players?.[state.turnSeat];
  const mine = Boolean(active && seat?.kind === "bot" && state.status === "playing" && !state.paused);
  const level = seat?.level || "medium";
  const { gameId, epoch, round, ply, fen } = state || {};
  const movesRef = useRef([]);
  movesRef.current = state?.moves || [];

  useEffect(() => {
    if (!mine) return undefined;
    if (!thinkerRef.current) thinkerRef.current = createThinker();
    const thinker = thinkerRef.current;
    let alive = true;
    let timer = null;
    const started = Date.now();
    const seen = positionsOf(movesRef.current).map((position) => position.fen);
    thinker.think({ fen, level, seen }).then((move) => {
      if (!alive || !move) return;
      timer = setTimeout(async () => {
        const result = await playRef.current(move);
        // The connection was gone for a moment: try again.
        if (alive && result && !result.ok) timer = setTimeout(() => alive && setAttempt((n) => n + 1), 1500);
      }, Math.max(0, (MIN_THINK_MS[level] || 700) - (Date.now() - started)));
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      thinker.cancel();
    };
  }, [mine, level, gameId, epoch, round, ply, fen, attempt]);

  return mine;
};
