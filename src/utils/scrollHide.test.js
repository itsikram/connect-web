import { DIRECTION_STEP, HIDE_AFTER, createScrollHide } from "./scrollHide";

const MAX = 4000;
const follow = (positions, max = MAX) => {
  const scrollHide = createScrollHide();
  return positions.map((y) => scrollHide.update(y, max));
};

describe("scrollHide", () => {
  it("hides on the way down and shows on the way up", () => {
    expect(follow([0, 200, 400, 380, 360, 500])).toEqual([
      false, true, true, false, false, true,
    ]);
  });

  it("stays in view near the top", () => {
    expect(follow([0, 40, HIDE_AFTER, 400, HIDE_AFTER])).toEqual([
      false, false, false, true, false,
    ]);
  });

  it("ignores jitter but adds up a slow scroll", () => {
    const step = DIRECTION_STEP - 1;
    expect(follow([0, 400, 400 - step, 400, 400 - step, 400 - 2 * step])).toEqual([
      false, true, true, true, true, false,
    ]);
  });

  it("does not take the bounce at the end of the page for scrolling up", () => {
    expect(follow([0, 900, 1000, 1060, 1020, 1000], 1000)).toEqual([
      false, true, true, true, true, true,
    ]);
  });

  it("does not take a layout change for scrolling up", () => {
    const scrollHide = createScrollHide();
    scrollHide.update(900, 1000);
    expect(scrollHide.update(1000, 1000)).toBe(true);
    // The list grew taller by 60, so its last position moved up by 60.
    expect(scrollHide.update(970, 970)).toBe(true);
    expect(scrollHide.update(940, 940)).toBe(true);
    expect(scrollHide.update(900, 940)).toBe(false);
  });

  it("does not take a page that is still loading for scrolling down", () => {
    const scrollHide = createScrollHide();
    scrollHide.update(159, 159);
    // The browser puts the old position back as the page fills up.
    expect(scrollHide.update(1131, 1131)).toBe(false);
    expect(scrollHide.update(1489, 3137)).toBe(false);
    expect(scrollHide.update(1520, 3137)).toBe(true);
  });

  it("starts in view wherever the page opens, and after a reset", () => {
    const scrollHide = createScrollHide();
    expect(scrollHide.update(2000, MAX)).toBe(false);
    expect(scrollHide.update(2100, MAX)).toBe(true);
    scrollHide.reset();
    expect(scrollHide.update(2200, MAX)).toBe(false);
  });
});
