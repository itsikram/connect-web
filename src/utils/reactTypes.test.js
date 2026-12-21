import { QUICK_REACTION_PRESETS } from "./chatThemes";
import { REACT_TYPES, getChatReactIcon, getReactIcon } from "./reactTypes";

test("every reaction has its own drawing", () => {
  expect(new Set(REACT_TYPES.map(getReactIcon)).size).toBe(REACT_TYPES.length);
});

test("every reaction offered on a chat message has its own drawing", () => {
  // SingleMessage offers the first eight.
  const icons = QUICK_REACTION_PRESETS.slice(0, 8).map(getChatReactIcon);
  expect(icons.every(Boolean)).toBe(true);
  expect(new Set(icons).size).toBe(8);
});

test("a heart is drawn with or without its emoji variation mark", () => {
  expect(getChatReactIcon("❤")).toBe(getChatReactIcon("❤️"));
});

test("an emoji without a drawing is left as it is", () => {
  expect(getChatReactIcon("🙏")).toBeNull();
  expect(getChatReactIcon(undefined)).toBeNull();
});
