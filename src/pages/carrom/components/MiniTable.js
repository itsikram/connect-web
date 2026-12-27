import React, { memo } from "react";
import { COLORS, FRAME, PIECES, POCKETS, POCKET_R, SIZE } from "../lib/art";
import { BASE_MAX_X, BASE_MIN_X, BASE_Y, PIECE_R, kindOf } from "../lib/physics";
import { OUTER, viewOf } from "../lib/view";

const LINES = BASE_Y.map((at) => `M${BASE_MIN_X} ${at}H${BASE_MAX_X}M${at} ${BASE_MIN_X}V${BASE_MAX_X}`).join("");

/** A small picture of a game. The pieces are a little larger than life, to be seen at all. */
const MiniTable = memo(({ pieces, flipped }) => (
  <svg viewBox={`${-FRAME} ${-FRAME} ${OUTER} ${OUTER}`} className="carrom-mini" aria-hidden="true" focusable="false">
    <rect x={-FRAME} y={-FRAME} width={OUTER} height={OUTER} rx="110" fill={COLORS.frame} />
    <rect width={SIZE} height={SIZE} rx="20" fill={COLORS.wood} />
    <g stroke={COLORS.ink} strokeOpacity="0.55" strokeWidth="9" strokeLinecap="round" fill="none">
      <path d={LINES} />
      <circle cx={SIZE / 2} cy={SIZE / 2} r="124" />
    </g>
    {POCKETS.map(([x, y]) => (
      <circle key={`${x}:${y}`} cx={x} cy={y} r={POCKET_R + 12} fill={COLORS.pocket} />
    ))}
    {(pieces || []).map((spot, id) => {
      if (!spot) return null;
      const [x, y] = viewOf(flipped, spot[0], spot[1]);
      const tone = PIECES[kindOf(id)];
      return <circle key={id} cx={x} cy={y} r={PIECE_R + 5} fill={tone.face} stroke={tone.edge} strokeWidth="8" />;
    })}
  </svg>
));

export default MiniTable;
