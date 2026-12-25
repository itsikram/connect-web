import React, { memo } from "react";
import { placeOf } from "./Piece";

const SHARDS = 10;

/** Short bursts on a square: a capture, a promotion, a check. */
const BoardEffects = memo(({ effects, flipped }) => (
  <div className="chess-effects" aria-hidden="true">
    {effects.map(({ id, kind, square, color }) => {
      const { x, y } = placeOf(square, flipped);
      return (
        <div
          key={id}
          className={`chess-effect chess-effect--${kind} ${color ? `chess-effect--${color}` : ""}`}
          style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%` }}
        >
          <span className="chess-effect__ring" />
          {kind !== "check" &&
            Array.from({ length: SHARDS }, (_, i) => {
              const angle = (i / SHARDS) * Math.PI * 2 + 0.3;
              const far = 70 + (i % 3) * 26;
              return (
                <span
                  key={i}
                  className="chess-effect__bit"
                  style={{ "--dx": `${Math.cos(angle) * far}%`, "--dy": `${Math.sin(angle) * far}%`, "--turn": `${(i % 2 ? 1 : -1) * (90 + i * 24)}deg` }}
                />
              );
            })}
        </div>
      );
    })}
  </div>
));

export default BoardEffects;
