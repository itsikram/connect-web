/** Whether the person asked their device for less movement. */
export const prefersStill = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
