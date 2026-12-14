import { artworkFor, pictureArea, squareIn } from "./mediaCover";

// A 48 x 48 thumbnail: white, with black where `dark` says so.
const thumbnail = (dark) => {
  const pixels = new Uint8ClampedArray(48 * 48 * 4).fill(255);
  for (let y = 0; y < 48; y += 1) {
    for (let x = 0; x < 48; x += 1) {
      if (dark(x, y)) pixels.fill(4, (y * 48 + x) * 4, (y * 48 + x) * 4 + 3);
    }
  }
  return pixels;
};

it("leaves YouTube's black bars out of the cover", () => {
  // 480 x 360 with a 16:9 picture: an eighth is black at the top and bottom.
  const area = pictureArea(thumbnail((x, y) => y < 6 || y >= 42));
  expect(area).toMatchObject({ x: 0, width: 1 });
  expect(area.y).toBeGreaterThanOrEqual(0.125);
  expect(area.y).toBeLessThan(0.16);
  const square = squareIn(area, 480, 360);
  expect(square.y).toBeGreaterThanOrEqual(45);
  expect(square.y + square.size).toBeLessThanOrEqual(315);
  expect(square.x + square.size / 2).toBeCloseTo(240);
});

it("finds bars at the sides, and keeps pictures that are just dark", () => {
  expect(pictureArea(thumbnail((x) => x < 12 || x >= 36)).x).toBeGreaterThan(0.24);
  const whole = { x: 0, y: 0, width: 1, height: 1 };
  expect(pictureArea(thumbnail(() => false))).toEqual(whole);
  expect(pictureArea(thumbnail(() => true))).toEqual(whole);
  expect(pictureArea(thumbnail((x, y) => y < 10))).toEqual(whole);
});

it("takes the middle of a wide picture and the upper part of a tall one", () => {
  const whole = { x: 0, y: 0, width: 1, height: 1 };
  expect(squareIn(whole, 1280, 720)).toEqual({ x: 280, y: 0, size: 720 });
  expect(squareIn(whole, 720, 1280)).toEqual({ x: 0, y: 196, size: 720 });
});

it("shows the plain thumbnail, or the logo, until there is a cover", () => {
  const sources = (...args) => artworkFor(...args).map((item) => item.src);
  expect(sources("https://x.test/a.jpg", "data:image/jpeg;base64,AA")).toEqual([
    "data:image/jpeg;base64,AA",
  ]);
  expect(sources("https://x.test/a.jpg", "")[0]).toBe("https://x.test/a.jpg");
  expect(sources("", "")[0]).toMatch(/\/logo512\.png$/);
  expect(sources("http://", "")[0]).toMatch(/\/logo512\.png$/);
});
