import React, { useMemo } from "react";

const COLORS = ["#12c8ea", "#58d8f0", "#f5b81f", "#f6f1e4", "#34d399", "#f0616d"];

/** Paper falling over the winner's card. */
const Confetti = ({ count = 110 }) => {
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: `${Math.random() * 100}%`,
        width: 5 + Math.random() * 6,
        height: 8 + Math.random() * 8,
        background: COLORS[i % COLORS.length],
        borderRadius: i % 5 === 0 ? "50%" : 2,
        animationDelay: `${(Math.random() * 1.4).toFixed(2)}s`,
        animationDuration: `${(2.4 + Math.random() * 2).toFixed(2)}s`,
        "--sway": `${Math.round((Math.random() - 0.5) * 160)}px`,
        "--spin": `${Math.round((Math.random() - 0.5) * 1400)}deg`,
      })),
    [count],
  );
  return (
    <div className="chess-confetti" aria-hidden="true">
      {bits.map((style, i) => (
        <span key={i} style={style} />
      ))}
    </div>
  );
};

export default Confetti;
