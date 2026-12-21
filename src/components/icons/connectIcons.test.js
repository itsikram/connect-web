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
