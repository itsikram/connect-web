// Run: node --test scripts/server-html.test.js
// The website server puts profile text written by users into the page. These
// tests start a copy of server.js next to a small build folder and a stand-in
// API, and check that such text stays text. SERVER_JS=<file> tests another copy.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { spawn } = require("child_process");

const root = path.join(__dirname, "..");
const profiles = {
  // Every pattern String.replace expands, plus quotes and tags.
  patterns: { name: "$&x$1$2$`$'", bio: "$2 data-injected=1 $& ' \" <b>", profilePic: "$2 data-injected=1 x=$2", coverPic: "https://x.test/a.png?$2 data-injected=1" },
  cover: { name: "Cover", bio: "", profilePic: "", coverPic: 'https://x.test/a.png");position:fixed;inset:0;x:url("' },
  scheme: { name: "Scheme", bio: "", profilePic: "", coverPic: "javascript:void(0)" },
  normal: { name: "Rahim O'Neil & Co $5", bio: "Costs $5", profilePic: "https://x.test/me.png", coverPic: "/image/cover (1).jpg" },
};
let dir, api, site, port;

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
const get = (url, headers = {}) =>
  new Promise((resolve, reject) => {
    const target = new URL(url);
    http.get({ host: target.hostname, port: target.port, path: url.slice(target.origin.length), agent: false, headers }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on("error", reject);
  });

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "connect-web-"));
  fs.mkdirSync(path.join(dir, "build"));
  fs.copyFileSync(process.env.SERVER_JS || path.join(root, "server.js"), path.join(dir, "server.js"));
  // Attributes on one line, as the production build writes them.
  const page = fs.readFileSync(path.join(root, "public/index.html"), "utf8").replace(/<(meta|link)\s+([^>]*?)\s*\/?>/g, (_, tag, attrs) => `<${tag} ${attrs.replace(/\s+/g, " ")}/>`);
  fs.writeFileSync(path.join(dir, "build/index.html"), page);
  api = http.createServer((req, res) => {
    const username = decodeURIComponent(req.url.split("/").pop());
    const profile = req.url.startsWith("/api/profile/public/") && profiles[username];
    res.writeHead(profile ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(profile ? { username, indexable: true, ...profile } : {}));
  });
  const apiPort = await listen(api);
  const probe = http.createServer();
  port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  site = spawn(process.execPath, ["server.js"], { cwd: dir, env: { ...process.env, PORT: String(port), PORTFOLIO_API_BASES: `http://127.0.0.1:${apiPort}`, APPLE_TEAM_ID: "" }, stdio: ["ignore", "pipe", "ignore"] });
  await new Promise((resolve) => site.stdout.once("data", resolve));
});
after(async () => {
  // Windows cannot delete the folder while the server still runs in it.
  if (site && site.exitCode === null && site.signalCode === null) {
    const stopped = new Promise((resolve) => site.once("exit", resolve));
    site.kill();
    await stopped;
  }
  api?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

// Only the tags of the page, without quoted attribute values and scripts: text
// from a profile may show between tags, but must never appear inside one.
const tagsOf = (html) => html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/"[^"]*"/g, '""').match(/<[^>]*>/g).join("\n");

test("replacement patterns in a profile stay plain text", async () => {
  const { status, body } = await get(`http://127.0.0.1:${port}/patterns`);
  assert.equal(status, 200);
  assert.equal(body.match(/<title>/g).length, 1);
  assert.equal(body.match(/<\/title>/g).length, 1);
  assert.doesNotMatch(tagsOf(body), /data-injected/);
  assert.match(body, /<meta property="og:image" content="\$2 data-injected=1 x=\$2"/);
});

test("a cover address cannot add its own page styling", async () => {
  const { body } = await get(`http://127.0.0.1:${port}/cover`);
  const style = /public-profile-cover" style="([^"]*)"/.exec(body)[1].replace(/&quot;/g, '"');
  assert.match(style, /^background-image:url\("[^"]*"\)$/);
  assert.doesNotMatch((await get(`http://127.0.0.1:${port}/scheme`)).body, /background-image/);
});

test("ordinary names and pictures still show correctly", async () => {
  const { body } = await get(`http://127.0.0.1:${port}/normal`);
  assert.match(body, /<title>Rahim O&#39;Neil &amp; Co \$5 \(@normal\) on Connect BD<\/title>/);
  assert.match(body, /<link rel="canonical" href="https:\/\/connect-bd\.online\/normal"/);
  assert.match(body, /content="https:\/\/x\.test\/me\.png"/);
  assert.match(body, /url\(&quot;\/image\/cover%20\(1\)\.jpg&quot;\)/);
  assert.match((await get(`http://127.0.0.1:${port}/login`)).body, /<title>Login \| Connect BD by Ikramul<\/title>/);
});

test("a NUL byte in the address is refused and the site keeps running", async () => {
  assert.equal((await get(`http://127.0.0.1:${port}/%00`)).status, 400);
  assert.equal((await get(`http://127.0.0.1:${port}/login`)).status, 200);
});

test("no page may run event handlers written into it, and none contains any", async () => {
  for (const url of ["/", "/normal", "/login", "/missing.js"]) {
    const { headers, body } = await get(`http://127.0.0.1:${port}${url}`);
    const policy = headers["content-security-policy"];
    for (const rule of ["script-src-attr 'none'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'self'"]) assert.ok(policy.includes(rule), `${url}: ${rule}`);
    if (!url.endsWith(".js")) assert.doesNotMatch(tagsOf(body), /\son[a-z]+=/i, url);
  }
});

test("scripts written into the page run for visitors only", () => {
  const code = fs.readFileSync(path.join(root, "public/security-headers.js"), "utf8");
  const scriptRules = (hostname, session) => {
    const head = [];
    const storage = (value) => ({ getItem: (key) => (key === "user" ? value : null) });
    vm.runInNewContext(code, {
      window: { location: { hostname }, addEventListener() {} },
      document: { querySelector: () => null, createElement: () => ({}), head: { appendChild: (node) => head.push(node) } },
      localStorage: storage(session ? JSON.stringify({ accessToken: "t" }) : null),
      sessionStorage: storage(null),
      console: { log() {} },
    });
    return /script-src ([^;]*);/.exec(head[0].content)[1].split(" ");
  };
  const visitor = scriptRules("connect-bd.online", false);
  assert.ok(visitor.includes("'unsafe-inline'") && visitor.includes("https://www.googletagmanager.com"));
  const signedIn = scriptRules("connect-bd.online", true);
  assert.ok(!signedIn.includes("'unsafe-inline'") && !signedIn.some((rule) => /ads|doubleclick|tagmanager/.test(rule)));
  // A whole CDN would serve anybody's script.
  for (const rules of [visitor, signedIn]) assert.ok(!rules.includes("https://cdn.jsdelivr.net"));
  assert.ok(scriptRules("localhost", true).includes("'unsafe-inline'"), "the development server");
});

// Android accepts the file only from the address itself, never after a redirect.
test("tells Android which apps may open links, on both hosts", async () => {
  for (const host of ["connect-bd.online", "www.connect-bd.online"]) {
    const { status, headers, body } = await get(`http://127.0.0.1:${port}/.well-known/assetlinks.json`, { Host: host });
    assert.equal(status, 200, host);
    assert.equal(headers["content-type"], "application/json");
    const apps = JSON.parse(body);
    assert.deepEqual(apps.map((app) => app.target.package_name), ["com.connect.app", "online.connectbd.app"]);
    for (const { relation, target } of apps) {
      assert.deepEqual(relation, ["delegate_permission/common.handle_all_urls"]);
      assert.equal(target.namespace, "android_app");
      assert.ok(target.sha256_cert_fingerprints.length > 0);
      for (const key of target.sha256_cert_fingerprints) assert.match(key, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    }
  }
  const page = await get(`http://127.0.0.1:${port}/login`, { Host: "www.connect-bd.online" });
  assert.equal(page.status, 301);
  assert.equal(page.headers.location, "https://connect-bd.online/login");
});

test("tells iPhones nothing until the Apple team is known", async () => {
  assert.equal((await get(`http://127.0.0.1:${port}/.well-known/apple-app-site-association`)).status, 404);
  const source = fs.readFileSync(process.env.SERVER_JS || path.join(root, "server.js"), "utf8");
  const start = source.indexOf("const APPLE_TEAM_ID");
  const code = source.slice(start, source.indexOf("const sendAppLinkFile"));
  const files = (team) => vm.runInNewContext(`const ANDROID_APPS = []; ${code} APP_LINK_FILES`, { process: { env: { APPLE_TEAM_ID: team } } });
  const answer = files("ABCDE12345")["/.well-known/apple-app-site-association"];
  assert.equal(answer.applinks.details[0].appIDs[0], "ABCDE12345.com.connect.app");
  assert.ok(!files("not a team")["/.well-known/apple-app-site-association"]);
});
