// Runs after `react-scripts build`. Renders the public pages that logged-out
// visitors land on (/, /about and /download-app) to static HTML, plus a minified copy of
// their stylesheet, into build/prerender/. server.js puts both into the
// HTML it serves so the first paint needs no JavaScript or CSS download;
// React (PublicApp) then hydrates that markup instead of re-creating it.
process.env.BABEL_ENV = "test"; // babel-preset-react-app: CommonJS for Node
process.env.NODE_ENV = "test"; // matching React build (the preset emits jsxDEV)

const fs = require("fs");
const path = require("path");
const Module = require("module");
const babel = require("@babel/core");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src");
const OUT = path.join(ROOT, "build", "prerender");

const compile = (module, filename) => {
  const { code } = babel.transformFileSync(filename, {
    babelrc: false,
    configFile: false,
    presets: [[require.resolve("babel-preset-react-app"), { runtime: "automatic" }]],
  });
  module._compile(code, filename);
};
const defaultJs = Module._extensions[".js"];
for (const ext of [".js", ".jsx"]) {
  Module._extensions[ext] = (module, filename) =>
    filename.startsWith(SRC) ? compile(module, filename) : defaultJs(module, filename);
}
for (const ext of [".css", ".scss"]) Module._extensions[ext] = () => {};

const React = require("react");
const { renderToString } = require("react-dom/server");
const { StaticRouter } = require("react-router-dom/server");

const render = (location, file) => {
  const mod = require(path.join(SRC, file));
  const Page = mod.default || mod;
  // renderToString (not StaticMarkup) so index.js can hydrate it in place.
  return renderToString(
    React.createElement(StaticRouter, { location }, React.createElement(Page))
  );
};

const minifyCss = (css) =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{}:;,>])\s*/g, "$1")
    .replace(/;}/g, "}")
    .trim();

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "home.html"), render("/", "components/LandingPage.jsx"));
fs.writeFileSync(path.join(OUT, "about.html"), render("/about", "pages/AboutConnect.js"));
// The animated logo alone, for the profile pages server.js writes itself.
fs.writeFileSync(
  path.join(OUT, "logo.html"),
  renderToString(
    React.createElement(require(path.join(SRC, "partials", "header", "BrandLogo.js")).default, {
      idBase: "profile",
    })
  )
);
{
  const { ABOUT_JSON_LD, JSON_LD_ID } = require(path.join(SRC, "pages", "AboutConnect.js"));
  fs.writeFileSync(
    path.join(OUT, "about.head.html"),
    `<script type="application/ld+json" id="${JSON_LD_ID}">${JSON.stringify(ABOUT_JSON_LD).replace(/</g, "\\u003c")}</script>`
  );
}
// /download-app lives in the full app, which replaces this markup (no
// hydration), so it only has to read right to crawlers and on first paint.
fs.writeFileSync(path.join(OUT, "download.html"), render("/download-app", "pages/DownloadApp.js"));
{
  const { DOWNLOAD_JSON_LD, JSON_LD_ID } = require(path.join(SRC, "pages", "DownloadApp.js"));
  const css = fs.readFileSync(path.join(SRC, "pages", "DownloadApp.css"), "utf8");
  fs.writeFileSync(
    path.join(OUT, "download.head.html"),
    `<script type="application/ld+json" id="${JSON_LD_ID}">${JSON.stringify(DOWNLOAD_JSON_LD).replace(/</g, "\\u003c")}</script>` +
      `<style>${minifyCss(css)}</style>`
  );
}
// The legal pages, also replaced by the full app. File name = route.
for (const [route, file] of Object.entries({
  "privacy-policy": "PrivacyPolicy",
  "terms-of-service": "TermsOfService",
  "delete-account": "DeleteAccount",
  "child-safety": "ChildSafety",
})) {
  fs.writeFileSync(path.join(OUT, `${route}.html`), render(`/${route}`, `pages/legal/${file}.js`));
}
fs.writeFileSync(
  path.join(OUT, "legal.css"),
  minifyCss(fs.readFileSync(path.join(SRC, "pages", "legal", "Legal.css"), "utf8"))
);
fs.writeFileSync(
  path.join(OUT, "public.css"),
  minifyCss(
    [path.join("partials", "header", "BrandLogo.css"), path.join("components", "LandingPage.css")]
      .map((f) => fs.readFileSync(path.join(SRC, f), "utf8"))
      .join("\n")
  )
);
console.log("Pre-rendered /, /about, /download-app and the legal pages into build/prerender/");
