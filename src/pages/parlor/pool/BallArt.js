import React from "react";

const COLOURS = ["#f4bc18", "#1d63d6", "#d8262f", "#6d32a8", "#ef7411", "#13864a", "#8d1f2c"];
export const colourOf = (id) => (id === 0 ? "#f8f5ea" : id === 8 ? "#141a22" : COLOURS[(id - 1) % 8]);

const BAND = "M-20.7 -14H20.7A25 25 0 0 1 20.7 14H-20.7A25 25 0 0 1 -20.7 -14Z";

/** One ball around (0, 0); `upright` turns its number back on a turned table. */
export const BallArt = ({ id, upright }) => (
  <>
    <ellipse cx="4" cy="6" rx="25" ry="24" fill="#000" opacity="0.28" />
    <circle r="25" fill={id > 8 ? "#f8f5ea" : colourOf(id)} />
    <g transform={upright ? "rotate(90)" : undefined}>
      {id > 8 && <path d={BAND} fill={colourOf(id)} />}
      {id > 0 && (
        <>
          <circle r="12" fill="#fbf9f2" />
          <text className="pool-number" y="6.5" textAnchor="middle">
            {id}
          </text>
        </>
      )}
      <ellipse cx="-9" cy="-12" rx="9" ry="6" fill="#fff" opacity="0.45" />
    </g>
  </>
);
