// The files shared with the server and the app are CommonJS. When the website's
// build has to add an import to one, webpack takes it for an ES module and its
// module.exports is lost. Jest compiles in another way and doesn't notice.
const fs = require("fs");
const path = require("path");
const { transformSync } = require("@babel/core");

const LIB = path.join(__dirname, "../lib");
const SERVER = path.join(__dirname, "../../../../../server/sockets/parlor");
const FROM_SERVER = ["core.js", "police.js", "callbreak.js", "pool.js", "poolPhysics.js"];
const files = fs.readdirSync(LIB).filter((file) => file.endsWith(".js"));

test("the shared files are there", () => {
  expect(files).toEqual(expect.arrayContaining(FROM_SERVER.concat(["device.js", "cards.js", "words.js", "sounds.js"])));
});

(fs.existsSync(SERVER) ? test : test.skip).each(FROM_SERVER)("%s is the server's, byte for byte", (file) => {
  expect(fs.readFileSync(path.join(LIB, file)).equals(fs.readFileSync(path.join(SERVER, file)))).toBe(true);
});

test.each(files)("the website's build adds no import to %s", (file) => {
  const filename = path.join(LIB, file);
  const { code } = transformSync(fs.readFileSync(filename, "utf8"), {
    filename,
    babelrc: false,
    configFile: false,
    envName: "production",
    browserslistEnv: "production",
    presets: [require.resolve("babel-preset-react-app")],
    caller: { name: "babel-loader", supportsStaticESM: true },
  });
  expect(code.match(/^\s*import\s.*$/gm)).toBeNull();
});

test("every sound of every game can be made", () => {
  const { GAME_SOUNDS, SOUND_NAMES, renderSound } = require("../lib/sounds");
  Object.values(GAME_SOUNDS).forEach((names) => names.forEach((name) => expect(SOUND_NAMES).toContain(name)));
  SOUND_NAMES.forEach((name) => {
    const samples = renderSound(name, 8000);
    const loudest = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(loudest).toBeGreaterThan(0.05);
    expect(loudest).toBeLessThanOrEqual(1);
  });
});
