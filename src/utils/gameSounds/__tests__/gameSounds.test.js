const fs = require("fs");
const path = require("path");
const { transformSync } = require("@babel/core");
const { VOICES, shotSound, touchSound, worthHearing } = require("../heard");

const RATE = 44100;
const DIR = path.join(__dirname, "..");
const peakOf = (samples) => samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
/** Part of the strength between two pitches, in Hz (a slow but plain Fourier sum over 80 points). */
const partOf = (samples, low, high) => {
  const strength = (hz) => {
    let sin = 0;
    let cos = 0;
    const most = Math.min(samples.length, 6000);
    for (let i = 0; i < most; i += 1) {
      sin += samples[i] * Math.sin((2 * Math.PI * hz * i) / RATE);
      cos += samples[i] * Math.cos((2 * Math.PI * hz * i) / RATE);
    }
    return sin * sin + cos * cos;
  };
  let inside = 0;
  let all = 0;
  for (let hz = 60; hz < 10000; hz *= 1.066) {
    const part = strength(hz) * hz; // each step is wider than the last
    all += part;
    if (hz >= low && hz < high) inside += part;
  }
  return inside / all;
};
/** The pitch most of it has: how fast it changes for how strong it is. */
const brightness = (samples) => {
  let change = 0;
  let strength = 0;
  for (let i = 1; i < samples.length; i += 1) {
    change += (samples[i] - samples[i - 1]) ** 2;
    strength += samples[i] ** 2;
  }
  return (Math.sqrt(change / strength) * RATE) / (2 * Math.PI);
};

describe.each([
  ["carrom", "strike", 2600],
  ["pool", "cue", 4600],
])("%s", (game, shot, loudAt) => {
  const { SOUND_NAMES, renderSound } = require(`../${game}`);
  const made = Object.fromEntries(SOUND_NAMES.map((name) => [name, renderSound(name, RATE)]));

  test("no sound is broken, clipped, off centre or cut off", () => {
    SOUND_NAMES.forEach((name) => {
      const samples = made[name];
      expect(samples.every(Number.isFinite)).toBe(true);
      expect(peakOf(samples)).toBeGreaterThan(0.3);
      expect(peakOf(samples)).toBeLessThan(0.93);
      expect(Math.abs(samples.reduce((sum, value) => sum + value, 0) / samples.length)).toBeLessThan(0.001);
      expect(Math.abs(samples[0])).toBeLessThan(0.01);
      expect(peakOf(samples.slice(-20))).toBeLessThan(0.01);
    });
  });

  test("a sound is the same every time", () => {
    const again = renderSound("pocket", RATE);
    expect(again.every((value, i) => value === made.pocket[i])).toBe(true);
  });

  test("a harder touch is brighter, not only louder", () => {
    expect(brightness(made.hit)).toBeGreaterThan(brightness(made.hit_soft) * 1.05);
    expect(brightness(made.hit_hard)).toBeGreaterThan(brightness(made.hit_soft) * 1.1);
    expect(brightness(made.wall)).toBeLessThan(brightness(made.hit) / 2);
    expect(peakOf(made.break)).toBeGreaterThan(peakOf(made.hit_hard));
  });

  test("a phone's small speaker has something to play in each of them", () => {
    // It gives next to nothing under 300 Hz.
    SOUND_NAMES.forEach((name) => expect([name, partOf(made[name], 300, 10000) > 0.2]).toEqual([name, true]));
  });

  test("a whole shot on top of each other does not clip", () => {
    const speeds = [0.95, 0.3, 0.22, 0.4, 0.14, 0.2, 0.1, 0.5, 0.07, 0.16, 0.06, 0.03].map((part) => part * loudAt);
    const mix = new Float32Array(RATE);
    speeds.forEach((speed, n) => {
      const [name, volume] = touchSound(game, { type: "hit", speed, count: 1 });
      const from = Math.floor((n * 26 * RATE) / 1000); // no two come nearer than this
      made[name].forEach((value, i) => {
        mix[from + i] += value * volume;
      });
    });
    expect(peakOf(mix)).toBeLessThan(0.98);
  });

  test("whatever happens on the table, there is a sound for it", () => {
    const names = [1, 400, 700, 1000].map((power) => shotSound(game, power));
    ["hit", "wall", "pocket"].forEach((type) =>
      [0, 60, 800, 2000, 4000, 7500].forEach((speed) => [undefined, 1, 40].forEach((count) => names.push(touchSound(game, { type, speed, count })))),
    );
    names.forEach(([name, volume]) => {
      expect(SOUND_NAMES).toContain(name);
      expect(volume).toBeGreaterThan(0.1);
      expect(volume).toBeLessThanOrEqual(1);
    });
    Object.values(VOICES).flat().forEach((name) => expect(SOUND_NAMES).toContain(name));
    expect([names[0][0], names[3][0]]).toEqual([shot, `${shot}_hard`]);
  });
});

test("of touches that fall together the loudest is heard, and it knows how many there were", () => {
  const events = [
    { t: 0, type: "cue", speed: 900 },
    { t: 10, type: "hit", speed: 300 },
    { t: 12, type: "hit", speed: 900 },
    { t: 20, type: "wall", speed: 500 },
    { t: 21, type: "pocket", speed: 10 },
    { t: 60, type: "hit", speed: 20 },
    { t: 90, type: "hit", speed: 80 },
  ];
  expect(worthHearing(events, 45, 28, 40).map(({ t, type, speed, count }) => [t, type, speed, count])).toEqual([
    [10, "hit", 900, 3],
    [21, "pocket", 10, 1],
    [90, "hit", 80, 1],
  ]);
  expect(events[1]).toEqual({ t: 10, type: "hit", speed: 300 }); // the shot itself stays as it was
  const many = Array.from({ length: 60 }, (_, i) => ({ t: i * 50, type: i % 20 ? "hit" : "pocket", speed: 100 + i }));
  const heard = worthHearing(many, 45, 28, 12);
  expect(heard.filter(({ type }) => type === "pocket")).toHaveLength(3);
  expect(heard.length).toBeLessThanOrEqual(15);
});

// See pages/carrom/__tests__/sharedFiles.test.js.
test.each(fs.readdirSync(DIR).filter((file) => file.endsWith(".js")))("the website's build adds no import to %s", (file) => {
  [{ browserslistEnv: "production" }, { plugins: [require.resolve("@babel/plugin-transform-destructuring")] }].forEach((options) => {
    const { code } = transformSync(fs.readFileSync(path.join(DIR, file), "utf8"), {
      filename: path.join(DIR, file),
      babelrc: false,
      configFile: false,
      envName: "production",
      ...options,
      presets: [require.resolve("babel-preset-react-app")],
      caller: { name: "babel-loader", supportsStaticESM: true },
    });
    expect(code.match(/^\s*import\s.*$/gm)).toBeNull();
  });
});
