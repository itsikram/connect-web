// The 8 Ball Pool table (props: ../README.md). Drag on the cloth to aim, pull
// the power bar and let go to shoot. In hand, drag the white ball.
import React, { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { MAX_POWER, R, nearestPlace } from "../lib/poolPhysics";
import { shotSound, touchSound } from "../../../utils/gameSounds/heard";
import { useSize } from "../hooks/useSize";
import { prefersStill } from "../hooks/useStill";
import AimLayer from "./AimLayer";
import { BLANK, createAim, shotOf, useShareAim } from "./aimStore";
import Balls from "./Balls";
import { fitTable, panOf, pocketName, pocketPlace, pointOnTable, startAim, tableTransform, toward, turned, viewBoxOf } from "./geometry";
import PlayersBar from "./PlayersBar";
import PowerBar, { LEAST_POWER } from "./PowerBar";
import { createShotFeed } from "./shotFeed";
import SpinPad from "./SpinPad";
import TableArt from "./TableArt";
import { useComputerPlayer } from "./useComputerPlayer";
import { GROUP_NAMES, choiceLine, outcomeLine, turnLine } from "./words";
import "./PoolTable.css";

const SAY_MS = 2600;
const GRAB = R * 3.6; // a finger is wider than a ball
const KEY_TURN = { fine: Math.PI / 720, step: Math.PI / 180, fast: Math.PI / 36 };
const KEY_POWER = { first: 500, step: 50 };
const MOVE_KEYS = { w: [0, -1], a: [-1, 0], s: [0, 1], d: [1, 0] };

const PoolTable = ({ state, me, canAct, send, sendAim, onAim, computerTurn, play, onBusy }) => {
  const [aim] = useState(createAim);
  const [, redraw] = useReducer((n) => n + 1, 0);
  const [said, setSaid] = useState(null); // { id, text, tone }
  const press = useRef(null); // { id, kind: 'aim' | 'place' }
  const playRef = useRef(play);
  playRef.current = play;
  const portraitRef = useRef(false);
  const busyRef = useRef(onBusy);
  busyRef.current = onBusy;

  const [feed] = useState(() => {
    let lines = 0;
    const say = (line) => {
      lines += 1;
      if (line) setSaid({ id: lines, ...line });
    };
    const made = createShotFeed({
      instant: prefersStill,
      onChange: () => {
        busyRef.current?.(Boolean(made.snapshot().playing));
        redraw();
      },
      onEvent: (kind, detail) => {
        const sound = playRef.current;
        const hear = ([name, volume], x, y) => sound(name, { volume, pan: x === undefined ? 0 : panOf(portraitRef.current, x, y) });
        if (kind === "shot") {
          setSaid(null);
          hear(shotSound("pool", detail.event.shot.power), ...detail.event.from[0]);
        } else if (kind === "hit" || kind === "wall" || kind === "pocket") hear(touchSound("pool", { ...detail, type: kind }), detail.x, detail.y);
        else if (kind === "outcome") {
          if (detail.event.foul) sound("foul");
          else if (detail.event.group) sound("group");
          say(outcomeLine(detail.event, detail.state));
        } else if (kind === "choose") say(choiceLine(detail.event, detail.state));
      },
    });
    return made;
  });
  useLayoutEffect(() => feed.push(state), [feed, state]);
  useEffect(
    () => () => {
      feed.stop();
      busyRef.current?.(false);
    },
    [feed],
  );
  useEffect(() => {
    if (!said) return undefined;
    const timer = setTimeout(() => setSaid(null), SAY_MS);
    return () => clearTimeout(timer);
  }, [said]);

  const snapshot = feed.snapshot();
  const shown = snapshot.state || state;
  const { playing } = snapshot;
  const { match } = shown;
  const settled = !playing && shown.match.seq === state.match.seq;
  const live = settled && state.status === "playing";
  const inHand = live && (match.phase === "break" || match.phase === "play") ? match.inHand : null;
  const mustCall = live && match.mustCall;

  // One move per turn, however often the finger or key comes down.
  const sentRef = useRef(null);
  const [sent, setSent] = useState(null);
  const myMove = canAct && live && sent !== match.seq;
  const canShoot = myMove && (match.phase === "break" || match.phase === "play");

  const submit = useCallback(
    async (move) => {
      const seq = feed.snapshot().state.match.seq;
      if (sentRef.current === seq) return;
      sentRef.current = seq;
      setSent(seq);
      const result = await send(move);
      if (result && !result.ok) {
        sentRef.current = null;
        setSent(null);
        aim.set({ power: 0 });
      }
    },
    [feed, send, aim],
  );

  const shoot = () => {
    const now = aim.get();
    if (!canShoot || now.power < LEAST_POWER) return;
    if (mustCall && now.call === null) {
      aim.set({ power: 0 });
      play("error");
      setSaid({ id: `call${match.seq}`, text: "Pick a pocket for the 8.", tone: "plain" });
      return;
    }
    submit({ type: "shot", ...shotOf(now, { inHand, mustCall }) });
  };

  // A new turn starts with a fresh cue, aimed at something.
  useLayoutEffect(() => {
    const table = feed.snapshot().state.match;
    aim.set({ ...BLANK, ...(table.phase === "over" ? null : startAim(table)) });
  }, [aim, feed, match.seq]);
  useEffect(() => {
    if (!canShoot) press.current = null;
  }, [canShoot]);

  // The other player's aim, when they are far away.
  const theirs = live && !shown.mySeats.includes(match.turn);
  useEffect(() => {
    if (!theirs) return undefined;
    return onAim(({ seat, seq, aim: their }) => {
      const table = feed.snapshot().state.match;
      if (seat !== table.turn || seq !== table.seq) return;
      const length = Math.hypot(their.dx, their.dy) || 1;
      aim.set({
        by: "them",
        ux: their.dx / length,
        uy: their.dy / length,
        power: their.power || 0,
        top: their.top || 0,
        side: their.side || 0,
        call: their.call ?? null,
        ...(their.x === undefined ? null : { cue: { x: their.x, y: their.y } }),
      });
    });
  }, [theirs, onAim, aim, feed]);
  useShareAim(aim, sendAim, canShoot && state.mode === "online", inHand, mustCall);

  useComputerPlayer({
    seat: computerTurn && live ? computerTurn.seat : null,
    level: computerTurn?.level,
    match,
    aim,
    send,
  });

  // ------------------------------------------------------------- layout

  const [rootRef, root] = useSize();
  const portrait = root.height > root.width;
  portraitRef.current = portrait;
  const [stageRef, stage] = useSize();
  const size = fitTable(portrait, stage.width, stage.height);
  const box = viewBoxOf(portrait);

  // ------------------------------------------------------------ pointer

  const tableRef = useRef(null);
  const point = (event) => pointOnTable(portrait, tableRef.current.getBoundingClientRect(), event.clientX, event.clientY);

  const drag = (event) => {
    const at = point(event);
    if (press.current.kind === "place") {
      const place = nearestPlace(match.balls, at.x, at.y, inHand);
      if (place) aim.set({ cue: place });
      return;
    }
    const from = aim.get().cue;
    const way = from && toward(from, at);
    if (way) aim.set(way);
  };
  const onPointerDown = (event) => {
    if (playing) {
      feed.skip();
      return;
    }
    if (!canShoot || press.current || (event.pointerType === "mouse" && event.button !== 0)) return;
    const at = point(event);
    const { cue } = aim.get();
    const grabbed = inHand && cue && Math.hypot(at.x - cue.x, at.y - cue.y) <= GRAB;
    press.current = { id: event.pointerId, kind: grabbed ? "place" : "aim" };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (!grabbed) drag(event);
  };
  const onPointerMove = (event) => {
    if (press.current?.id === event.pointerId) drag(event);
  };
  const onPointerEnd = (event) => {
    if (press.current?.id !== event.pointerId) return;
    if (press.current.kind === "place") play("place");
    press.current = null;
  };

  // ------------------------------------------------------------ keyboard

  const onKeyDown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (playing) {
      if (event.key === "Escape") feed.skip();
      return;
    }
    // Enter on a button presses that button.
    if (!canShoot || (event.key === "Enter" && event.target.tagName === "BUTTON")) return;
    const now = aim.get();
    const step = event.shiftKey ? KEY_TURN.fast : KEY_TURN.step;
    const power = (by) => aim.set({ power: now.power ? Math.max(KEY_POWER.step, Math.min(MAX_POWER, now.power + by)) : KEY_POWER.first });
    const key = event.key.toLowerCase();
    if (key === "arrowleft") aim.set(turned(now.ux, now.uy, -step));
    else if (key === "arrowright") aim.set(turned(now.ux, now.uy, step));
    else if (key === "[") aim.set(turned(now.ux, now.uy, -KEY_TURN.fine));
    else if (key === "]") aim.set(turned(now.ux, now.uy, KEY_TURN.fine));
    else if (key === "arrowup") power(KEY_POWER.step);
    else if (key === "arrowdown") power(-KEY_POWER.step);
    else if (MOVE_KEYS[key] && inHand && now.cue) {
      const by = event.shiftKey ? 100 : 20;
      const [right, down] = MOVE_KEYS[key];
      // Keys move the ball as it is seen, so they turn with a portrait table.
      const [x, y] = portrait ? [-down, right] : [right, down];
      const place = nearestPlace(match.balls, now.cue.x + x * by, now.cue.y + y * by, inHand);
      if (place) aim.set({ cue: place });
    } else if (mustCall && key >= "1" && key <= "6") aim.set({ call: Number(key) - 1 });
    else if (key === "enter") {
      // The first press only draws the cue back, so nobody shoots by accident.
      if (!event.repeat) {
        if (now.power) shoot();
        else power(0);
      }
    } else if (key === "escape" && now.power) aim.set({ power: 0 });
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  // --------------------------------------------------------------- words

  const need = match.need[match.turn];
  const myTurn = canAct && live;
  let hint = "";
  if (myTurn && mustCall) hint = "Tap a pocket for the 8";
  else if (myTurn && inHand) hint = inHand === "head" ? "Drag the white behind the line" : "Ball in hand: drag the white";
  const turnText = live ? turnLine(shown) : "";
  const needText = need === "any" ? "Open table" : need === "eight" ? "On the 8" : GROUP_NAMES[match.groups[match.turn]];

  return (
    <div ref={rootRef} className={`pool-table ${portrait ? "is-portrait" : "is-landscape"}`} data-testid="pool-table" onKeyDown={onKeyDown}>
      <PlayersBar state={shown} />
      <div className="pool-main">
        <div ref={stageRef} className="pool-stage">
          <div className="pool-frame" style={size}>
            <TableArt portrait={portrait} />
            <svg
              ref={tableRef}
              className={`pool-play ${canShoot ? "is-active" : ""}`}
              viewBox={`0 0 ${box.width} ${box.height}`}
              role="application"
              aria-label={`Pool table. ${turnText}. ${live ? needText : ""}`}
              aria-describedby="pool-keys"
              tabIndex={0}
              data-testid="pool-play"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerEnd}
              onPointerCancel={onPointerEnd}
              onLostPointerCapture={onPointerEnd}
              onContextMenu={(event) => event.preventDefault()}
            >
              <g transform={tableTransform(portrait)}>
                <Balls
                  balls={playing ? playing.event.from : match.balls}
                  playing={playing}
                  aim={aim}
                  holding={Boolean(inHand)}
                  mine={canShoot}
                  portrait={portrait}
                />
                <AimLayer aim={aim} balls={match.balls} need={need} inHand={inHand} mine={canShoot} playing={playing} />
              </g>
            </svg>
            {mustCall && <Pockets aim={aim} portrait={portrait} disabled={!canShoot} play={play} />}
          </div>
          {said && !playing && (
            <p key={said.id} className={`pool-said is-${said.tone}`} data-testid="pool-said">
              {said.text}
            </p>
          )}
          {myMove && match.phase === "choose" && (
            <div className="pool-choice" role="group" aria-label="Weak break" data-testid="pool-choice">
              <p>Weak break. What now?</p>
              <button type="button" className="parlor-btn parlor-btn--main" onClick={() => submit({ type: "choose", choice: "play" })}>
                Play it as it lies
              </button>
              <button type="button" className="parlor-btn" onClick={() => submit({ type: "choose", choice: "rebreak" })}>
                Rack again and break
              </button>
            </div>
          )}
        </div>
        <div className="pool-controls">
          <SpinPad aim={aim} disabled={!canShoot} />
          <PowerBar aim={aim} vertical={!portrait} disabled={!canShoot} onShoot={shoot} />
        </div>
      </div>
      <p className="pool-hint">{hint || (me >= 0 ? turnText : "")}</p>
      <p className="pool-sr" aria-live="polite">
        {playing ? "" : [said?.text, turnText, hint].filter(Boolean).join(". ")}
      </p>
      <p id="pool-keys" className="pool-sr">
        Left and right arrows turn the aim, square brackets turn it finely. Up and down change the power, Enter shoots, Escape
        cancels. With the ball in hand, W, A, S and D move the white. Keys 1 to 6 name a pocket for the 8.
      </p>
    </div>
  );
};

/** The six pockets to choose from for the 8. */
const Pockets = ({ aim, portrait, disabled, play }) => {
  const [call, setCall] = useState(aim.get().call);
  useEffect(() => {
    const read = () => setCall(aim.get().call);
    read();
    return aim.subscribe(read);
  }, [aim]);
  return (
    <div role="group" aria-label="Pocket for the 8">
      {[0, 1, 2, 3, 4, 5].map((pocket) => (
        <button
          key={pocket}
          type="button"
          className="pool-pocket"
          style={pocketPlace(portrait, pocket)}
          aria-label={pocketName(portrait, pocket)}
          aria-pressed={call === pocket}
          disabled={disabled}
          onClick={() => {
            play("click");
            aim.set({ call: pocket });
          }}
        >
          {call === pocket ? "8" : ""}
        </button>
      ))}
    </div>
  );
};

export default PoolTable;
