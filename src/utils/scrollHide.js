// Reading down hides the floating bars, scrolling back up returns them. The
// header and the phone tab bar share these rules, so they move together.

// Near the top of a page the bars always show.
export const HIDE_AFTER = 120;
// Ignore jitter: react only to a deliberate move in one direction.
export const DIRECTION_STEP = 6;

/**
 * Follows one scroll position. `update(y, max)` takes the position and the
 * furthest it can go, and returns whether the bars should be hidden.
 */
export const createScrollHide = () => {
  let hidden = false;
  let lastY = null;
  let lastMax = 0;

  return {
    /** Start over with the bars in view (a new page, another list). */
    reset() {
      hidden = false;
      lastY = null;
      lastMax = 0;
    },
    update(rawY, rawMax) {
      const max = Math.max(0, rawMax);
      // Clamped, so the iOS bounce at either end is not a change of direction.
      const y = Math.min(Math.max(0, rawY), max);
      // The page got shorter (or longer) and took the position with it: that
      // was the layout, not the reader.
      const pushed = lastY !== null && (max - lastMax) * (y - lastY) > 0;
      lastMax = max;

      if (y <= HIDE_AFTER) hidden = false;
      else if (lastY !== null && !pushed) {
        if (Math.abs(y - lastY) < DIRECTION_STEP) return hidden;
        hidden = y > lastY;
      }
      lastY = y;
      return hidden;
    },
  };
};

/** Position and range of a scroller, as `update` takes them. */
export const readScroll = (element) => [
  element.scrollTop,
  element.scrollHeight - element.clientHeight,
];
