// Where the tip meets the white: a button showing the choice, and a big ball to
// set it on.
import React, { useRef, useState, useSyncExternalStore } from "react";

const STEP = 20;

const describe = (top, side) => {
  const parts = [];
  if (top) parts.push(`${Math.abs(top)} percent ${top > 0 ? "top" : "back"} spin`);
  if (side) parts.push(`${Math.abs(side)} percent ${side > 0 ? "right" : "left"} spin`);
  return parts.join(", ") || "No spin";
};

/** Kept inside the ball: full top and full side together would miscue. */
const within = (side, top) => {
  const length = Math.max(1, Math.hypot(side, top) / 100);
  return { side: Math.round(side / length), top: Math.round(top / length) };
};

const Dot = ({ top, side }) => <span className="pool-spin__dot" style={{ left: `${50 + side * 0.36}%`, top: `${50 - top * 0.36}%` }} />;

const SpinPad = ({ aim, disabled }) => {
  const { top, side } = useSyncExternalStore(aim.subscribe, aim.get);
  const [open, setOpen] = useState(false);
  const held = useRef(null);

  const read = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / (rect.width || 1) - 0.5;
    const y = (event.clientY - rect.top) / (rect.height || 1) - 0.5;
    aim.set(within(x / 0.0036, -y / 0.0036));
  };
  const onKeyDown = (event) => {
    const moves = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] };
    if (event.key === "Escape" || event.key === "Enter") setOpen(false);
    else if (moves[event.key]) aim.set(within(side + moves[event.key][0], top + moves[event.key][1]));
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className="pool-spin">
      <button
        type="button"
        className="pool-spin__button"
        disabled={disabled}
        aria-expanded={open && !disabled}
        aria-label={`Spin: ${describe(top, side)}`}
        title="Spin"
        onClick={() => setOpen((was) => !was)}
      >
        <Dot top={top} side={side} />
      </button>
      {open && !disabled && (
        <div className="pool-spin__panel">
          <div
            className="pool-spin__ball"
            role="application"
            aria-label={`Spin pad, ${describe(top, side)}. Arrow keys move the tip.`}
            tabIndex={0}
            data-testid="pool-spin-pad"
            onPointerDown={(event) => {
              held.current = event.pointerId;
              event.currentTarget.setPointerCapture?.(event.pointerId);
              read(event);
            }}
            onPointerMove={(event) => held.current === event.pointerId && read(event)}
            onPointerUp={() => (held.current = null)}
            onPointerCancel={() => (held.current = null)}
            onKeyDown={onKeyDown}
          >
            <Dot top={top} side={side} />
          </div>
          <button type="button" className="parlor-btn" onClick={() => aim.set({ top: 0, side: 0 })}>
            No spin
          </button>
          <button type="button" className="parlor-btn parlor-btn--main" onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      )}
    </div>
  );
};

export default SpinPad;
