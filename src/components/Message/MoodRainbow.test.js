import React from "react";
import { act, render, screen } from "@testing-library/react";
import MoodRainbow from "./MoodRainbow";
import { RAINBOW_MS, RAINBOW_ROWS, createMoodWatcher, layoutMoodRainbow } from "../../utils/moodRainbow";

const mockListeners = new Set();
jest.mock("../../common/socket", () => ({
  __esModule: true,
  default: {
    on: (event, fn) => event === "emotion_change" && mockListeners.add(fn),
    off: (event, fn) => event === "emotion_change" && mockListeners.delete(fn),
  },
}));

const COUNT = RAINBOW_ROWS[0] + RAINBOW_ROWS[1];
const EMOJI = { Smiling: "😄", Sad: "😢", Neutral: "😐", Speaking: "🗣️" };
const mood = (label, extra = {}) => ({
  profileId: "ana",
  emotion: `${EMOJI[label]} ${label}`,
  emotionText: label,
  emoji: EMOJI[label],
  expression: "none",
  ...extra,
});
const ENDED = { profileId: "ana", emotion: "", emotionText: "", emoji: "", expression: "none", ended: true };
const receive = (data) => act(() => mockListeners.forEach((fn) => fn(data)));

const openChat = () => render(<MoodRainbow friendId="ana" />);
const emojis = () => screen.queryAllByText(/./).map((node) => node.textContent);
const playing = () => {
  const shown = emojis();
  if (shown.length) expect(shown).toHaveLength(COUNT);
  return shown[0] || null;
};
const setHidden = (hidden) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};
let lessMotion;

beforeEach(() => {
  jest.useFakeTimers("modern");
  lessMotion = false;
  window.matchMedia = () => ({ matches: lessMotion });
  Element.prototype.animate = jest.fn(() => ({ cancel: jest.fn() }));
  jest
    .spyOn(Element.prototype, "getBoundingClientRect")
    .mockReturnValue({ width: 360, height: 560, top: 0, left: 0 });
});
afterEach(() => {
  setHidden(false);
  jest.restoreAllMocks();
  jest.useRealTimers();
  delete Element.prototype.animate;
});

test("every new emotion or expression plays its emoji once, for two seconds", () => {
  openChat();
  receive(mood("Smiling"));
  expect(playing()).toBe("😄");
  expect(Element.prototype.animate).toHaveBeenCalledTimes(COUNT);
  act(() => jest.advanceTimersByTime(RAINBOW_MS));
  expect(playing()).toBeNull();

  receive(mood("Speaking", { expression: "happy" }));
  expect(playing()).toBe("🗣️");
  act(() => jest.advanceTimersByTime(RAINBOW_MS));
  // The same emotion with another expression is a change too.
  receive(mood("Speaking", { expression: "sad" }));
  expect(playing()).toBe("🗣️");
});

test("a newer one replaces the one that is playing", () => {
  openChat();
  receive(mood("Smiling"));
  act(() => jest.advanceTimersByTime(200));
  receive(mood("Sad"));
  expect(emojis()).toEqual(Array(COUNT).fill("😢"));
  act(() => jest.advanceTimersByTime(RAINBOW_MS - 200));
  expect(playing()).toBe("😢"); // not cut short by the first one's timer
  act(() => jest.advanceTimersByTime(200));
  expect(playing()).toBeNull();
});

test("nothing plays when sharing ends or the same expression comes again", () => {
  openChat();
  receive(mood("Smiling"));
  act(() => jest.advanceTimersByTime(RAINBOW_MS));
  receive(mood("Smiling")); // sent again after a reconnect
  expect(playing()).toBeNull();
  receive(ENDED);
  expect(playing()).toBeNull();
  receive(mood("Smiling")); // sharing again, same face
  expect(playing()).toBeNull();
  receive(mood("Sad"));
  expect(playing()).toBe("😢");
});

test("the one shown because the chat opened does not play, the next change does", () => {
  openChat();
  receive(mood("Smiling", { current: true }));
  expect(playing()).toBeNull();
  receive(mood("Smiling"));
  expect(playing()).toBeNull();
  receive(mood("Neutral"));
  expect(playing()).toBe("😐");
});

test("only the friend whose chat is open", () => {
  const { rerender } = openChat();
  receive(mood("Sad", { profileId: "cleo" }));
  receive({ ...mood("Sad"), profileId: undefined });
  expect(playing()).toBeNull();
  receive(mood("Smiling"));
  rerender(<MoodRainbow friendId="cleo" />);
  expect(playing()).toBeNull(); // Ana's does not go on in Cleo's chat
  receive(mood("Sad"));
  expect(playing()).toBeNull();
  receive(mood("Sad", { profileId: "cleo" }));
  expect(playing()).toBe("😢");
});

test("nothing plays in a hidden tab, or later because of it", () => {
  openChat();
  receive(mood("Smiling"));
  setHidden(true);
  expect(playing()).toBeNull();
  receive(mood("Sad"));
  expect(playing()).toBeNull();
  setHidden(false);
  expect(playing()).toBeNull();
  receive(mood("Sad"));
  expect(playing()).toBeNull();
  receive(mood("Smiling"));
  expect(playing()).toBe("😄");
});

test("nothing plays for someone who asked for less motion", () => {
  lessMotion = true;
  openChat();
  receive(mood("Smiling"));
  expect(playing()).toBeNull();
});

test("only a symbol is shown, never words another device sends", () => {
  const watcher = createMoodWatcher();
  expect(watcher.next(mood("Sad", { emoji: "" }), "ana")).toBe("😢");
  expect(watcher.next(mood("Smiling", { emoji: "buy this" }), "ana")).toBeNull();
  expect(watcher.next(mood("Neutral", { emoji: "😐".repeat(40) }), "ana")).toBeNull();
});

test.each([
  ["a phone", 360, 560],
  ["a desktop window", 1100, 640],
  ["the small chat box", 320, 330],
])("the emojis form an arc inside the chat and then fall out of it: %s", (_name, width, height) => {
  const { box, moments, flakes } = layoutMoodRainbow(width, height);
  const full = moments.indexOf(0.48);
  const outer = flakes.slice(0, RAINBOW_ROWS[0]);
  flakes.forEach((flake) => {
    expect(flake.opacity[0]).toBe(0);
    expect(flake.opacity[full]).toBe(1);
    expect(flake.opacity[moments.length - 1]).toBe(0);
    [flake.x, flake.y, flake.rotate, flake.scale, flake.opacity].forEach((values) => {
      expect(values).toHaveLength(moments.length);
      expect(values.every(Number.isFinite)).toBe(true);
    });
    expect(flake.x[full]).toBeGreaterThanOrEqual(0);
    expect(flake.x[full] + box).toBeLessThanOrEqual(width);
    expect(flake.y[full]).toBeGreaterThanOrEqual(0);
    expect(flake.y[full] + box).toBeLessThanOrEqual(height);
    expect(flake.y[moments.length - 1]).toBeGreaterThan(flake.y[full]);
  });
  // Left to right, highest in the middle, both feet at the same height.
  const x = outer.map((flake) => flake.x[full]);
  const y = outer.map((flake) => flake.y[full]);
  expect(x).toEqual([...x].sort((a, b) => a - b));
  expect(Math.min(...y)).toBe(y[4]);
  expect(y[0]).toBe(y[8]);
  expect(moments).toEqual([...moments].sort((a, b) => a - b));
});
