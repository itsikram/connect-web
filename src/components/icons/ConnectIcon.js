import React from "react";
import { GLYPHS } from "./glyphs";

/**
 * One icon of the Connect set as an inline SVG, for places styled through the
 * svg itself. Everywhere else `<i className="fas fa-home" />` shows the same
 * set (assets/css/connect-icons.css). Names: INLINE in scripts/icons/names.js.
 */
const ConnectIcon = ({ name, glyph = GLYPHS[name], size = "1em", ...rest }) => {
  const { b, s, f } = glyph || {};
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {b && <path d={b} fillOpacity="0.2" />}
      {s && <path d={s} fill="none" />}
      {f && <path d={f} stroke="none" />}
    </svg>
  );
};

export default ConnectIcon;
