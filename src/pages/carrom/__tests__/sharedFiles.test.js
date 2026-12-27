/** @jest-environment node */
// The files shared with the server and the app are CommonJS. When the website's
// build has to add an import to one (for {...spread} of an object, say), webpack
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

test.each(shared)("the build adds no import to %s", (file) => {
  const filename = path.join(LIB, file);
  const { code } = transformSync(fs.readFileSync(filename, "utf8"), {
    filename,
    babelrc: false,
    configFile: false,
    envName: "production",
    presets: [require.resolve("babel-preset-react-app")],
    caller: { name: "babel-loader", supportsStaticESM: true },
  });
  expect(code.match(/^\s*import\s.*$/gm)).toBeNull();
});
