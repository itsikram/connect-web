import React, { memo, useLayoutEffect, useRef } from "react";
import { BASE_Y, PIECE_COUNT, PIECE_R, SIZE, STRIKER, STRIKER_R, kindOf, placeAt } from "../lib/physics";
import { TURN_MS, isStill } from "../lib/view";
import { PieceArt } from "./PieceArt";

const SINK_MS = 160;

// Made once and never drawn again by React; from then on only their places change.
const BODIES = Array.from({ length: PIECE_COUNT + 1 }, (_, id) => {
  const kind = id === STRIKER ? "s" : kindOf(id);
  return (
    <span key={id} className={`carrom-piece is-${kind} is-down`} data-piece={id}>
      <span className="carrom-piece__body">
        <PieceArt kind={kind} />
      </span>
    </span>
  );
});

const ease = (part) => (part < 0.5 ? 4 * part * part * part : 1 - (-2 * part + 2) ** 3 / 2);

/**
 * Moves the elements of the pieces. Places are in board units; `turned` counts
 * half turns, and while it is on its way the pieces circle around the middle,
 * as they do when a real board is turned.
 */
const createStage = (root, flipped) => {
  const bodies = [...root.children];
  const spots = bodies.map(() => null);
  let turned = flipped ? 1 : 0;
  let turnFrame = 0;

  const draw = (id) => {
    const spot = spots[id];
    if (!spot) return;
    let [x, y] = spot;
    const half = turned % 2;
    if (half === 1) {
      x = SIZE - x;
      y = SIZE - y;
    } else if (half !== 0) {
      const cos = Math.cos(half * Math.PI);
      const sin = Math.sin(half * Math.PI);
      const dx = x - SIZE / 2;
      const dy = y - SIZE / 2;
      x = SIZE / 2 + dx * cos - dy * sin;
      y = SIZE / 2 + dx * sin + dy * cos;
    }
    const r = id === STRIKER ? STRIKER_R : PIECE_R;
    // In parts of the piece's own size, so it fits a board of any size.
    const part = (value) => `${(((value - r) / (2 * r)) * 100).toFixed(2)}%`;
    bodies[id].style.transform = `translate3d(${part(x)}, ${part(y)}, 0)`;
  };
  const put = (id, spot) => {
    spots[id] = spot;
    bodies[id].classList.toggle("is-down", !spot);
    draw(id);
  };

  /** Everything lies still. `returning` pieces drop in where they are. */
  const rest = (pieces, returning) => {
    for (let id = 0; id < PIECE_COUNT; id += 1) {
      bodies[id].classList.remove("is-sunk");
      bodies[id].classList.toggle("is-returning", returning.includes(id));
      put(id, pieces[id] || null);
    }
  };

  /** The striker waits on a player's line. */
  const stand = (seat, x, glide) => {
    const body = bodies[STRIKER];
    body.classList.remove("is-sunk");
    body.classList.add("is-waiting");
    body.style.transition = glide ? `transform ${glide}ms ease-out` : "none";
    put(STRIKER, [x, BASE_Y[seat]]);
  };
  const lift = () => {
    bodies[STRIKER].classList.remove("is-waiting", "is-sunk");
    bodies[STRIKER].style.transition = "none";
    put(STRIKER, null);
  };

  /** Follows the paths of a shot. Returns a way to stop. */
  const play = ({ from, sim, startedAt }) => {
    rest(from, []);
    lift();
    const holes = {};
    sim.events.forEach((event) => {
      if (event.type === "pocket") holes[event.a] = event;
    });
    const ids = Object.keys(sim.tracks).map(Number);
    const show = (t) => {
      let busy = false;
      ids.forEach((id) => {
        const track = sim.tracks[id];
        const last = track.length - 3;
        const hole = holes[id];
        if (hole && t > hole.t) {
          const part = Math.min(1, (t - hole.t) / SINK_MS);
          const [x, y] = [track[last + 1], track[last + 2]];
          put(id, [x + (hole.x - x) * part, y + (hole.y - y) * part]);
          bodies[id].classList.add("is-sunk");
          if (part < 1) busy = true;
          return;
        }
        const { x, y } = placeAt(track, t);
        put(id, [x, y]);
        if (t < track[last]) busy = true;
      });
      return busy;
    };
    show(0);
    let frame = 0;
    let began = null; // on the clock of the frames, which is steadier than Date.now()
    const step = (stamp) => {
      if (began === null) began = stamp - (Date.now() - startedAt);
      if (show(stamp - began)) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  };

  const turn = (toOtherSide) => {
    const side = toOtherSide ? 1 : 0;
    cancelAnimationFrame(turnFrame);
    if (turned === side) return;
    const from = turned;
    // Always onwards, but halfway back again when the turn is taken back.
    const to = Math.floor(from) % 2 === side ? Math.floor(from) : Math.floor(from) + 1;
    const drawAll = () => spots.forEach((_, id) => draw(id));
    if (isStill()) {
      turned = to % 2;
      drawAll();
      return;
    }
    let began = null;
    const step = (stamp) => {
      if (began === null) began = stamp;
      const part = Math.min(1, (stamp - began) / TURN_MS);
      turned = part < 1 ? from + (to - from) * ease(part) : to % 2;
      drawAll();
      if (part < 1) turnFrame = requestAnimationFrame(step);
    };
    turnFrame = requestAnimationFrame(step);
  };

  return { rest, stand, lift, play, turn, stop: () => cancelAnimationFrame(turnFrame) };
};

/**
 * The pieces and the striker. `playing` and the lists come from the table
 * feed; `aim` is the store of hooks/useAim.js; `waiting`: a striker stands on
 * the line of whoever plays.
 */
const Pieces = memo(({ pieces, playing, returning, flipped, aim, waiting }) => {
  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const firstSide = useRef(flipped);

  useLayoutEffect(() => {
    const stage = createStage(rootRef.current, firstSide.current);
    stageRef.current = stage;
    return stage.stop;
  }, []);

  useLayoutEffect(() => {
    firstSide.current = flipped;
    stageRef.current.turn(flipped);
  }, [flipped]);

  useLayoutEffect(() => {
    if (playing) return stageRef.current.play(playing);
    stageRef.current.rest(pieces, returning);
    return undefined;
  }, [pieces, playing, returning]);

  useLayoutEffect(() => {
    if (playing) return undefined;
    if (!waiting) {
      stageRef.current.lift();
      return undefined;
    }
    const stand = () => {
      const { seat, x, glide } = aim.get();
      stageRef.current.stand(seat, x, glide);
    };
    stand();
    return aim.subscribe(stand);
  }, [playing, waiting, aim]);

  return (
    <div ref={rootRef} className="carrom-pieces" aria-hidden="true">
      {BODIES}
    </div>
  );
});

export default Pieces;
