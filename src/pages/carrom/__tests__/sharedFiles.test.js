// The files shared with the server and the app are CommonJS. When the website's
// build has to add an import to one (for {...spread} of an object, or for
// const [x, y] = spot), webpack
// takes it for an ES module: its module.exports is lost and the whole site
// doesn't build. Jest compiles in another way and doesn't notice.
const fs = require("fs");
const path = require("path");
const { transformSync } = require("@babel/core");

const LIB = path.join(__dirname, "../lib");
const shared = fs.readdirSync(LIB).filter((file) => fs.readFileSync(path.join(LIB, file), "utf8").includes("module.exports"));

test("there are shared files to look at", () => {
  expect(shared).toEqual(expect.arrayContaining(["art.js", "bot.js", "physics.js", "rules.js", "tableFeed.js", "words.js"]));
});

// The real build aims at the browsers in package.json, not at the ones jest uses.
// Unpacking is switched on by hand as well: whether they need it changes with
// every update of Babel and its browser data.
const BROWSERS = [
  ["the browsers of the website", { browserslistEnv: "production" }],
  ["browsers that cannot unpack", { plugins: [require.resolve("@babel/plugin-transform-destructuring")] }],
];
const cases = shared.flatMap((file) => BROWSERS.map(([name, options]) => [file, name, options]));

test.each(cases)("the build adds no import to %s for %s", (file, _name, options) => {
  const filename = path.join(LIB, file);
  const { code } = transformSync(fs.readFileSync(filename, "utf8"), {
    filename,
    babelrc: false,
    configFile: false,
    envName: "production",
    ...options,
    presets: [require.resolve("babel-preset-react-app")],
    caller: { name: "babel-loader", supportsStaticESM: true },
  });
  expect(code.match(/^\s*import\s.*$/gm)).toBeNull();
});
