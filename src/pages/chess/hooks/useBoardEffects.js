import { useCallback, useEffect, useRef, useState } from "react";
import { TAKEN_MS } from "../lib/boardFeed";

const LAND_MS = 230; // when a sliding piece reaches its square
const SHAKES = { capture: ["tap", 320], checkmate: ["hit", 620] };

/** Sounds, bursts and shakes for what happens on the board, in step with the pieces. */
export const useBoardEffects = (play) => {
  const [effects, setEffects] = useState([]);
  const [shaking, setShaking] = useState(null);
  const timers = useRef(new Set());
  const nextId = useRef(0);

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach((timer) => clearTimeout(timer));
  }, []);

  const later = useCallback((ms, fn) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      fn();
    }, ms);
    timers.current.add(timer);
  }, []);

  const burst = useCallback(
    (kind, square, color) => {
      const id = (nextId.current += 1);
      setEffects((prev) => [...prev.slice(-4), { id, kind, square, color }]);
      later(1000, () => setEffects((prev) => prev.filter((effect) => effect.id !== id)));
    },
    [later],
  );

  const shake = useCallback(
    (kind) => {
      const [name, ms] = SHAKES[kind];
      setShaking(name);
      later(ms, () => setShaking(null));
    },
    [later],
  );

  /** One event of the board feed (see lib/boardFeed.js). */
  const onMoveEvent = useCallback(
    (kind, detail) => {
      switch (kind) {
        case "move":
        case "castle":
          later(LAND_MS - 60, () => play(kind));
          break;
        case "capture":
          later(LAND_MS - 60, () => play("capture"));
          later(LAND_MS, () => {
            burst("capture", detail.square, detail.color === "w" ? "b" : "w");
            shake("capture");
          });
          break;
        case "promote":
          later(LAND_MS - 60, () => play("promote"));
          later(LAND_MS, () => burst("promote", detail.square, detail.color));
          break;
        case "check":
          later(LAND_MS + 120, () => play("check"));
          break;
        case "start":
        case "undo":
        case "offer":
          play(kind);
          break;
        default:
      }
    },
    [burst, later, play, shake],
  );

  const onEnd = useCallback(
    (end, outcome) => {
      if (end?.reason === "checkmate") later(LAND_MS, () => shake("checkmate"));
      later(LAND_MS + TAKEN_MS, () => play(outcome === "won" ? "win" : outcome === "lost" ? "lose" : "draw"));
    },
    [later, play, shake],
  );

  return { effects, shaking, onMoveEvent, onEnd, later };
};
