import { useCallback, useEffect, useRef, useState } from "react";
import { SIZE, TOP_SPEED } from "../lib/physics";
import { shotSound, touchSound } from "../../../utils/gameSounds/heard";

const SAY_MS = 1600;
const RING_MS = 700;
const SHAKE_MS = 300;
const HARD = TOP_SPEED * 0.72; // a touch the whole board feels
const END_AFTER_MS = 450;

/** Heard from where it happens: a little to the left or the right. */
const panOf = (x, flipped) => (x / SIZE - 0.5) * (flipped ? -0.9 : 0.9);

/** Sounds, rings at the pockets and the line over the board, in step with the shot. */
export const useTableEffects = (play) => {
  const [effects, setEffects] = useState([]);
  const [said, setSaid] = useState(null); // { id, text, tone }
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

  const say = useCallback(
    (line) => {
      if (!line) return;
      const id = (nextId.current += 1);
      setSaid({ id, ...line });
      later(SAY_MS, () => setSaid((now) => (now?.id === id ? null : now)));
    },
    [later],
  );

  const ring = useCallback(
    (kind, x, y) => {
      const id = (nextId.current += 1);
      setEffects((prev) => [...prev.slice(-5), { id, kind, x, y }]);
      later(RING_MS, () => setEffects((prev) => prev.filter((effect) => effect.id !== id)));
    },
    [later],
  );

  /** One event of the table feed (see lib/tableFeed.js); `flipped` when seat 1 sits at the bottom. */
  const onTableEvent = useCallback(
    (kind, detail, flipped = false) => {
      const hear = ([name, volume], x = SIZE / 2) => play(name, { volume, pan: panOf(x, flipped) });
      switch (kind) {
        case "shot":
          setSaid(null);
          hear(shotSound("carrom", detail.shot.power), detail.shot.x);
          break;
        case "hit":
        case "wall":
          hear(touchSound("carrom", detail), detail.x);
          if (kind === "hit" && detail.speed > HARD) {
            setShaking("tap");
            later(SHAKE_MS, () => setShaking(null));
          }
          break;
        case "pocket":
          if (detail.kind === "q") play("queen");
          else hear(touchSound("carrom", { type: "pocket", speed: detail.speed }), detail.speed > 0 ? detail.x : undefined);
          if (detail.speed > 0) ring(detail.kind, detail.x, detail.y);
          break;
        case "outcome":
          if (detail.outcome.foul) play("foul");
          else if (detail.outcome.queen === "covered" && detail.outcome.winner === null) play("cover");
          break;
        case "start":
          setSaid(null);
          play("start");
          break;
        case "rematch_offer":
          play("offer");
          break;
        default:
      }
    },
    [later, play, ring],
  );

  const onEnd = useCallback(
    (outcome) => {
      const sound = { won: "win", lost: "lose" }[outcome];
      if (sound) later(END_AFTER_MS, () => play(sound));
    },
    [later, play],
  );

  return { effects, said, shaking, onTableEvent, onEnd, say, later };
};
