import fs from "fs";
import path from "path";
import { render, screen } from "@testing-library/react";
import ConnectIcon from "./ConnectIcon";
import { GLYPHS } from "./glyphs";
import { COMMUNITY_GLYPHS } from "./communityGlyphs";
import { reactOfEmoji } from "../../utils/reactTypes";

const SRC = path.join(__dirname, "../..");
const { ICONS } = require("../../../scripts/icons/connectIcons");
const { FA, FA_SOLID } = require("../../../scripts/icons/names");
const css = fs.readFileSync(path.join(SRC, "assets/css/connect-icons.css"), "utf8");

// Brand logos keep their official drawing; the rest only change how one looks.
const BRANDS = ["android", "apple", "google", "youtube"];
const HELPERS = ["spin", "pulse", "fw", "lg", "xs", "sm", "2x", "3x", "4x"];

const sources = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "assets" ? [] : sources(file);
    return /\.jsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [file] : [];
  });

test("every icon a page asks for is drawn by us", () => {
  const missing = new Set();
  sources(SRC).forEach((file) => {
    const names = fs.readFileSync(file, "utf8").match(/\bfa-[a-z0-9]+(?:-[a-z0-9]+)*\b/g) || [];
    names
      .map((name) => name.slice(3))
      .filter((name) => !FA[name] && !BRANDS.includes(name) && !HELPERS.includes(name))
      .forEach((name) => missing.add(`${name} (${path.relative(SRC, file)})`));
  });
  expect([...missing]).toEqual([]);
});

test("no page brings its own icon pack, except for brand logos", () => {
  const packs = sources(SRC).filter((file) => /from ['"]react-icons/.test(fs.readFileSync(file, "utf8")));
  expect(packs.map((file) => path.basename(file))).toEqual(["SocialIcons.js"]);
});

test("the stylesheet has every name, as made by scripts/icons/build.js", () => {
  Object.keys(FA).forEach((name) => expect(css).toContain(`.fa-${name}.fa-${name}`));
  Object.keys(FA_SOLID).forEach((name) => expect(css).toContain(`.fas.fa-${name}.fa-${name}`));
  Object.values(GLYPHS).concat(Object.values(COMMUNITY_GLYPHS)).forEach((glyph) => {
    expect(glyph.b || glyph.s || glyph.f).toMatch(/^M/);
  });
  Object.entries(ICONS).forEach(([name, parts]) =>
    Object.values(parts).forEach((d) => expect(`${name} ${d}`).not.toMatch(/NaN|undefined/)),
  );
});

test("an inline icon is one svg that screen readers skip", () => {
  render(<ConnectIcon name="wifi-off" data-testid="icon" className="mine" />);
  const svg = screen.getByTestId("icon");
  expect(svg).toHaveAttribute("aria-hidden", "true");
  expect(svg).toHaveClass("mine");
  expect(svg).toHaveAttribute("viewBox", "0 0 24 24");
});

test("chat reactions we have a drawing for show it, other emoji stay", () => {
  expect(["👍", "❤️", "❤", "😂", "😮", "😢", "😡"].map(reactOfEmoji)).toEqual([
    "like", "love", "love", "haha", "wow", "sad", "angry",
  ]);
  expect(reactOfEmoji("🙏")).toBeNull();
});

describe("icon motion", () => {
  const { MOTIONS, motionOf } = require("../../../scripts/icons/motions");
  const { MOTION_VARS } = require("./iconMotions");
  const motionCss = fs.readFileSync(path.join(SRC, "assets/css/connect-icons-motion.css"), "utf8");

  test("every drawing moves in a way that exists, or is still on purpose", () => {
    Object.keys(ICONS).forEach((name) => {
      const motion = motionOf(name);
      if (motion !== null) expect(`${name}: ${motion}`).toBe(`${name}: ${MOTIONS[motion] ? motion : "?"}`);
    });
    expect(motionOf("spinner")).toBeNull();
  });

  test("every motion starts and ends at rest and is short", () => {
    Object.entries(MOTIONS).forEach(([name, { dur, frames }]) => {
      expect(`${name} ${dur}`).toMatch(/ \d+$/);
      expect(dur).toBeLessThanOrEqual(800);
      expect(frames[0]).toEqual([0, {}]);
      const [t, end] = frames[frames.length - 1];
      expect(t).toBe(1);
      // A full turn ends where it began.
      Object.entries(end).forEach(([key, v]) => expect(`${name} ${key} ${key === "r" ? v % 90 : v}`).toBe(`${name} ${key} 0`));
    });
  });

  test("the stylesheet moves icons only once, and not when less motion is asked for", () => {
    expect(motionCss.startsWith("/* Made by scripts/icons/build.js")).toBe(true);
    expect(motionCss).toContain("@media (prefers-reduced-motion:no-preference){");
    expect(motionCss).not.toMatch(/infinite/);
    Object.keys(MOTIONS).forEach((name) => expect(motionCss).toContain(`@keyframes ci-${name}{`));
    // Hover only where there is a pointer, so taps do not leave icons moving.
    expect(motionCss).toContain("@media (hover:hover){");
  });

  test("an inline icon carries its motion", () => {
    render(<ConnectIcon name="search" data-testid="icon" />);
    const svg = screen.getByTestId("icon");
    expect(svg).toHaveClass("connect-icon");
    expect(svg.style.getPropertyValue("--ci-motion")).toBe(MOTION_VARS.search["--ci-motion"]);
  });
});
