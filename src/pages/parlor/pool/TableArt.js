// The table itself: wood, cushions exactly where the balls bounce, pockets and
// cloth, all drawn in table units. Never changes while a game is played.
import React, { memo } from "react";
import { CUSHIONS, H, HEAD_X, POCKETS, W } from "../lib/poolPhysics";
import { MARGIN, tableTransform, viewBoxOf } from "./geometry";

const near = (a, b) => Math.abs(a - b) < 0.5;

// Each of the six rails with the two jaw faces that start where it ends.
const RAILS = CUSHIONS.slice(0, 6).map((rail) => {
  const jawFrom = (x, y) => CUSHIONS.slice(6).find((jaw) => near(jaw.ax, x) && near(jaw.ay, y));
  const a = jawFrom(rail.ax, rail.ay);
  const b = jawFrom(rail.bx, rail.by);
  return `${a.bx},${a.by} ${rail.ax},${rail.ay} ${rail.bx},${rail.by} ${b.bx},${b.by}`;
});

// The sights along the wood, at the eighths of the long side and quarters of the short one.
const SIGHTS = [1, 2, 3, 5, 6, 7]
  .flatMap((i) => [
    [(W * i) / 8, -68],
    [(W * i) / 8, H + 68],
  ])
  .concat(
    [1, 2, 3].flatMap((i) => [
      [-68, (H * i) / 4],
      [W + 68, (H * i) / 4],
    ]),
  );

const TableArt = memo(({ portrait }) => {
  const box = viewBoxOf(portrait);
  return (
    <svg className="pool-art" viewBox={`0 0 ${box.width} ${box.height}`} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="pool-wood" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8a5530" />
          <stop offset="0.5" stopColor="#5d361c" />
          <stop offset="1" stopColor="#7a4826" />
        </linearGradient>
        <radialGradient id="pool-cloth" cx="0.5" cy="0.5" r="0.65">
          <stop offset="0" stopColor="#1596a8" />
          <stop offset="1" stopColor="#0a6274" />
        </radialGradient>
      </defs>
      <g transform={tableTransform(portrait)}>
        <rect x={-MARGIN} y={-MARGIN} width={W + 2 * MARGIN} height={H + 2 * MARGIN} rx="78" fill="url(#pool-wood)" />
        <rect x="-50" y="-50" width={W + 100} height={H + 100} rx="30" fill="url(#pool-cloth)" />
        {POCKETS.map((pocket, i) => (
          <g key={i}>
            <circle cx={pocket.x} cy={pocket.y} r={pocket.r + 12} fill="#2a1a0e" />
            <circle cx={pocket.x} cy={pocket.y} r={pocket.r + 2} fill="#05090d" />
          </g>
        ))}
        {RAILS.map((points) => (
          <polygon key={points} points={points} fill="#0d7688" stroke="#35b3c4" strokeWidth="3" strokeLinejoin="round" />
        ))}
        <line x1={HEAD_X} y1="4" x2={HEAD_X} y2={H - 4} stroke="#fff" strokeOpacity="0.2" strokeWidth="4" />
        <circle cx={1500} cy={H / 2} r="7" fill="#fff" fillOpacity="0.35" />
        {SIGHTS.map(([x, y]) => (
          <circle key={`${x},${y}`} cx={x} cy={y} r="9" fill="#f3e2bd" fillOpacity="0.85" />
        ))}
      </g>
    </svg>
  );
});

export default TableArt;
