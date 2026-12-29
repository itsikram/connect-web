import React, { memo, useMemo, useRef, useSyncExternalStore } from "react";
import { BASE_MAX_X, BASE_MIN_X, BASE_Y, PIECE_R, SIZE, STRIKER_R } from "../lib/physics";

const STEP = 8;
const BIG_STEP = 60;
const KEYS = { ArrowLeft: -STEP, ArrowDown: -STEP, ArrowRight: STEP, ArrowUp: STEP, PageDown: -BIG_STEP, PageUp: BIG_STEP };
const LENGTH = BASE_MAX_X - BASE_MIN_X;
const part = (x) => `${((x - BASE_MIN_X) / LENGTH) * 100}%`;

/** Stretches of the line where a piece is in the way, as seen from the bottom. */
const takenOn = (pieces, seat, flipped) => {
  const reach = PIECE_R + STRIKER_R;
  return pieces.flatMap((spot) => {
    const away = spot ? Math.abs(spot[1] - BASE_Y[seat]) : reach;
    if (away >= reach) return [];
    const half = Math.sqrt(reach * reach - away * away);
    const x = flipped ? SIZE - spot[0] : spot[0];
    const from = Math.max(BASE_MIN_X, x - half);
    const to = Math.min(BASE_MAX_X, x + half);
    return to > from ? [{ from, to }] : [];
  });
};

/**
 * The player's line with the striker on it. Left is always left, also for the
 * player whose board is turned round.
 */
const StrikerSlider = memo(({ aim, pieces, flipped, active, onMove, onStep, onPlaced }) => {
  const { seat, x } = useSyncExternalStore(aim.subscribe, aim.get);
  // While somebody else plays the knob stays where this player left it.
  const shown = useRef(SIZE / 2);
  if (active) shown.current = flipped ? SIZE - x : x;
  const taken = useMemo(() => (active ? takenOn(pieces, seat, flipped) : []), [active, pieces, seat, flipped]);

  // Put down somewhere else: that is heard.
  const lifted = useRef(null);
  const lift = () => {
    lifted.current = x;
  };
  const putDown = () => {
    if (lifted.current !== null && lifted.current !== aim.get().x) onPlaced?.();
    lifted.current = null;
  };

  const onKeyDown = (event) => {
    const by = KEYS[event.key];
    if (by === undefined) return;
    event.preventDefault();
    onStep(flipped ? -by : by);
  };

  return (
    <div className={`carrom-slider ${active ? "is-active" : ""}`}>
      <span className="carrom-slider__line" aria-hidden="true">
        {taken.map(({ from, to }) => (
          <span key={from} style={{ left: part(from), right: `${100 - parseFloat(part(to))}%` }} />
        ))}
      </span>
      <input
        type="range"
        min={BASE_MIN_X}
        max={BASE_MAX_X}
        step={1}
        value={shown.current}
        disabled={!active}
        onChange={(event) => {
          const wanted = Number(event.target.value);
          onMove(flipped ? SIZE - wanted : wanted);
        }}
        onPointerDown={lift}
        onPointerUp={putDown}
        onPointerCancel={putDown}
        onKeyDown={onKeyDown}
        aria-label="Place of the striker"
        aria-valuetext={`${Math.round(((shown.current - BASE_MIN_X) / LENGTH) * 100)}% from the left`}
        data-testid="carrom-slider"
      />
    </div>
  );
});

export default StrikerSlider;
