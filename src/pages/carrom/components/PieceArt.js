import React, { memo } from "react";
import { PIECES, RINGS } from "../lib/art";

/** The finishes of the pieces, shared by everything drawn on the page. */
export const PieceDefs = () => (
  <svg className="chess-defs" width="0" height="0" aria-hidden="true" focusable="false">
    <defs>
      {Object.entries(PIECES).map(([kind, tone]) => (
        <radialGradient key={kind} id={`carrom-tone-${kind}`} cx="0.36" cy="0.28" r="0.95">
          <stop offset="0" stopColor={tone.light} />
          <stop offset="0.5" stopColor={tone.face} />
          <stop offset="1" stopColor={tone.edge} />
        </radialGradient>
      ))}
      <linearGradient id="carrom-gloss" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.62" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
      <radialGradient id="carrom-shadow">
        <stop offset="0.62" stopColor="#1c0d03" stopOpacity="0.5" />
        <stop offset="1" stopColor="#1c0d03" stopOpacity="0" />
      </radialGradient>
    </defs>
  </svg>
);

/** One piece: 'w' | 'b' | 'q', or 's' for the striker. The size comes from the element around it. */
export const PieceArt = memo(({ kind, flat = false, className = "" }) => {
  const tone = PIECES[kind];
  return (
    <svg viewBox="0 0 100 100" className={`carrom-art ${className}`} aria-hidden="true" focusable="false">
      {!flat && <ellipse cx="55" cy="63" rx="59" ry="57" fill="url(#carrom-shadow)" />}
      <circle cx="50" cy="50" r="50" fill={tone.edge} />
      <circle cx="50" cy="49" r="45.5" fill={`url(#carrom-tone-${kind})`} />
      {RINGS.map((part) => (
        <circle key={part} cx="50" cy="49" r={45.5 * part} fill="none" stroke={tone.ring} strokeWidth="2.8" opacity="0.72" />
      ))}
      <ellipse cx="41" cy="25" rx="24" ry="13" fill="url(#carrom-gloss)" transform="rotate(-22 41 25)" opacity={kind === "b" ? 0.6 : 0.9} />
    </svg>
  );
});
