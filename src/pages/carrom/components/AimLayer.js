import React, { memo, useSyncExternalStore } from "react";
import { BASE_Y, MAX_POWER, SIZE, STRIKER_R, aimLine } from "../lib/physics";
import { percent, viewOf, wayOf } from "../lib/view";

const RING_R = STRIKER_R + 15;
const RING_LENGTH = 2 * Math.PI * RING_R;
const NUMBER_AWAY = 82; // behind the striker, out of the line

const toneOf = (part) => (part < 0.45 ? "low" : part < 0.78 ? "middle" : "high");

/** A line with dots, readable on light wood and on dark pieces. */
const Dots = ({ from, to, className = "" }) => (
  <g className={`carrom-dots ${className}`}>
    <line className="carrom-dots__edge" x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} />
    <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} />
  </g>
);

const Arrow = ({ x, y, dx, dy, length }) => {
  const tip = [x + dx * length, y + dy * length];
  const back = [tip[0] - dx * 22, tip[1] - dy * 22];
  const d = `M${x} ${y}L${back[0]} ${back[1]}M${back[0] - dy * 13} ${back[1] + dx * 13}L${tip[0]} ${tip[1]}L${back[0] + dy * 13} ${back[1] - dx * 13}Z`;
  return (
    <g className="carrom-arrow">
      <path className="carrom-arrow__edge" d={d} />
      <path d={d} />
    </g>
  );
};

/**
 * Where a shot would go: a dotted line to the first thing the striker meets
 * and, for the player's own shot, the striker there and the way that piece
 * will take. The only part drawn again while a finger moves.
 */
const AimLayer = memo(({ aim, pieces, flipped }) => {
  const { seat, x, shot, by } = useSyncExternalStore(aim.subscribe, aim.get);
  if (!shot) return null;
  const mine = by !== "other";
  const [sx, sy] = viewOf(flipped, x, BASE_Y[seat]);
  const long = Math.hypot(shot.dx, shot.dy) || 1;
  const [ux, uy] = wayOf(flipped, shot.dx / long, shot.dy / long);
  const meet = aimLine(pieces, seat, { x, ...shot });
  const [mx, my] = viewOf(flipped, meet.x, meet.y);
  const [nx, ny] = wayOf(flipped, meet.nx, meet.ny);
  const run = Math.hypot(mx - sx, my - sy);
  const part = shot.power / MAX_POWER;
  const tone = toneOf(part);
  const hit = meet.hit !== null && pieces[meet.hit];
  const [px, py] = hit ? viewOf(flipped, hit[0], hit[1]) : [0, 0];
  const full = Math.max(0, ux * nx + uy * ny); // 1: hit in the middle, 0: only touched
  const behind = sy > SIZE / 2 ? NUMBER_AWAY : -NUMBER_AWAY;

  return (
    <div className={`carrom-aim is-${tone}`} data-testid="carrom-aim" aria-hidden="true">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} focusable="false">
        {run > RING_R + STRIKER_R && <Dots from={[sx + ux * (RING_R + 12), sy + uy * (RING_R + 12)]} to={[mx - ux * STRIKER_R, my - uy * STRIKER_R]} />}
        {mine && (
          <>
            <circle className="carrom-ghost" cx={mx} cy={my} r={STRIKER_R} />
            {hit ? (
              <Arrow x={px} y={py} dx={nx} dy={ny} length={52 + 78 * full} />
            ) : (
              <Dots className="is-faint" from={[mx + nx * (STRIKER_R + 10), my + ny * (STRIKER_R + 10)]} to={[mx + nx * 150, my + ny * 150]} />
            )}
          </>
        )}
        <circle className="carrom-power__track" cx={sx} cy={sy} r={RING_R} />
        <circle
          className="carrom-power__fill"
          cx={sx}
          cy={sy}
          r={RING_R}
          strokeDasharray={`${RING_LENGTH * part} ${RING_LENGTH}`}
          transform={`rotate(-90 ${sx} ${sy})`}
        />
      </svg>
      <span className="carrom-power" style={{ left: percent(sx), top: percent(sy + behind) }}>
        {Math.round(part * 100)}%
      </span>
    </div>
  );
});

export default AimLayer;
