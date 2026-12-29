// Where things are drawn and what a finger means. The table's own numbers never
// turn: a portrait screen turns only the drawing, so break line bottom, rack top.
import { H, HEAD_X, MAX_AIM, MOUTHS, R, W, nearestPlace } from "../lib/poolPhysics";
import { mayHit } from "../lib/pool";

export const MARGIN = 90; // wood and cushion around the playing surface

export const viewBoxOf = (portrait) => {
  const long = W + 2 * MARGIN;
  const short = H + 2 * MARGIN;
  return portrait ? { width: short, height: long } : { width: long, height: short };
};

/** The SVG transform that lays table coordinates into the view box. */
export const tableTransform = (portrait) =>
  portrait ? `translate(${MARGIN} ${MARGIN + W}) rotate(-90)` : `translate(${MARGIN} ${MARGIN})`;

export const toView = (portrait, x, y) => (portrait ? [y + MARGIN, W + MARGIN - x] : [x + MARGIN, y + MARGIN]);

export const toTable = (portrait, vx, vy) =>
  portrait ? { x: W + MARGIN - vy, y: vx - MARGIN } : { x: vx - MARGIN, y: vy - MARGIN };

/** Where a spot is heard: -1 left .. 1 right, never all the way. */
export const panOf = (portrait, x, y) => (portrait ? y / H - 0.5 : x / W - 0.5) * 0.9;

/** A pointer on the drawing (its box on screen in `rect`), in table units. */
export const pointOnTable = (portrait, rect, clientX, clientY) => {
  const box = viewBoxOf(portrait);
  return toTable(
    portrait,
    ((clientX - rect.left) * box.width) / (rect.width || 1),
    ((clientY - rect.top) * box.height) / (rect.height || 1),
  );
};

/** The biggest drawing of the table that fits a box. */
export const fitTable = (portrait, width, height) => {
  const box = viewBoxOf(portrait);
  const scale = Math.min(width / box.width, height / box.height);
  return { width: Math.floor(box.width * scale), height: Math.floor(box.height * scale) };
};

/** The direction from one point to another; null when they are too close to say. */
export const toward = (from, to) => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  return length < R ? null : { ux: dx / length, uy: dy / length };
};

/** Turned by `angle`; positive is clockwise on screen, whichever way the table lies. */
export const turned = (ux, uy, angle) => {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { ux: ux * cos - uy * sin, uy: ux * sin + uy * cos };
};

export const wholeAim = (ux, uy) => ({ dx: Math.round(ux * MAX_AIM), dy: Math.round(uy * MAX_AIM) });

/** Where the cue starts a turn: on the ball, or a free place when it has none. */
export const cueStart = (match) =>
  match.balls[0]
    ? { x: match.balls[0][0], y: match.balls[0][1] }
    : nearestPlace(match.balls, HEAD_X, H / 2, match.inHand || "table") || { x: HEAD_X, y: H / 2 };

/** Aimed at the nearest ball one may hit, so there is something to adjust. */
export const startAim = (match) => {
  const cue = cueStart(match);
  const need = match.need[match.turn];
  let best = null;
  match.balls.forEach((spot, id) => {
    if (!id || !spot || !mayHit(need, id)) return;
    const distance = Math.hypot(spot[0] - cue.x, spot[1] - cue.y);
    if (!best || distance < best.distance) best = { distance, x: spot[0], y: spot[1] };
  });
  return { cue, ...((best && toward(cue, best)) || { ux: 1, uy: 0 }) };
};

const NAMES = ["Top left", "Top middle", "Top right", "Bottom right", "Bottom middle", "Bottom left"];
const TURNED_NAMES = ["Bottom left", "Left middle", "Top left", "Top right", "Right middle", "Bottom right"];
/** A pocket by where the player sees it. */
export const pocketName = (portrait, pocket) => `${(portrait ? TURNED_NAMES : NAMES)[pocket]} pocket`;

/** A pocket's marker in percent of the drawing, pulled a little into the pocket. */
export const pocketPlace = (portrait, pocket) => {
  const box = viewBoxOf(portrait);
  const [x, y] = toView(portrait, MOUTHS[pocket][0], MOUTHS[pocket][1]);
  return { left: `${(x / box.width) * 100}%`, top: `${(y / box.height) * 100}%` };
};
