// The cue stick, the aim line and the ghost ball. The only part that is drawn
// again while a finger moves.
import React, { memo, useSyncExternalStore } from "react";
import { MAX_POWER, R, aimLine } from "../lib/poolPhysics";
import { mayHit } from "../lib/pool";
import { wholeAim } from "./geometry";

const PULL = 190; // how far the cue is drawn back at full power

const Cue = ({ x, y, ux, uy, power, striking }) => (
  <g transform={`translate(${x} ${y}) rotate(${(Math.atan2(uy, ux) * 180) / Math.PI})`}>
    <g className={striking ? "pool-cue is-striking" : "pool-cue"} data-testid="pool-cue">
      <g transform={`translate(${-(R + 10 + (power / MAX_POWER) * PULL)} 0)`}>
        <path d="M0 -6L-520 -9V9L0 6Z" fill="#e8c58a" />
        <path d="M-520 -9L-840 -13V13L-520 9Z" fill="#4a2410" />
        <path d="M-640 -11V11M-600 -10.5V10.5" stroke="#f3e2bd" strokeWidth="6" />
        <rect x="-18" y="-6.5" width="12" height="13" fill="#f8f5ea" />
        <rect x="-6" y="-6" width="6" height="12" rx="2" fill="#2f7fc4" />
      </g>
    </g>
  </g>
);

const Line = ({ x1, y1, x2, y2, className = "" }) => (
  <g className={`pool-line ${className}`}>
    <line className="pool-line__edge" x1={x1} y1={y1} x2={x2} y2={y2} />
    <line x1={x1} y1={y1} x2={x2} y2={y2} />
  </g>
);

const AimLayer = memo(({ aim, balls, need, inHand, mine, playing }) => {
  const now = useSyncExternalStore(aim.subscribe, aim.get);
  if (playing) {
    const { from, shot } = playing.event;
    const length = Math.hypot(shot.dx, shot.dy) || 1;
    return (
      <Cue key={playing.id} x={from[0][0]} y={from[0][1]} ux={shot.dx / length} uy={shot.dy / length} power={shot.power} striking />
    );
  }
  if (!balls[0] && !inHand) return null;
  if (!mine && now.by === "me") return null;
  const cue = inHand && now.cue ? now.cue : balls[0] && { x: balls[0][0], y: balls[0][1] };
  if (!cue) return null;

  const meet = aimLine(balls, { ...wholeAim(now.ux, now.uy), top: now.top, x: cue.x, y: cue.y });
  const target = meet.ball === null ? null : balls[meet.ball];
  const wrong = meet.ball !== null && !mayHit(need, meet.ball);
  const own = now.by === "me";
  const reach = Math.hypot(meet.x - cue.x, meet.y - cue.y);
  return (
    <g className={`pool-aim is-${now.by}`} data-testid="pool-aim" data-target={meet.ball ?? ""}>
      {reach > R * 2 && <Line x1={cue.x + now.ux * R * 1.6} y1={cue.y + now.uy * R * 1.6} x2={meet.x} y2={meet.y} />}
      {own && (
        <>
          <circle className={`pool-ghost ${wrong ? "is-wrong" : ""}`} data-testid="pool-ghost" cx={meet.x} cy={meet.y} r={R} />
          {wrong && <path className="pool-cross" d={`M${meet.x - 14} ${meet.y - 14}l28 28m0 -28l-28 28`} />}
          {target && !wrong && (
            <Line className="is-object" x1={target[0]} y1={target[1]} x2={target[0] + meet.object.x * 200} y2={target[1] + meet.object.y * 200} />
          )}
          {meet.pocket === null && !wrong && (
            <Line className="is-faint" x1={meet.x} y1={meet.y} x2={meet.x + meet.cue.x * 140} y2={meet.y + meet.cue.y * 140} />
          )}
        </>
      )}
      {inHand && <circle className="pool-hand" cx={cue.x} cy={cue.y} r={R * 2.1} />}
      <Cue x={cue.x} y={cue.y} ux={now.ux} uy={now.uy} power={now.power} />
    </g>
  );
});

export default AimLayer;
