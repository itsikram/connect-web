import React, { memo, useEffect, useRef } from "react";
import { MAX_POWER, wholeAim } from "../lib/physics";
import { OUTER, percent, viewOf, wayOf } from "../lib/view";
import AimLayer from "./AimLayer";
import BoardArt from "./BoardArt";
import Pieces from "./Pieces";

const FULL_PULL = 420; // board units: a pull this long is full power
const LEAST = 0.06; // a shorter pull is no shot
const KEY_POWER = { first: 500, least: 100, step: 50, fast: 150 };
const KEY_TURN = { step: Math.PI / 180, fast: (5 * Math.PI) / 180, most: (86 * Math.PI) / 180 };
const PLACE_STEP = 8;

/** The shot a pull stands for: the other way, harder the longer it is. Null: too short. */
const shotOfPull = (seat, flipped, pullX, pullY) => {
  const part = Math.min(1, Math.hypot(pullX, pullY) / FULL_PULL);
  if (part < LEAST) return null;
  return { ...wholeAim(seat, ...wayOf(flipped, -pullX, -pullY)), power: Math.round(part * MAX_POWER) };
};

/** Rings at a pocket something fell into. */
const PocketRings = memo(({ effects, flipped }) => (
  <div className="carrom-rings" aria-hidden="true">
    {effects.map(({ id, kind, x, y }) => {
      const [left, top] = viewOf(flipped, x, y);
      return (
        <span key={id} className={`carrom-ring is-${kind}`} style={{ left: percent(left), top: percent(top) }}>
          <span />
          <span />
        </span>
      );
    })}
  </div>
));

/**
 * The table: pull back anywhere on it and let go to shoot. `canShoot` says
 * whether this player may, `waiting` whether the striker stands on a line.
 */
const Table = ({ snapshot, flipped, canShoot, waiting, aim, onStep, onShoot, onSkip, effects, said, shaking, label, children }) => {
  const { pieces, playing, returning } = snapshot;
  const boardRef = useRef(null);
  const press = useRef(null); // { id, x, y }: where the pull began, on the screen

  // It is no longer this player's turn, or the game stopped: nothing stays aimed.
  useEffect(() => {
    if (canShoot) return;
    press.current = null;
    if (aim.get().by !== "other") aim.set({ shot: null });
  }, [canShoot, aim]);

  const shoot = () => {
    const { x, shot } = aim.get();
    if (!shot) return;
    aim.set({ shot: null });
    onShoot({ x, ...shot });
  };

  // ------------------------------------------------------------- pointer

  const onPointerDown = (event) => {
    if (playing?.replay) {
      onSkip();
      return;
    }
    if (!canShoot || press.current || (event.pointerType === "mouse" && event.button !== 0)) return;
    press.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    aim.set({ shot: null, by: "hand" });
    try {
      boardRef.current.setPointerCapture?.(event.pointerId);
    } catch (_e) {}
  };

  const onPointerMove = (event) => {
    const from = press.current;
    if (!from || from.id !== event.pointerId) return;
    const units = OUTER / (boardRef.current.getBoundingClientRect().width || 1);
    aim.set({
      shot: shotOfPull(aim.get().seat, flipped, (event.clientX - from.x) * units, (event.clientY - from.y) * units),
      by: "hand",
    });
  };

  const onPointerUp = (event) => {
    if (press.current?.id !== event.pointerId) return;
    press.current = null;
    shoot();
  };

  const cancel = () => {
    if (!press.current) return;
    press.current = null;
    aim.set({ shot: null });
  };
  const onPointerCancel = (event) => {
    if (press.current?.id === event.pointerId) cancel();
  };

  // ------------------------------------------------------------ keyboard

  const aimWithKeys = (turn, push) => {
    const { seat, shot } = aim.get();
    const up = (seat === 1) === flipped ? 1 : -1; // this player shoots up or down the screen
    let angle = 0;
    let power = KEY_POWER.first;
    if (shot) {
      const [dx, dy] = wayOf(flipped, shot.dx, shot.dy);
      angle = Math.atan2(dx, -dy * up);
      power = Math.max(KEY_POWER.least, Math.min(MAX_POWER, shot.power + push));
    }
    angle = Math.max(-KEY_TURN.most, Math.min(KEY_TURN.most, angle + turn));
    const way = wayOf(flipped, Math.sin(angle), -Math.cos(angle) * up);
    aim.set({ shot: { ...wholeAim(seat, ...way), power }, by: "keys" });
  };

  const onKeyDown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape" && playing?.replay) onSkip();
    else if (!canShoot) return;
    else {
      const turn = event.shiftKey ? KEY_TURN.fast : KEY_TURN.step;
      const push = event.shiftKey ? KEY_POWER.fast : KEY_POWER.step;
      const right = flipped ? -PLACE_STEP : PLACE_STEP;
      if (event.key === "ArrowLeft") aimWithKeys(-turn, 0);
      else if (event.key === "ArrowRight") aimWithKeys(turn, 0);
      else if (event.key === "ArrowUp") aimWithKeys(0, push);
      else if (event.key === "ArrowDown") aimWithKeys(0, -push);
      else if (event.key === ",") onStep(-right);
      else if (event.key === ".") onStep(right);
      else if (event.key === "Enter") {
        // The first press only shows the aim, so nobody shoots by accident;
        // held down it is still the same press.
        if (event.repeat) event.preventDefault();
        else if (aim.get().shot) shoot();
        else aimWithKeys(0, 0);
      } else if (event.key === "Escape" && aim.get().shot) {
        cancel();
        aim.set({ shot: null });
      } else return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className={`carrom-frame ${shaking ? `chess-frame--${shaking}` : ""}`}>
      <div
        ref={boardRef}
        className={`carrom-board ${canShoot ? "is-active" : ""}`}
        role="application"
        aria-roledescription="carrom board"
        aria-label={label}
        aria-describedby="carrom-keys"
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={onPointerCancel}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={onKeyDown}
        data-testid="carrom-board"
      >
        <BoardArt />
        <div className="carrom-surface">
          <Pieces pieces={pieces} playing={playing} returning={returning} flipped={flipped} aim={aim} waiting={waiting} />
          <PocketRings effects={effects} flipped={flipped} />
          {!playing && <AimLayer aim={aim} pieces={pieces} flipped={flipped} />}
        </div>
      </div>
      {playing?.replay && (
        <span className="carrom-tag" role="status">
          Replay
        </span>
      )}
      {said && (
        <p key={said.id} className={`carrom-said is-${said.tone}`} aria-hidden="true" data-testid="carrom-said">
          {said.text}
        </p>
      )}
      <p id="carrom-keys" className="chess-sr">
        Left and right arrows turn the aim, up and down change the power. Comma and full stop move the striker. Enter shoots, Escape cancels.
      </p>
      {children}
    </div>
  );
};

export default Table;
