import React from "react";
import { COLORS } from "../lib/art";
import { PieceArt } from "./PieceArt";

// Places in a strip of 1000 by 230, sizes in the same units.
const SCENE = [
  { kind: "b", x: 337, y: 60 },
  { kind: "w", x: 403, y: 60 },
  { kind: "w", x: 304, y: 116 },
  { kind: "q", x: 370, y: 116 },
  { kind: "b", x: 436, y: 116 },
  { kind: "w", x: 337, y: 172 },
  { kind: "b", x: 403, y: 172 },
  { kind: "b", x: 92, y: 66 },
  { kind: "w", x: 176, y: 158 },
  { kind: "w", x: 826, y: 98 },
];
const PIECE = 64;
const STRIKER = 82;
const at = ({ x, y }, size) => ({ left: `${(x - size / 2) / 10}%`, top: `${((y - size / 2) / 230) * 100}%`, width: `${size / 10}%` });

/** The strip over the menu: a corner of the board, a moment before the shot. */
const Hero = () => (
  <section className="carrom-hero" aria-hidden="true">
    <svg viewBox="0 0 1000 230" preserveAspectRatio="none" focusable="false">
      <g fill="none" stroke={COLORS.ink} strokeOpacity="0.75">
        <circle cx="370" cy="116" r="150" strokeWidth="6" />
        <circle cx="370" cy="116" r="138" stroke={COLORS.red} strokeWidth="3" />
      </g>
      <circle cx="950" cy="32" r="64" fill={COLORS.pocketRim} />
      <circle cx="950" cy="32" r="56" fill={COLORS.pocket} />
      <path className="carrom-hero__aim" d="M682 164L766 125" />
      <path className="carrom-hero__aim is-far" d="M868 74L894 60" />
    </svg>
    {SCENE.map((piece, index) => (
      <span key={index} className="carrom-hero__piece" style={{ ...at(piece, PIECE), animationDelay: `${index * 45}ms` }}>
        <PieceArt kind={piece.kind} />
      </span>
    ))}
    <span className="carrom-hero__piece is-striker" style={at({ x: 626, y: 184 }, STRIKER)}>
      <PieceArt kind="s" />
    </span>
  </section>
);

export default Hero;
