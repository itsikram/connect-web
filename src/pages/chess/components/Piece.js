import React, { memo, useRef } from "react";
import { PIECE_COLORS, PIECE_NAMES, PIECE_PARTS } from "../lib/pieces";
import { fileIndex, rankIndex } from "../lib/boardFeed";

/** The two finishes (ivory and slate), shared by every piece on the page. */
export const PieceDefs = () => (
  <svg className="chess-defs" width="0" height="0" aria-hidden="true" focusable="false">
    <defs>
      {Object.entries(PIECE_COLORS).map(([color, tone]) => (
        <linearGradient key={color} id={`chess-tone-${color}`} gradientUnits="userSpaceOnUse" x1="20" y1="8" x2="78" y2="92">
          <stop offset="0" stopColor={tone.top} />
          <stop offset="0.45" stopColor={tone.mid} />
          <stop offset="1" stopColor={tone.bottom} />
        </linearGradient>
      ))}
    </defs>
  </svg>
);

/** One piece as a drawing; the size comes from the element around it. */
export const PieceArt = memo(({ type, color, className = "" }) => {
  const tone = PIECE_COLORS[color] || PIECE_COLORS.w;
  return (
    <svg viewBox="0 0 100 100" className={`chess-art ${className}`} aria-hidden="true" focusable="false">
      {(PIECE_PARTS[type] || []).map((part, index) => {
        switch (part.as) {
          case "line":
            return <path key={index} d={part.d} fill="none" stroke={tone.line} strokeWidth="2.4" strokeLinecap="round" />;
          case "dot":
            return <path key={index} d={part.d} fill={tone.dot} />;
          case "shine":
            return (
              <path key={index} d={part.d} fill="none" stroke={tone.shine} strokeWidth="3.4" strokeLinecap="round" opacity="0.7" />
            );
          default:
            return (
              <path key={index} d={part.d} fill={`url(#chess-tone-${color})`} stroke={tone.edge} strokeWidth="3" strokeLinejoin="round" />
            );
        }
      })}
    </svg>
  );
});

export const pieceName = (type, color) =>
  `${color === "w" ? "white" : "black"} ${String(PIECE_NAMES[type] || "piece").toLowerCase()}`;

/** Column and row of a square as the player sees the board. */
export const placeOf = (square, flipped) => {
  const file = fileIndex(square);
  const rank = rankIndex(square);
  return { x: flipped ? 7 - file : file, y: flipped ? rank : 7 - rank };
};

/**
 * A piece on the board. It keeps its element from move to move, so a new
 * square is a slide; the inner element hops, lands, falls or leaves.
 * `drag` is the finger's place in squares while it is being dragged.
 */
export const BoardPiece = memo(({ piece, flipped, drag, moving, fallen, celebrate, movable }) => {
  const firstSquare = useRef(piece.square);
  const hasMoved = useRef(false);
  if (piece.square !== firstSquare.current) hasMoved.current = true;
  const { x, y } = drag || placeOf(piece.square, flipped);
  const start = placeOf(firstSquare.current, flipped);

  let state = "";
  if (piece.taken) state = "is-taken";
  else if (drag) state = "is-dragging";
  else if (fallen) state = "is-fallen";
  else if (celebrate) state = "is-celebrating";
  else if (moving && hasMoved.current) state = piece.type === "n" ? "is-hopping" : "is-landing";
  else if (!hasMoved.current) state = "is-entering";

  return (
    <div
      className={`chess-piece ${drag ? "is-held" : ""} ${moving ? "is-last" : ""} ${piece.taken ? "is-leaving" : ""}`}
      style={{ transform: `translate(${x * 100}%, ${y * 100}%)` }}
      data-square={piece.taken ? undefined : piece.square}
      data-piece={`${piece.color}${piece.type}`}
      data-movable={movable || undefined}
    >
      <div
        key={hasMoved.current ? piece.square : "start"}
        className={`chess-piece__body ${state}`}
        style={state === "is-entering" ? { animationDelay: `${(start.x + (7 - start.y)) * 22}ms` } : undefined}
      >
        <PieceArt type={piece.type} color={piece.color} />
      </div>
    </div>
  );
});
