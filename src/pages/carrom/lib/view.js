// How the board is seen (website only): whoever looks at it sits at the bottom.
// Seat 1's view is drawn at the opposite place instead of turning the element,
// so light and shadow stay where they are.
import { FRAME } from "./art";
import { SIZE } from "./physics";

/** How long the board takes to turn to the other player. */
export const TURN_MS = 640;

/** The board with its frame, in board units. */
export const OUTER = SIZE + 2 * FRAME;

export const viewOf = (flipped, x, y) => (flipped ? [SIZE - x, SIZE - y] : [x, y]);

/** A direction, as seen or back again: turning twice changes nothing. */
export const wayOf = (flipped, dx, dy) => (flipped ? [-dx, -dy] : [dx, dy]);

export const percent = (units) => `${units / (SIZE / 100)}%`;

export const isStill = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
