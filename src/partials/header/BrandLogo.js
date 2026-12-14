import React, { useId } from "react";
import "./BrandLogo.css";

// The two links of the Connect symbol, drawn outwards from the main node.
const LINK_UP = "M33.5 58.8 L66.5 32.8";
const LINK_DOWN = "M33.5 58.8 L58 75.4";

/**
 * The animated Connect logo for the header.
 *
 * Drawn as SVG so it stays sharp at header size, where the lettering inside
 * logo.png is too small to read. The name sits beside the symbol instead, and
 * hides itself where the header has no room for it (see BrandLogo.css).
 */
const BrandLogo = ({ wordmark = true }) => {
  // useId returns colons, which are not valid inside url(#...).
  const uid = useId().replace(/:/g, "");
  const bg = `brand-bg-${uid}`;
  const shine = `brand-shine-${uid}`;
  const clip = `brand-clip-${uid}`;

  return (
    <span className="brand-logo">
      <svg
        className="brand-logo-mark"
        viewBox="0 0 100 100"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id={bg} x1="0.1" y1="0" x2="0.85" y2="1">
            <stop offset="0" stopColor="#12c8ff" />
            <stop offset="0.5" stopColor="#0a84ff" />
            <stop offset="1" stopColor="#1238e0" />
          </linearGradient>
          <linearGradient id={shine} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.45" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <clipPath id={clip}>
            <circle cx="50" cy="50" r="49" />
          </clipPath>
        </defs>

        <circle cx="50" cy="50" r="49" fill={`url(#${bg})`} />
        <g clipPath={`url(#${clip})`}>
          <g transform="rotate(20 50 50)">
            <rect
              className="brand-logo-shine"
              x="-45"
              y="-20"
              width="36"
              height="140"
              fill={`url(#${shine})`}
            />
          </g>
        </g>

        <g className="brand-logo-links">
          <path d={LINK_UP} pathLength="1" />
          <path d={LINK_DOWN} pathLength="1" />
        </g>
        <circle className="brand-logo-ripple" cx="66.5" cy="32.8" r="12" />
        <circle className="brand-logo-node" cx="33.5" cy="58.8" r="12.5" />
        <circle
          className="brand-logo-node brand-logo-node-far"
          cx="66.5"
          cy="32.8"
          r="12"
        />
        {/* A signal leaving the main node and arriving at the other one. */}
        <circle className="brand-logo-signal" cx="33.5" cy="58.8" r="4.6" />
      </svg>
      {wordmark && <span className="brand-logo-word">Connect</span>}
    </span>
  );
};

export default BrandLogo;
