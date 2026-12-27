import { QUICK_REACTION_PRESETS } from "./chatThemes";
import { REACT_TYPES, getReactIcon, reactOfEmoji } from "./reactTypes";

test("every reaction has its own drawing", () => {
  expect(new Set(REACT_TYPES.map(getReactIcon)).size).toBe(REACT_TYPES.length);
});

test("every reaction offered on a chat message has its own drawing", () => {
  // SingleMessage offers the first eight.
  const icons = QUICK_REACTION_PRESETS.slice(0, 8).map((emoji) => {
    expect(reactOfEmoji(emoji)).toBeTruthy();
    return getReactIcon(reactOfEmoji(emoji));
  });
  expect(new Set(icons).size).toBe(8);
});

test("a heart is drawn with or without its emoji variation mark", () => {
  expect(reactOfEmoji("❤")).toBe(reactOfEmoji("❤️"));
});

test("an emoji without a drawing is left as it is", () => {
  expect(reactOfEmoji("🙏")).toBeNull();
  expect(reactOfEmoji(undefined)).toBeNull();
});

describe("moving reactions", () => {
  const { LIVE_REACTS, LIVE_REACT_SECONDS } = require("./reactLive");
  const { getLiveReactIcon } = require("./reactTypes");
  const CHAT = ["adore", "inlove", "kissing", "fire", "lips"];
  const setReduced = (reduce) => {
    window.matchMedia = (query) => ({ matches: reduce && /reduce/.test(query), media: query, addListener() {}, removeListener() {} });
  };
  afterEach(() => {
    delete window.matchMedia;
  });

  test("every reaction has a moving drawing that loops and keeps still when asked", () => {
    [...REACT_TYPES, ...CHAT].forEach((type) => {
      const svg = LIVE_REACTS[type];
      expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 16 16"/);
      expect(svg).toContain("@keyframes");
      expect(svg).toContain("infinite");
      expect(svg).toContain("prefers-reduced-motion:reduce");
      // Its own gradient name, like the still one, so pictures never borrow colours.
      expect(svg).toContain(`url(#react-${type})`);
      expect(LIVE_REACT_SECONDS[type]).toBeGreaterThan(0.5);
    });
  });

  test("a moving reaction is a picture of its own; each round starts again", () => {
    setReduced(false);
    const loop = getLiveReactIcon("love");
    expect(loop).toMatch(/^data:image\/svg\+xml,/);
    expect(getLiveReactIcon("love")).toBe(loop);
    expect(getLiveReactIcon("love", 3)).not.toBe(loop);
    expect(getLiveReactIcon("love", 3)).not.toBe(getLiveReactIcon("love", 4));
  });

  test("with less motion asked for, the still picture shows", () => {
    setReduced(true);
    REACT_TYPES.forEach((type) => expect(getLiveReactIcon(type, 2)).toBe(getReactIcon(type)));
  });
});
