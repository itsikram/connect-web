// The sixteen balls. React draws them once; from then on only their places are
// written, so a rolling or dragged ball never re-renders anything.
import React, { memo, useLayoutEffect, useRef } from "react";
import { BALLS, placeAt } from "../lib/poolPhysics";
import { BallArt } from "./BallArt";

const SINK_MS = 180;

const Balls = memo(({ balls, playing, aim, holding, mine, portrait }) => {
  const rootRef = useRef(null);

  useLayoutEffect(() => {
    const bodies = rootRef.current.children;
    const put = (id, spot, sunk = 0) => {
      const body = bodies[id];
      body.style.display = spot && sunk < 1 ? "" : "none";
      body.style.opacity = sunk ? String(1 - sunk) : "";
      if (spot) body.setAttribute("transform", `translate(${spot.x} ${spot.y})${sunk ? ` scale(${1 - sunk * 0.4})` : ""}`);
    };
    const restAt = (spots) => {
      for (let id = 0; id < BALLS; id += 1) put(id, spots[id] && { x: spots[id][0], y: spots[id][1] });
    };

    if (playing) {
      const { sim, event, startedAt } = playing;
      restAt(event.from);
      const fell = {};
      sim.events.forEach((one) => {
        if (one.type === "pocket") fell[one.a] = one.t;
      });
      let frame = 0;
      let began = null; // the frames' own clock is steadier than Date.now()
      const step = (stamp) => {
        if (began === null) began = stamp - (Date.now() - startedAt);
        const t = stamp - began;
        Object.keys(sim.tracks).forEach((id) => {
          const sunk = fell[id] !== undefined && t > fell[id] ? Math.min(1, (t - fell[id]) / SINK_MS) : 0;
          put(Number(id), placeAt(sim.tracks[id], t), sunk);
        });
        if (t < sim.duration + SINK_MS) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
      return () => cancelAnimationFrame(frame);
    }

    restAt(balls);
    if (!holding) return undefined;
    // The cue ball is in hand: it follows the player who is placing it.
    const follow = () => {
      const { cue, by } = aim.get();
      if (cue && (mine || by === "them")) put(0, cue);
    };
    follow();
    return aim.subscribe(follow);
  }, [balls, playing, aim, holding, mine]);

  return (
    <g ref={rootRef}>
      {Array.from({ length: BALLS }, (_, id) => (
        <g key={id} data-ball={id}>
          <BallArt id={id} upright={portrait} />
        </g>
      ))}
    </g>
  );
});

export default Balls;
