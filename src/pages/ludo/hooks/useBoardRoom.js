import { useEffect, useLayoutEffect, useState } from "react";

const px = (value) => parseFloat(value) || 0;

/** The largest board that fits `page` beside or between its other parts, or null when it can't be measured. */
const roomFor = (page, selector) => {
  const board = page.querySelector(selector);
  if (!board || !page.clientHeight || !board.offsetHeight) return null;
  const style = window.getComputedStyle(page);
  const parts = [...page.children].filter((part) => window.getComputedStyle(part).position !== "absolute");
  const own = parts.find((part) => part.contains(board));
  const beside = style.flexDirection === "row";
  const gaps = px(beside ? style.columnGap : style.rowGap) * (parts.length - 1);
  const sum = (key, list) => list.reduce((total, part) => total + part[key], 0);
  const others = parts.filter((part) => part !== own);
  const width = page.clientWidth - px(style.paddingLeft) - px(style.paddingRight) - (beside ? sum("offsetWidth", others) + gaps : 0);
  const height =
    page.clientHeight -
    px(style.paddingTop) -
    px(style.paddingBottom) -
    (own.offsetHeight - board.offsetHeight) -
    (beside ? 0 : sum("offsetHeight", others) + gaps);
  return Math.min(width, height);
};

/**
 * The side of the square board on a game page that never scrolls. The page has
 * a fixed height; the board gets what its other parts (names, buttons, a
 * banner) leave, measured, so nothing is ever pushed off the screen.
 *
 * `pageRef` goes on the flex box that holds the board and those parts, in a
 * column or, on wide screens, side by side. `size` is null until measured.
 */
export const useBoardRoom = (selector, { min = 120, max }) => {
  const [page, pageRef] = useState(null);
  const [size, setSize] = useState(null);

  // Before the first paint, so the board doesn't appear in one size and jump.
  useLayoutEffect(() => {
    const room = page && roomFor(page, selector);
    if (room) setSize(Math.floor(Math.max(min, Math.min(max, room))));
  }, [page, selector, min, max]);

  useEffect(() => {
    if (!page || typeof ResizeObserver === "undefined") return undefined;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const room = roomFor(page, selector);
        if (room) setSize(Math.floor(Math.max(min, Math.min(max, room))));
      });
    });
    [page, ...page.children].forEach((part) => observer.observe(part));
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [page, selector, min, max]);

  return { pageRef, size };
};
