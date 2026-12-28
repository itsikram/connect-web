import React, { useRef, useSyncExternalStore } from "react";
import { MAX_POWER } from "../lib/poolPhysics";

export const LEAST_POWER = 30; // a shorter pull is taken back

/** Pull along it to draw the cue back, let go to shoot. */
const PowerBar = ({ aim, vertical, disabled, onShoot }) => {
  const now = useSyncExternalStore(aim.subscribe, aim.get);
  const held = useRef(null);
  const power = disabled ? 0 : now.power;
  const part = power / MAX_POWER;

  const read = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const along = vertical ? (event.clientY - rect.top) / (rect.height || 1) : (event.clientX - rect.left) / (rect.width || 1);
    aim.set({ power: Math.round(Math.max(0, Math.min(1, along)) * MAX_POWER) });
  };
  const drop = (event) => {
    if (held.current !== event.pointerId) return;
    held.current = null;
    aim.set({ power: 0 });
  };

  return (
    <div
      className={`pool-power ${vertical ? "is-vertical" : ""} ${disabled ? "is-off" : ""}`}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Shot power. Up and down arrows change it, Enter shoots."
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(part * 100)}
      aria-valuetext={`${Math.round(part * 100)} percent`}
      aria-disabled={disabled}
      data-testid="pool-power"
      onPointerDown={(event) => {
        if (disabled || held.current !== null) return;
        held.current = event.pointerId;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        read(event);
      }}
      onPointerMove={(event) => held.current === event.pointerId && read(event)}
      onPointerUp={(event) => {
        if (held.current !== event.pointerId) return;
        held.current = null;
        if (aim.get().power >= LEAST_POWER) onShoot();
        else aim.set({ power: 0 });
      }}
      onPointerCancel={drop}
      onLostPointerCapture={drop}
    >
      <span className="pool-power__fill" style={vertical ? { height: `${part * 100}%` } : { width: `${part * 100}%` }} />
      <span className="pool-power__text" aria-hidden="true">
        {power ? `${Math.round(part * 100)}%` : "Pull to shoot"}
      </span>
    </div>
  );
};

export default PowerBar;
