import React, { memo } from "react";
import { COLORS, FRAME, MARKINGS, POCKETS, POCKET_R, SIZE } from "../lib/art";
import { OUTER } from "../lib/view";

const FAR = SIZE + FRAME; // the frame's outer edge
const LIP = 7; // the dark gap between frame and wood

/** The four sides of the frame, cut at 45 degrees in the corners. */
const SIDES = [
  { id: "top", d: `M${-FRAME} ${-FRAME}H${FAR}L${SIZE} 0H0Z`, from: COLORS.frameLight, to: COLORS.frame, down: true },
  { id: "right", d: `M${FAR} ${-FRAME}V${FAR}L${SIZE} ${SIZE}V0Z`, from: "#48210F", to: COLORS.frame },
  { id: "bottom", d: `M${-FRAME} ${FAR}H${FAR}L${SIZE} ${SIZE}H0Z`, from: COLORS.frame, to: COLORS.frameDark, down: true },
  { id: "left", d: `M${-FRAME} ${-FRAME}V${FAR}L0 ${SIZE}V0Z`, from: COLORS.frameLight, to: "#4E2414" },
];

/** Long, slightly wavy lines: the grain of the wood. */
const GRAIN = Array.from({ length: 22 }, (_, i) => {
  const y = 18 + i * 44 + ((i * 37) % 23);
  const bend = 10 + ((i * 53) % 26);
  return { d: `M0 ${y}C260 ${y - bend} 420 ${y + bend} 640 ${y - bend / 3}S880 ${y + bend} 1000 ${y + 4}`, width: 1.5 + (i % 4) * 1.6 };
});

const shape = (item, index) => {
  const { type, fill, stroke, width, opacity, ...place } = item;
  const Tag = type;
  return <Tag key={index} {...place} fill={fill || "none"} stroke={stroke || "none"} strokeWidth={width || 0} strokeLinecap="round" opacity={opacity} />;
};

const Pocket = ({ x, y }) => (
  <g transform={`translate(${x} ${y})`}>
    <circle r={POCKET_R + 5} fill={COLORS.pocketRim} />
    <circle r={POCKET_R + 5} fill="none" stroke="#fff" strokeOpacity="0.16" strokeWidth="1.5" />
    <circle r={POCKET_R} fill="url(#carrom-pocket)" />
    <g clipPath="url(#carrom-pocket-edge)" stroke={COLORS.net} strokeWidth="2">
      {[-24, -12, 0, 12, 24].map((at) => (
        <path key={at} d={`M${at - 36} -36L${at + 36} 36M${at + 36} -36L${at - 36} 36`} />
      ))}
      {/* The far wall of the hole lies in the shadow of the wood above it. */}
      <circle cy={-POCKET_R * 1.62} r={POCKET_R * 1.75} fill="#000" fillOpacity="0.5" stroke="none" />
    </g>
    <path d={`M${-POCKET_R * 0.86} ${POCKET_R * 0.6}A${POCKET_R * 1.05} ${POCKET_R * 1.05} 0 0 0 ${POCKET_R * 0.86} ${POCKET_R * 0.6}`} fill="none" stroke="#FFE9C4" strokeOpacity="0.42" strokeWidth="2.6" strokeLinecap="round" />
  </g>
);

const Fade = ({ id, dark, x1 = 0, y1 = 0, x2 = 0, y2 = 0 }) => (
  <linearGradient id={id} x1={x1} y1={y1} x2={x2} y2={y2}>
    <stop offset="0" stopColor="#2A1005" stopOpacity={dark} />
    <stop offset="1" stopColor="#2A1005" stopOpacity="0" />
  </linearGradient>
);

/** Frame, wood and markings. Drawn once: nothing on it ever changes. */
const BoardArt = memo(() => (
  <svg viewBox={`${-FRAME} ${-FRAME} ${OUTER} ${OUTER}`} className="carrom-wood" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id="carrom-birch" cx="0.5" cy="0.4" r="0.78">
        <stop offset="0" stopColor="#FBEBC8" />
        <stop offset="0.35" stopColor={COLORS.woodLight} />
        <stop offset="0.72" stopColor={COLORS.wood} />
        <stop offset="1" stopColor={COLORS.woodDark} />
      </radialGradient>
      {SIDES.map(({ id, from, to, down }) => (
        <linearGradient key={id} id={`carrom-side-${id}`} x1="0" y1="0" x2={down ? 0 : 1} y2={down ? 1 : 0}>
          <stop offset="0" stopColor={from} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
      ))}
      <radialGradient id="carrom-pocket" cx="0.5" cy="0.62" r="0.62">
        <stop offset="0" stopColor="#1D2530" />
        <stop offset="0.7" stopColor={COLORS.pocket} />
        <stop offset="1" stopColor="#04060A" />
      </radialGradient>
      <Fade id="carrom-shade-top" dark={0.46} y2={1} />
      <Fade id="carrom-shade-left" dark={0.3} x2={1} />
      <Fade id="carrom-shade-right" dark={0.2} x1={1} />
      <Fade id="carrom-shade-bottom" dark={0.12} y1={1} />
      <clipPath id="carrom-pocket-edge">
        <circle r={POCKET_R} />
      </clipPath>
      <clipPath id="carrom-outline">
        <rect x={-FRAME} y={-FRAME} width={OUTER} height={OUTER} rx="54" />
      </clipPath>
    </defs>

    <g clipPath="url(#carrom-outline)">
      {SIDES.map(({ id, d }) => (
        <path key={id} d={d} fill={`url(#carrom-side-${id})`} stroke="#2A1209" strokeOpacity="0.5" strokeWidth="1.5" />
      ))}
      <rect x={1.5 - FRAME} y={1.5 - FRAME} width={OUTER - 3} height={OUTER - 3} rx="53" fill="none" stroke="#fff" strokeOpacity="0.16" strokeWidth="3" />
    </g>
    <rect x={-LIP * 3} y={-LIP * 3} width={SIZE + LIP * 6} height={SIZE + LIP * 6} rx="20" fill="none" stroke="#E8A877" strokeOpacity="0.28" strokeWidth="2" />
    <rect x={-LIP} y={-LIP} width={SIZE + LIP * 2} height={SIZE + LIP * 2} rx="10" fill={COLORS.frameDark} />

    <rect width={SIZE} height={SIZE} rx="5" fill="url(#carrom-birch)" />
    <g fill="none" stroke="#A8743A" opacity="0.13">
      {GRAIN.map(({ d, width }) => (
        <path key={d} d={d} strokeWidth={width} />
      ))}
    </g>
    <g>{MARKINGS.map(shape)}</g>

    <rect width={SIZE} height="34" fill="url(#carrom-shade-top)" />
    <rect width="24" height={SIZE} fill="url(#carrom-shade-left)" />
    <rect x={SIZE - 18} width="18" height={SIZE} fill="url(#carrom-shade-right)" />
    <rect y={SIZE - 12} width={SIZE} height="12" fill="url(#carrom-shade-bottom)" />
    {POCKETS.map(([x, y]) => (
      <Pocket key={`${x}:${y}`} x={x} y={y} />
    ))}
  </svg>
));

export default BoardArt;
