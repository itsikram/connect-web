// Production server for the built React app (used by GoDaddy Node.js
// Hosting via `npm start`). Serves ./build and falls back to index.html for
// client-side routes. Local development uses `npm run dev`.
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const BUILD_DIR = path.join(__dirname, "build");
const INDEX_HTML = path.join(BUILD_DIR, "index.html");
const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wasm": "application/wasm",
  ".pdf": "application/pdf",
  ".bin": "application/octet-stream",
  ".mobileconfig": "application/x-apple-aspen-config",
};

const COMPRESSIBLE = /^(text\/|application\/(javascript|json|xml|wasm)|image\/svg)/;

const acceptsGzip = (req) => /\bgzip\b/.test(req.headers["accept-encoding"] || "");

const acceptsBrotli = (req) => /\bbr\b/.test(req.headers["accept-encoding"] || "");

// Hashed bundles under /static never change, so compress each one once with
// Brotli (smaller than gzip) and keep it in memory. Until it is ready, the
// file streams gzipped as before.
const brotliCache = new Map(); // filePath -> { mtimeMs, buf } (buf null = pending)
const cachedBrotli = (filePath, mtimeMs) => {
  const hit = brotliCache.get(filePath);
  if (hit && hit.mtimeMs === mtimeMs) return hit.buf;
  brotliCache.set(filePath, { mtimeMs, buf: null });
  fs.readFile(filePath, (err, raw) => {
    if (err) return brotliCache.delete(filePath);
    zlib.brotliCompress(
      raw,
      { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 10 } },
      (e, buf) => {
        if (e) brotliCache.delete(filePath);
        else brotliCache.set(filePath, { mtimeMs, buf });
      }
    );
  });
  return null;
};

const sendFile = (req, res, filePath, cacheControl, stat) => {
  const type =
    MIME_TYPES[path.extname(filePath).toLowerCase()] ||
    "application/octet-stream";
  const headers = { "Content-Type": type, "Cache-Control": cacheControl };
  if (stat && COMPRESSIBLE.test(type) && acceptsBrotli(req)) {
    const br = cachedBrotli(filePath, stat.mtimeMs);
    if (br) {
      headers["Content-Encoding"] = "br";
      headers["Content-Length"] = br.length;
      headers.Vary = "Accept-Encoding";
      res.writeHead(200, headers);
      return res.end(req.method === "HEAD" ? undefined : br);
    }
  }
  const gzip = COMPRESSIBLE.test(type) && acceptsGzip(req);
  if (gzip) {
    headers["Content-Encoding"] = "gzip";
    headers.Vary = "Accept-Encoding";
  }
  res.writeHead(200, headers);
  if (req.method === "HEAD") return res.end();
  const stream = fs.createReadStream(filePath);
  // Without a listener a read error (e.g. a file replaced during a deploy)
  // would take the whole process down.
  stream.on("error", () => res.destroy());
  (gzip ? stream.pipe(zlib.createGzip()) : stream).pipe(res);
};

// --- SEO: per-route <head> for crawlers and link previews -----------------
// The app is client-rendered, so without this every URL would serve the
// homepage title/description/canonical until JS runs. Social crawlers
// (Facebook, WhatsApp, X, LinkedIn) never run JS, and Google indexes the raw
// HTML first. Keep these in sync with seoPages in src/pages/Main.js and
// src/pages/portfolio/portfolioSeo.js (those still update the head client-side).
const SITE_URL = "https://connect-bd.online";
const PORTFOLIO_IMAGE = `${SITE_URL}/assets/images/portfolio-pp.png`;

const PUBLIC_PAGES = {
  "/": {
    title: "Connect BD – Free Social Media & Video Call App by Ikramul",
    description:
      "Connect BD is a free social media app by Ikramul. Chat, make video and voice calls, share posts and stories, and join communities on web, Android and iPhone.",
  },
  "/login": {
    title: "Login | Connect BD by Ikramul",
    description:
      "Sign in to Connect BD by Ikramul to chat, share moments, and stay connected with connects and communities in Bangladesh.",
  },
  "/signup": {
    title: "Sign Up | Connect BD by Ikramul",
    description:
      "Create your Connect BD account today and start building your network on the leading social media app for Bangladesh users.",
  },
  "/forgot-password": {
    title: "Reset Password | Connect BD",
    description:
      "Reset your Connect BD password and get back to messaging, sharing, and calling your connects on the Connect social media app.",
  },
  "/download-app": {
    title: "Connect Download – Get the Connect App for Android & iPhone",
    description:
      "Connect Download: get the free Connect App (Connect BD) for Android, iPhone and iPad. Chat, HD video calls, posts and communities. Install in minutes.",
  },
  "/about": {
    title: "About Connect – Connect BD Social Media App by Ikramul",
    description:
      "About Connect (Connect BD): the free social media app by Ikramul for chat, video calls, posts and communities. Learn who built the Connect App and how to use Connect online.",
  },
  "/privacy-policy": {
    title: "Privacy Policy | Connect BD",
    description:
      "How Connect BD collects, uses, shares and protects your information when you use the Connect website and mobile apps.",
  },
  "/terms-of-service": {
    title: "Terms of Service | Connect BD",
    description:
      "The terms and rules for using Connect BD, the social media app for messaging, video calls, sharing moments and communities.",
  },
  "/delete-account": {
    title: "Delete your account | Connect BD",
    description:
      "How to delete your Connect BD account in the app or on the website, and what is deleted with it.",
  },
  "/child-safety": {
    title: "Child safety standards | Connect BD",
    description:
      "Connect BD's standards against child sexual abuse and exploitation, how to report it, and what we do about it.",
  },
  // Aliases render the same pages; canonical points Google at one URL.
  "/privacy": { alias: "/privacy-policy" },
  "/terms": { alias: "/terms-of-service" },
  "/portfolio": {
    title: "Md Ikram (Programmer Ikram) – WordPress Developer & Software Engineer",
    description:
      "Md Ikram (Ikramul Islam), known as Programmer Ikram, is a WordPress Developer and Senior Software Developer from Bangladesh building WordPress, MERN Stack and React Native apps.",
    image: PORTFOLIO_IMAGE,
    ogType: "profile",
  },
  "/portfolio/about": {
    title: "About Md Ikram – Programmer Ikram, WordPress & MERN Developer",
    description:
      "About Md Ikram (Ikramul Islam / Programmer Ikram): a WordPress Developer and Senior Software Developer from Munshiganj, Bangladesh, with 5+ years of experience.",
    image: PORTFOLIO_IMAGE,
    ogType: "profile",
  },
  "/portfolio/resume": {
    title: "Md Ikram Resume – WordPress Developer & Senior Software Developer",
    description:
      "Resume of Md Ikram (Programmer Ikram, Ikramul Islam): WordPress development, MERN Stack and React Native experience, skills and education.",
    image: PORTFOLIO_IMAGE,
    ogType: "profile",
  },
  "/portfolio/blogs": {
    title: "Blog by Programmer Ikram (Md Ikram) – WordPress, React & MERN",
    description:
      "Articles by Md Ikram (Programmer Ikram) on WordPress development, React, React Native and the MERN Stack.",
    image: PORTFOLIO_IMAGE,
  },
  "/portfolio/contact": {
    title: "Contact Md Ikram – Hire a WordPress Developer in Bangladesh",
    description:
      "Hire Md Ikram (Programmer Ikram / Ikramul Islam) for WordPress websites, custom themes and plugins, MERN Stack and React Native apps.",
    image: PORTFOLIO_IMAGE,
  },
};

// --- SEO: structured data that belongs to one page --------------------------
// index.html carries only the site-wide Organization + WebSite graph. What a
// page is *about* goes here, so the homepage is not also marked up as the
// developer's profile and portfolio pages are not marked up as the app.
const PERSON_ID = `${SITE_URL}/portfolio/#person`;
const PERSON_JSON_LD = {
  "@type": "Person",
  "@id": PERSON_ID,
  name: "Md Ikram",
  alternateName: ["Ikramul Islam", "Md Ikramul", "Programmer Ikram"],
  url: `${SITE_URL}/portfolio`,
  image: PORTFOLIO_IMAGE,
  jobTitle: "Senior Software Developer",
  description:
    "Md Ikram (Ikramul Islam) is a Senior Software Developer from Munshiganj, Bangladesh, specializing in WordPress, MERN Stack, and React Native.",
  address: {
    "@type": "PostalAddress",
    addressLocality: "Munshiganj",
    addressCountry: "Bangladesh",
  },
  sameAs: [
    "https://www.linkedin.com/in/ikramul-islam-38a484260/",
    "https://github.com/itsikram",
    "https://facebook.com/programmerikram",
  ],
  knowsAbout: ["WordPress", "MERN Stack", "React", "React Native", "JavaScript", "Web Development"],
};

// Keep the page types in sync with buildPortfolioJsonLd in
// src/pages/portfolio/portfolioSeo.js (it adds the same graph client-side).
const PORTFOLIO_PAGE_TYPES = {
  "/portfolio": "ProfilePage",
  "/portfolio/about": "ProfilePage",
  "/portfolio/resume": "ProfilePage",
  "/portfolio/blogs": "CollectionPage",
  "/portfolio/contact": "ContactPage",
};
const PORTFOLIO_CRUMBS = {
  "/portfolio/about": "About",
  "/portfolio/resume": "Resume",
  "/portfolio/blogs": "Blog",
  "/portfolio/contact": "Contact",
};

const jsonLdFor = (route, page, url) => {
  if (route === "/") {
    return {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "WebPage",
          "@id": `${url}#webpage`,
          url,
          name: page.title,
          description: page.description,
          inLanguage: "en",
          isPartOf: { "@id": `${SITE_URL}/#website` },
          about: { "@id": `${SITE_URL}/#app` },
          primaryImageOfPage: `${SITE_URL}/logo512.png`,
        },
        {
          "@type": "WebApplication",
          "@id": `${SITE_URL}/#app`,
          name: "Connect BD",
          alternateName: ["Connect", "Connect App"],
          url,
          description: page.description,
          applicationCategory: "SocialNetworkingApplication",
          operatingSystem: "Web, Android, iOS",
          browserRequirements: "Requires JavaScript",
          image: `${SITE_URL}/logo512.png`,
          featureList: [
            "Messaging",
            "Video and voice calls",
            "Posts and stories",
            "Groups and communities",
            "Photo and video sharing",
          ],
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
          author: { "@id": PERSON_ID },
          publisher: { "@id": `${SITE_URL}/#organization` },
        },
      ],
    };
  }
  const pageType = PORTFOLIO_PAGE_TYPES[route];
  if (!pageType) return null;
  const crumbs = [
    { "@type": "ListItem", position: 1, name: "Connect BD", item: `${SITE_URL}/` },
    { "@type": "ListItem", position: 2, name: "Md Ikram", item: `${SITE_URL}/portfolio` },
  ];
  if (PORTFOLIO_CRUMBS[route]) {
    crumbs.push({ "@type": "ListItem", position: 3, name: PORTFOLIO_CRUMBS[route], item: url });
  }
  const webPage = {
    "@type": pageType,
    "@id": `${url}#webpage`,
    url,
    name: page.title,
    description: page.description,
    inLanguage: "en",
    isPartOf: { "@id": `${SITE_URL}/#website` },
    about: { "@id": PERSON_ID },
    breadcrumb: { "@id": `${url}#breadcrumb` },
  };
  if (pageType === "ProfilePage") webPage.mainEntity = { "@id": PERSON_ID };
  return {
    "@context": "https://schema.org",
    "@graph": [
      PERSON_JSON_LD,
      webPage,
      { "@type": "BreadcrumbList", "@id": `${url}#breadcrumb`, itemListElement: crumbs },
    ],
  };
};

const jsonLdScript = (data) =>
  data
    ? `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`
    : "";

// Everything else (feeds, profiles, messages, settings, reset links...) is
// behind login and only renders a login redirect to crawlers, so keep it out
// of the index instead of letting Google see hundreds of duplicate pages.
const NOINDEX_ROBOTS = "noindex, follow";

const escapeAttr = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/'/g, "&#39;");

// Text that comes from data must go into the page through a replacement
// FUNCTION, never a replacement string: in a string, `$&`, `$1` and `$2` are
// expanded after the escaping, so a profile name holding them could break out
// of its tag and run script for everyone who opens the page.
const setMeta = (html, attr, key, value) =>
  html.replace(
    new RegExp(`(<meta ${attr}="${key}" content=")[^"]*(")`),
    (_, before, after) => before + escapeAttr(value) + after
  );
const setTitle = (html, title) =>
  html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeAttr(title)}</title>`);
const setCanonical = (html, url) =>
  html.replace(
    /(<link rel="canonical" href=")[^"]*(")/,
    (_, before, after) => before + escapeAttr(url) + after
  );

let indexCache = { mtimeMs: 0, html: "" };
const readIndexHtml = () => {
  const { mtimeMs } = fs.statSync(INDEX_HTML);
  if (mtimeMs !== indexCache.mtimeMs) {
    indexCache = { mtimeMs, html: fs.readFileSync(INDEX_HTML, "utf8") };
  }
  return indexCache.html;
};

// --- Speed: instant first paint for public pages ---------------------------
// `npm run build` pre-renders / and /about (scripts/prerender-public.js). We
// serve that markup inside #root with its CSS inlined, so the page paints
// from the HTML alone; the small PublicApp bundle then takes over. Visitors
// who are logged in never see it: the inline script hides it before paint
// and the full app replaces it.
const PRERENDER_DIR = path.join(BUILD_DIR, "prerender");
const textCache = new Map(); // file -> { mtimeMs, text }
const readBuildText = (file) => {
  try {
    const { mtimeMs } = fs.statSync(file);
    const hit = textCache.get(file);
    if (hit && hit.mtimeMs === mtimeMs) return hit.text;
    const text = fs.readFileSync(file, "utf8");
    textCache.set(file, { mtimeMs, text });
    return text;
  } catch (_) {
    return null;
  }
};

// route -> pre-rendered markup (+ optional <head> tags) in build/prerender/
const PRERENDERED = {
  "/": { body: "home.html" },
  "/about": { body: "about.html", head: "about.head.html" },
};

const LEGAL_PAGES = new Set(["/privacy-policy", "/terms-of-service", "/delete-account", "/child-safety"]);

const SESSION_CHECK =
  '<script>try{var u=JSON.parse(localStorage.getItem("user")||sessionStorage.getItem("user")||"null");' +
  'if(u&&(u.accessToken||u.refreshToken))document.documentElement.classList.add("has-session")}catch(e){}</script>';

// These pages are complete as HTML, so the app bundle waits for the first
// sign of a visitor (scroll, tap, key, mouse) instead of competing with the
// first paint on slow phones. Logged-in visitors need the full app at once.
const INTERACTION_EVENTS = ["pointerdown", "keydown", "touchstart", "scroll", "mousemove", "focusin"];
const deferredAppLoader = (src) =>
  `<script>(function(){var ev=${JSON.stringify(INTERACTION_EVENTS)},done=0;` +
  `function go(){if(done)return;done=1;ev.forEach(function(e){removeEventListener(e,go,true)});` +
  `var s=document.createElement("script");s.src=${JSON.stringify(src)};document.head.appendChild(s)}` +
  `if(document.documentElement.classList.contains("has-session"))go();` +
  `else ev.forEach(function(e){addEventListener(e,go,{capture:true,passive:true})})})()</script>`;

// opts.hydrate: markup is the exact React output (pre-rendered), so index.js
// hydrates it; otherwise (profiles) React replaces it. opts.head: extra tags.
const withPublicShell = (html, markup, opts = {}) => {
  const css = readBuildText(path.join(PRERENDER_DIR, "public.css"));
  if (!css || !markup) return html;
  let loader = "";
  html = html.replace(
    /<script defer="defer" src="(\/static\/js\/main\.[0-9a-f]+\.js)"><\/script>/,
    (_, src) => {
      loader = deferredAppLoader(src);
      return "";
    }
  );
  return html
    // A late web-font swap re-lays out the page and moves LCP; these pages
    // use Inter only if it is already there (cached) at first paint.
    .replace(/(fonts\.googleapis\.com\/css2\?[^"']*display=)swap/g, "$1optional")
    .replace(
      /<meta name="viewport" content="[^"]*"\s*\/?>/,
      '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
    )
    .replace(
      "</head>",
      () => `${opts.head || ""}${SESSION_CHECK}${loader}<style>${css}.has-session [data-prerender]{display:none}</style></head>`
    )
    .replace(
      '<div id="root"></div>',
      () => `<div id="root"><div data-prerender${opts.hydrate ? '="hydrate"' : ""}>${markup}</div></div>`
    );
};

const renderIndexHtml = (pathname) => {
  const requested = pathname.replace(/\/+$/, "") || "/";
  const route = PUBLIC_PAGES[requested]?.alias || requested;
  const page = PUBLIC_PAGES[route];
  let html = readIndexHtml();
  if (!page) {
    return {
      html: setMeta(html, "name", "robots", NOINDEX_ROBOTS),
      robots: NOINDEX_ROBOTS,
    };
  }
  const url = route === "/" ? `${SITE_URL}/` : `${SITE_URL}${route}`;
  html = setCanonical(setTitle(html, page.title), url);
  html = setMeta(html, "name", "description", page.description);
  html = setMeta(html, "property", "og:url", url);
  html = setMeta(html, "property", "og:title", page.title);
  html = setMeta(html, "property", "og:description", page.description);
  html = setMeta(html, "name", "twitter:url", url);
  html = setMeta(html, "name", "twitter:title", page.title);
  html = setMeta(html, "name", "twitter:description", page.description);
  if (page.ogType) html = setMeta(html, "property", "og:type", page.ogType);
  if (page.image) {
    html = setMeta(html, "property", "og:image", page.image);
    html = setMeta(html, "name", "twitter:image", page.image);
  }
  const jsonLd = jsonLdScript(jsonLdFor(route, page, url));
  if (jsonLd) html = html.replace("</head>", () => `${jsonLd}</head>`);
  const pre = PRERENDERED[route];
  if (pre) {
    html = withPublicShell(html, readBuildText(path.join(PRERENDER_DIR, pre.body)), {
      hydrate: true,
      head: pre.head ? readBuildText(path.join(PRERENDER_DIR, pre.head)) : "",
    });
  }
  if (route === "/download-app") {
    // Full-app page: the bundle loads as usual and replaces this markup.
    const body = readBuildText(path.join(PRERENDER_DIR, "download.html"));
    const head = readBuildText(path.join(PRERENDER_DIR, "download.head.html"));
    if (body && head) {
      html = html
        .replace("</head>", () => `${head}</head>`)
        .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
    }
  }
  if (LEGAL_PAGES.has(route)) {
    // Readable without JavaScript, which is how app stores and crawlers check them.
    const body = readBuildText(path.join(PRERENDER_DIR, `${route.slice(1)}.html`));
    const css = readBuildText(path.join(PRERENDER_DIR, "legal.css"));
    if (body && css) {
      html = html
        .replace("</head>", () => `<style>${css}</style></head>`)
        .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
    }
  }
  if (route.startsWith("/portfolio")) {
    const body = renderPortfolioBody(route, getPortfolioData());
    if (body) {
      html = html.replace(
        '<div id="root"></div>',
        () => `<div id="root">${body}</div>`
      );
    }
  }
  return { html, robots: null };
};

// --- SEO: static portfolio content ----------------------------------------
// Without this every /portfolio URL serves the same empty app shell, which
// Google tends to leave as "Discovered - currently not indexed". We render
// the real portfolio text (from the same /api/portfolio the app uses) into
// #root; React's createRoot replaces it as soon as the app mounts.
const PORTFOLIO_API_BASES = (
  process.env.PORTFOLIO_API_BASES ||
  "https://onlinestorefrontsigns.com"
)
  .split(",")
  .map((s) => s.trim().replace(/\/$/, ""))
  .filter(Boolean);
const PORTFOLIO_TTL_MS = 10 * 60 * 1000;

let portfolioCache = { data: null, fetchedAt: 0, refreshing: false };

const fetchJson = (url, timeoutMs) =>
  new Promise((resolve, reject) => {
    const client = url.startsWith("http:") ? http : https;
    const req = client.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (raw += c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(raw));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });

const refreshPortfolio = async () => {
  if (portfolioCache.refreshing) return;
  portfolioCache.refreshing = true;
  try {
    for (const base of PORTFOLIO_API_BASES) {
      try {
        const data = await fetchJson(`${base}/api/portfolio`, 8000);
        if (data && data.profile) {
          portfolioCache.data = data;
          portfolioCache.fetchedAt = Date.now();
          return;
        }
      } catch (_) {
        /* try the next server */
      }
    }
  } finally {
    portfolioCache.refreshing = false;
  }
};

// Never block a page on the API: serve what we have, refresh in background.
const getPortfolioData = () => {
  if (Date.now() - portfolioCache.fetchedAt > PORTFOLIO_TTL_MS) {
    refreshPortfolio();
  }
  return portfolioCache.data;
};

const esc = escapeAttr;
const list = (items) =>
  items && items.length
    ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`
    : "";

const renderPortfolioBody = (route, d) => {
  if (!d || !d.profile) return "";
  const p = d.profile;
  const name = p.name || "Md Ikram";
  const nav = `<nav aria-label="Portfolio"><a href="/portfolio">Home</a> · <a href="/portfolio/about">About</a> · <a href="/portfolio/resume">Resume</a> · <a href="/portfolio/blogs">Blog</a> · <a href="/portfolio/contact">Contact</a> · <a href="/">Connect BD</a></nav>`;
  const experience = (d.experiences || [])
    .map(
      (e) =>
        `<article><h3>${esc(e.role)} — ${esc(e.company)}</h3><p>${esc(
          e.period || ""
        )}${e.location ? ` · ${esc(e.location)}` : ""}</p>${list(e.bullets)}</article>`
    )
    .join("");
  const education = (d.education || [])
    .map(
      (e) =>
        `<article><h3>${esc(e.title)}${e.field ? ` — ${esc(e.field)}` : ""}</h3><p>${esc(
          [e.org, e.board, e.period, e.result].filter(Boolean).join(" · ")
        )}</p></article>`
    )
    .join("");
  const skills = ((d.skills && d.skills.groups) || [])
    .map((g) => `<h3>${esc(g.title)}</h3><p>${esc((g.items || []).join(", "))}</p>`)
    .join("");

  let main;
  if (route === "/portfolio/about") {
    const a = d.aboutPage || {};
    main = `<h1>${esc(a.title || `About ${name}`)}</h1><p>${esc(a.subtitle || "")}</p>
<h2>Career Objectives</h2><p>${esc(a.careerObjectives || "")}</p>
<h2>Strengths</h2>${list(a.strengths)}
<h2>Skills</h2>${skills}`;
  } else if (route === "/portfolio/resume") {
    const r = d.resumePage || {};
    main = `<h1>${esc(r.title || `Resume of ${name}`)}</h1><p>${esc(r.subtitle || "")}</p>
<h2>Work Experience</h2>${experience}<h2>Education</h2>${education}<h2>Skills</h2>${skills}`;
  } else if (route === "/portfolio/blogs") {
    const b = d.blogs || {};
    const posts = (b.posts || [])
      .map(
        (post) =>
          `<article><h2>${esc(post.title)}</h2><p>${esc(
            [post.date, post.readTime].filter(Boolean).join(" · ")
          )}</p><p>${esc(post.excerpt || "")}</p></article>`
      )
      .join("");
    main = `<h1>${esc(b.title || `Blog by ${name}`)}</h1><p>${esc(b.subtitle || "")}</p>${posts}`;
  } else if (route === "/portfolio/contact") {
    const c = d.contactPage || {};
    const s = d.social || {};
    const links = [
      ["LinkedIn", s.linkedin],
      ["GitHub", s.github],
      ["Facebook", s.facebook],
    ]
      .filter(([, href]) => href)
      .map(([label, href]) => `<li><a href="${esc(href)}" rel="me">${label}</a></li>`)
      .join("");
    main = `<h1>${esc(c.title || `Contact ${name}`)}</h1><p>${esc(c.subtitle || "")}</p>
<p>${esc(name)} — ${esc(p.jobTitle || "")}${p.locality ? `, ${esc(p.locality)}` : ""}${p.country ? `, ${esc(p.country)}` : ""}.</p>${links ? `<ul>${links}</ul>` : ""}`;
  } else {
    const h = d.hero || {};
    const projects = ((d.projects && d.projects.items) || [])
      .map((pr) => `<article><h3>${esc(pr.title)}</h3><p>${esc(pr.description || "")}</p></article>`)
      .join("");
    main = `<h1>${esc(name)} (Programmer Ikram) — WordPress Developer &amp; ${esc(p.jobTitle || "Software Developer")}</h1><p>Also known as ${esc((p.alternateNames || ["Programmer Ikram", "Ikramul Islam"]).join(", "))}. ${esc(p.tagline || "")}</p><p>${esc(h.description || "")}</p>
<h2>${esc((d.skills && d.skills.title) || "Skills")}</h2>${skills}
<h2>${esc((d.projects && d.projects.title) || "Projects")}</h2>${projects}
<h2>Work Experience</h2>${experience}`;
  }

  return `<div style="max-width:860px;margin:0 auto;padding:24px 16px;font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#e5e7eb;background:#111112">${nav}<main>${main}</main>${
    d.footerText ? `<footer><p>${esc(d.footerText)}</p></footer>` : ""
  }</div>`;
};

refreshPortfolio();

// --- SEO: public user profiles (/:username) --------------------------------
// The API's /api/profile/public/:username returns display fields only, and
// only for profiles whose posts are Public ("indexable"). Everything else
// stays noindex. First path segments used by the app itself skip the lookup.
const APP_ROUTES = new Set(
  (
    "menu wallet video-call youtube expo download-app downloads search login signup " +
    "forgot-password reset-password story post connects watch message ludo-game chess-game carrom-game chor-police-game call-break-game pool-game " +
    "media-player video-player marketplace groups yt-download camera notes tasks timer flashcards calendar " +
    "habits health rehab emotion-detector settings test-notifications privacy terms about portfolio api static " +
    "assets privacy-policy terms-of-service delete-account child-safety call face images"
  ).split(" ")
);
const USERNAME_RE = /^[A-Za-z0-9._-]{1,64}$/;
const DEFAULT_PROFILE_PIC = "/assets/images/default-profile-pic.png"; // config.json defaultProfile;
// Same markup as DefaultCover and the default avatar in src/utils/defaultImages.js.
const DEFAULT_AVATAR_SRCSET = [96, 192, 512]
  .map((size) => `/assets/images/default-profile-pic-${size}.webp ${size}w`)
  .join(", ");
const DEFAULT_COVER_HTML =
  `<picture class="default-cover-picture">` +
  `<source media="(max-width: 768px)" type="image/webp" srcset="${[480, 768, 1080]
    .map((w) => `/assets/images/default-cover-m-${w}.webp ${w}w`)
    .join(", ")}" sizes="100vw">` +
  `<source type="image/webp" srcset="${[768, 1152, 1536]
    .map((w) => `/assets/images/default-cover-${w}.webp ${w}w`)
    .join(", ")}" sizes="(max-width: 760px) 100vw, 720px">` +
  `<img src="/assets/images/default-cover.jpg" alt="" width="1536" height="512" decoding="async">` +
  `</picture>`;
const PROFILE_TTL_MS = 5 * 60 * 1000;
const PROFILE_CACHE_MAX = 5000;
const profileCache = new Map(); // username -> { at, data } (data null = not public)

const lookupPublicProfile = async (username) => {
  const hit = profileCache.get(username);
  if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit.data;
  for (const base of PORTFOLIO_API_BASES) {
    try {
      const data = await fetchJson(
        `${base}/api/profile/public/${encodeURIComponent(username)}`,
        4000
      );
      const value = data && data.indexable ? data : null;
      if (profileCache.size >= PROFILE_CACHE_MAX) {
        profileCache.delete(profileCache.keys().next().value);
      }
      profileCache.set(username, { at: Date.now(), data: value });
      return value;
    } catch (e) {
      // 404 means the server answered: not a (public) profile.
      if (/HTTP 404/.test(e.message)) {
        profileCache.set(username, { at: Date.now(), data: null });
        return null;
      }
      /* network error / 5xx: try the next server */
    }
  }
  throw new Error("profile API unavailable");
};

const profileUsernameFor = (pathname) => {
  const route = pathname.replace(/\/+$/, "");
  const m = /^\/([^/]+)$/.exec(route);
  if (!m || !USERNAME_RE.test(m[1]) || APP_ROUTES.has(m[1].toLowerCase())) return null;
  return m[1];
};

// Profile photos are full-size uploads (often multi-MB PNGs). Cloudinary can
// resize and convert them on the fly; keep in sync with PublicProfile.js.
// Our own uploads (/api/media) are resized by the API with ?w=.
const OWN_MEDIA_RE = /\/api\/media\/[a-z0-9_-]+\/[a-z0-9_-]{10,}[^?#]*$/i;
const resized = (url, transform, width) =>
  OWN_MEDIA_RE.test(String(url || ""))
    ? `${url}?w=${width}`
    : cloudinarySized(url, transform);
const cloudinarySized = (url, transform) =>
  typeof url === "string"
    ? url.replace(
        /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(?!.*[wfq]_)/,
        `$1${transform}/`
      )
    : url;
// A picture address for use inside style="background-image:url(&quot;...&quot;)".
// Only http(s) or a path on this site, with nothing left that could end the CSS
// string: otherwise a cover address could restyle and cover the whole page.
const cssPictureUrl = (value) => {
  const text = String(value || "").trim();
  if (!text) return "";
  try {
    const url = new URL(text, SITE_URL);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    const local = text.startsWith("/") && url.origin === SITE_URL;
    return (local ? url.pathname + url.search : url.href)
      .replace(/["\\\n\r\f]/g, (c) => encodeURIComponent(c));
  } catch (_) {
    return "";
  }
};
const COVER_TRANSFORM = "f_auto,q_auto,c_fill,w_1080,h_270";
const AVATAR_TRANSFORM = "f_auto,q_auto,c_fill,w_256,h_256";

const renderProfileHtml = (p) => {
  const url = `${SITE_URL}/${encodeURIComponent(p.username)}`;
  const title = `${p.name} (@${p.username}) on Connect BD`;
  const description = (
    p.bio
      ? `${p.name} (@${p.username}) is on Connect BD. ${p.bio}`
      : `${p.name} (@${p.username}) is on Connect, the Connect BD social media app. Join Connect to chat, call and share moments with ${p.name}.`
  ).slice(0, 300);
  const image = p.profilePic || `${SITE_URL}/logo512.png`;

  let html = setCanonical(setTitle(readIndexHtml(), title), url);
  html = setMeta(html, "name", "description", description);
  html = setMeta(html, "name", "robots", "index, follow, max-image-preview:large");
  html = setMeta(html, "property", "og:type", "profile");
  html = setMeta(html, "property", "og:url", url);
  html = setMeta(html, "property", "og:title", title);
  html = setMeta(html, "property", "og:description", description);
  html = setMeta(html, "property", "og:image", image);
  html = setMeta(html, "name", "twitter:url", url);
  html = setMeta(html, "name", "twitter:title", title);
  html = setMeta(html, "name", "twitter:description", description);
  html = setMeta(html, "name", "twitter:image", image);

  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url,
    name: title,
    dateCreated: p.joinedAt,
    mainEntity: {
      "@type": "Person",
      name: p.name,
      alternateName: `@${p.username}`,
      identifier: p.username,
      description: p.bio || undefined,
      image: p.profilePic || undefined,
      url,
    },
  }).replace(/</g, "\\u003c");
  html = html.replace(
    "</head>",
    () => `<script type="application/ld+json">${jsonLd}</script></head>`
  );

  // Same markup as src/pages/PublicProfile.js, styled by the inlined CSS.
  const firstName = String(p.name).split(" ")[0];
  const cover = p.coverPic ? cssPictureUrl(resized(p.coverPic, COVER_TRANSFORM, 1280)) : "";
  const avatar = p.profilePic
    ? resized(p.profilePic, AVATAR_TRANSFORM, 384)
    : DEFAULT_PROFILE_PIC;
  const logo =
    readBuildText(path.join(PRERENDER_DIR, "logo.html")) ||
    '<img src="/logo-72.webp" alt="" width="36" height="36">';
  const body =
    `<div class="landing-page"><div class="landing-inner">` +
    `<nav class="landing-nav" aria-label="Main"><a class="landing-brand" href="/">${logo}Connect BD</a>` +
    `<div class="landing-nav-links"><a href="/login">Log In</a><a class="landing-nav-cta" href="/signup">Sign Up</a></div></nav>` +
    `<main><article class="public-profile-card">` +
    `<div class="public-profile-cover"${
      cover ? ` style="background-image:url(&quot;${esc(cover)}&quot;)"` : ""
    }>${cover ? "" : DEFAULT_COVER_HTML}</div>` +
    `<img class="public-profile-avatar" src="${esc(avatar)}"${
      p.profilePic ? "" : ` srcset="${DEFAULT_AVATAR_SRCSET}" sizes="128px"`
    } alt="${esc(p.name)} profile picture" width="128" height="128">` +
    `<h1>${esc(p.name)}${p.isVerified ? '<span class="public-profile-badge" title="Verified"> ✓</span>' : ""}</h1>` +
    `<p class="public-profile-username">@${esc(p.username)}</p>` +
    (p.bio ? `<p class="public-profile-bio">${esc(p.bio)}</p>` : "") +
    `<div class="hero-buttons"><a class="landing-btn landing-btn--primary" href="/login">Log in to connect with ${esc(firstName)}</a>` +
    `<a class="landing-btn landing-btn--secondary" href="/signup">Join Connect</a></div>` +
    `</article></main></div></div>`;
  // PublicProfile.js renders from this instead of fetching it again.
  const data = JSON.stringify({ ...p, indexable: true }).replace(/</g, "\\u003c");
  // The cover is a CSS background, so tell the browser about it up front.
  const preload = cover
    ? `<link rel="preload" as="image" href="${esc(cover)}" fetchpriority="high">`
    : "";
  const shell = withPublicShell(html, body, {
    head: `${preload}<script type="application/json" id="public-profile-data">${data}</script>`,
  });
  return shell !== html
    ? shell
    : html.replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
};

const renderAny = async (pathname) => {
  const username = profileUsernameFor(pathname);
  if (!username) return renderIndexHtml(pathname);
  try {
    const profile = await lookupPublicProfile(username);
    if (profile) return { html: renderProfileHtml(profile), robots: null };
    return renderIndexHtml(pathname); // not public: noindex like other app routes
  } catch (_) {
    // API down: don't tell Google to drop the page, just point it at itself.
    const url = `${SITE_URL}/${encodeURIComponent(username)}`;
    return { html: setCanonical(readIndexHtml(), url), robots: null };
  }
};

const sendIndex = async (req, res, pathname) => {
  let rendered;
  try {
    rendered = await renderAny(pathname);
  } catch (_) {
    return sendFile(req, res, INDEX_HTML, "no-cache");
  }
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-cache",
    Vary: "Accept-Encoding",
  };
  if (rendered.robots) headers["X-Robots-Tag"] = rendered.robots;
  const gzip = acceptsGzip(req);
  if (gzip) headers["Content-Encoding"] = "gzip";
  res.writeHead(200, headers);
  if (req.method === "HEAD") return res.end();
  res.end(gzip ? zlib.gzipSync(rendered.html) : rendered.html);
};

const SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // The line behind the escaping: text that still gets into a page as markup
  // can't bring event handlers, plugins, a <base> or forms to other sites.
  // Which scripts may load: public/security-headers.js.
  "Content-Security-Policy":
    "script-src-attr 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
};

// --- SEO: one hostname ------------------------------------------------------
// www.connect-bd.online used to answer 200 with a full copy of every page.
// The canonical tag already pointed at the bare domain, but a permanent
// redirect is the stronger signal and keeps links to either host counting
// for one site. Only this exact host is redirected, so previews, localhost
// and the hosting platform's own hostnames are untouched.
const CANONICAL_HOST = new URL(SITE_URL).host;
const DUPLICATE_HOSTS = new Set([`www.${CANONICAL_HOST}`]);
const requestHost = (req) =>
  String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "");

// The iPhone profile. Safari must get all of it: the length shows when a
// download was cut off. Browsers may keep it for a few minutes, so the copy
// the install button just checked (src/utils/iosProfile.js) is the one Safari
// opens, without a second trip over a weak connection.
const PROFILE_PATH = "/connect.mobileconfig";
const sendIosProfile = (req, res) => {
  fs.readFile(path.join(BUILD_DIR, PROFILE_PATH), (err, profile) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[".mobileconfig"],
      "Content-Disposition": 'inline; filename="connect.mobileconfig"',
      "Content-Length": profile.length,
      "Cache-Control": "private, max-age=300",
    });
    return res.end(req.method === "HEAD" ? undefined : profile);
  });
};

// --- Links that open in the installed app ----------------------------------
// Android and Apple ask here which apps may open links to this site instead of
// the browser. Neither follows a redirect, so www answers by itself.
// The app's side: src/lib/appLinkTargets.ts and android/.../links in the app.
const ANDROID_APPS = [
  {
    // From this website: signed with our own key (.github/scripts/sign-apk.sh).
    package_name: "com.connect.app",
    sha256_cert_fingerprints: [
      "04:5E:6B:76:BA:F8:D3:BE:6B:8D:9E:57:B3:E6:57:2A:75:A6:4E:93:8C:6C:DB:9B:C3:CF:39:3E:A2:F4:39:FB",
    ],
  },
  {
    // From Google Play: signed with the keys Google keeps (Play Console, App signing).
    package_name: "online.connectbd.app",
    sha256_cert_fingerprints: [
      // Its first key, then the newer one Google is moving installs to. Keep both.
      "1D:37:39:67:0A:9D:26:F2:E3:61:DF:07:2E:A7:D4:FF:3B:7C:4B:94:3A:4D:F1:2E:4F:25:46:CD:A2:58:3A:65",
      "9F:44:E9:9C:BE:02:90:28:90:5F:1B:94:50:C8:68:5F:C4:75:EC:90:20:00:0C:10:D6:9A:E1:4F:B2:59:12:85",
    ],
  },
];
// The iPhone app needs the Team ID of a paid Apple developer account. Until
// APPLE_TEAM_ID is set on the server, links stay in Safari.
const APPLE_TEAM_ID = /^[A-Z0-9]{10}$/.test(process.env.APPLE_TEAM_ID || "") ? process.env.APPLE_TEAM_ID : "";
const APP_LINK_FILES = {
  "/.well-known/assetlinks.json": ANDROID_APPS.map((app) => ({
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", ...app },
  })),
  "/.well-known/apple-app-site-association": APPLE_TEAM_ID && {
    applinks: { details: [{ appIDs: [`${APPLE_TEAM_ID}.com.connect.app`], components: [{ "/": "*" }] }] },
  },
};
const sendAppLinkFile = (req, res, content) => {
  if (!content) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Not found");
  }
  const body = JSON.stringify(content);
  res.writeHead(200, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "public, max-age=3600",
  });
  return res.end(req.method === "HEAD" ? undefined : body);
};

const handleRequest = (req, res) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  const appLinkFile = String(req.url || "").split("?")[0];
  if (Object.keys(APP_LINK_FILES).includes(appLinkFile) && (req.method === "GET" || req.method === "HEAD")) {
    return sendAppLinkFile(req, res, APP_LINK_FILES[appLinkFile]);
  }
  if (DUPLICATE_HOSTS.has(requestHost(req))) {
    const target = String(req.url || "/").startsWith("/") ? req.url : "/";
    res.writeHead(301, {
      Location: `${SITE_URL}${target}`,
      "Cache-Control": "public, max-age=3600",
    });
    return res.end();
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    return res.end();
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch (_) {
    res.writeHead(400);
    return res.end();
  }
  // fs throws on a NUL byte in a path, which used to stop the whole process.
  if (pathname.includes("\0")) {
    res.writeHead(400);
    return res.end();
  }

  if (pathname === PROFILE_PATH) return sendIosProfile(req, res);

  // Resolve inside BUILD_DIR only; anything escaping it is treated as missing.
  const filePath = path.join(BUILD_DIR, path.normalize(pathname));
  const insideBuild = filePath.startsWith(BUILD_DIR + path.sep);

  fs.stat(filePath, (err, stat) => {
    if (insideBuild && !err && stat.isFile()) {
      // The shell itself goes through the SEO renderer.
      if (filePath === INDEX_HTML) return sendIndex(req, res, "/");
      // Hashed bundles under /static never change; everything else (sw.js,
      // manifest, app-config.json) must be re-fetched.
      const cacheControl = pathname.startsWith("/static/")
        ? "public, max-age=31536000, immutable"
        : "no-cache";
      return sendFile(
        req,
        res,
        filePath,
        cacheControl,
        pathname.startsWith("/static/") ? stat : null
      );
    }
    // Missing file with an extension: real 404, not the app shell.
    if (path.extname(pathname)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
    sendIndex(req, res, pathname);
  });
};

// One bad request must never take the site down for everybody.
const server = http.createServer((req, res) => {
  try {
    handleRequest(req, res);
  } catch (error) {
    console.error("[request]", error?.message || error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

server.listen(PORT, () => {
  console.log(`connect-web serving ${BUILD_DIR} on port ${PORT}`);
});

// On a deploy or restart, let running requests finish first.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    setTimeout(() => process.exit(0), 10000).unref();
    server.close(() => process.exit(0));
    server.closeIdleConnections?.();
  });
}
