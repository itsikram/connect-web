// Service Worker for Web Push Notifications and Offline Support
const CACHE_NAME = "connect-app-v9";
const STATIC_CACHE_NAME = "connect-static-v9";
// Profile pictures, post photos and story images from the image hosts. Kept
// across app updates so the home page paints them at once, even offline.
const IMAGE_CACHE_NAME = "connect-images-v1";
const IMAGE_CACHE_MAX_ENTRIES = 500;
// Thumbnails of videos and songs, saved with them by the page
// (src/utils/mediaThumbnails.js), so they also show offline.
const THUMBNAIL_CACHE_NAME = "connect-thumbnails-v1";
// The face model for expressions, saved by the page
// (src/utils/onDeviceExpressions.js) so it is downloaded once per device.
const FACE_MODEL_CACHE_NAME = "connect-face-model-v1";
// My own profile kept for use without internet, with the pictures at its top
// (src/offline/myProfileCache.js).
const MY_PROFILE_CACHE_NAME = "connect-my-profile-v1";
const ASSET_MANIFEST_URL = "/asset-manifest.json";
// The accounts signed in on this browser, written by the page. Same names as in
// src/utils/accountWorker.js.
const SESSION_CACHE_NAME = "connect-session-v1";
const ACCOUNTS_URL = "/__accounts";
const ACCOUNT_TICKET_URL = "/__account-ticket";
const ACCOUNT_TICKET_PARAM = "account_ticket";
const CALL_TICKET_URL = "/__call-ticket";
const CALL_TICKET_PARAM = "call_ticket";
// An open page answers at once; one that does not is loading or logged out.
const PAGE_ANSWER_MS = 1200;
// Where the worker notes which version of the app it has stored.
const STORED_VERSION_KEY = "/__stored-app-version";

const CALL_ACTIONS = [
  { action: "accept_call", title: "Accept" },
  { action: "reject_call", title: "Reject" },
];

const DEFAULT_CALL_RINGTONE = "/assets/audio/default-ringtone.mp3";
// As long as the call itself rings (the server's CALL_RING_TIMEOUT_MS).
const CALL_RING_DURATION_MS = 60 * 1000;

/**
 * Leaves a one-time ticket for the page about to be opened and returns its
 * number for the address. Only this worker can write one, so a link from
 * elsewhere can't switch accounts or answer calls.
 */
async function leaveTicket(storedAt, about) {
  const ticket = self.crypto.randomUUID();
  const cache = await caches.open(SESSION_CACHE_NAME);
  await cache.put(storedAt, new Response(JSON.stringify({ ...about, ticket, at: Date.now() })));
  return ticket;
}

async function buildCallOpenUrl(data = {}, callAction = "") {
  const callerId = data.callerId || data.from || "";
  if (!callerId) return data.url || data.link || "/";
  const params = new URLSearchParams({
    incoming_call: "1",
    channelName: data.channelName || "",
    isAudio: data.isAudio || "false",
    callerId: String(callerId),
    callerName: data.callerName || "",
  });
  if (callAction) params.set("call_action", callAction);
  try {
    params.set(CALL_TICKET_PARAM, await leaveTicket(CALL_TICKET_URL, { channelName: data.channelName || "" }));
  } catch (_) {} // without a ticket the page only rings
  return `/message/${encodeURIComponent(callerId)}?${params.toString()}`;
}

/** Notifications open pages of Connect: any other address becomes the home page. */
function ownPath(link) {
  try {
    const url = new URL(link, self.location.origin);
    if (url.origin === self.location.origin) {
      return `${url.pathname.replace(/^\/+/, "/")}${url.search}${url.hash}`;
    }
  } catch (_) {}
  return "/";
}

async function focusOrOpenCallClient(link, message) {
  const urlToOpen = ownPath(link);
  const clientList = await clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  for (const client of clientList) {
    if (client.url.includes(self.location.origin) && "focus" in client) {
      try {
        await client.focus();
      } catch (_) {}
      // An open page takes the call itself. Opening its address as well loaded
      // the page again and ended the call that had just been answered.
      if (message && (await askPage(client, message).catch(() => false))) return client;
      if (client.navigate) {
        try {
          await client.navigate(urlToOpen);
        } catch (_) {}
      }
      return client;
    }
  }
  if (clients.openWindow) {
    return clients.openWindow(urlToOpen);
  }
  return null;
}

/**
 * The account a notification is for, when that is a signed-in account other
 * than the one in use. Null for everything else, which is handled the way it
 * always was.
 */
async function otherAccountFor(data) {
  const accountId = data && data.accountId ? String(data.accountId) : "";
  if (!accountId) return null;
  try {
    const cache = await caches.open(SESSION_CACHE_NAME);
    const saved = await cache.match(ACCOUNTS_URL);
    if (!saved) return null;
    const { active, names } = await saved.json();
    if (accountId === active || !names || !(accountId in names)) return null;
    return { id: accountId, name: names[accountId] || "another account" };
  } catch (_) {
    return null;
  }
}

function askPage(client, message) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(false), PAGE_ANSWER_MS);
    channel.port1.onmessage = () => {
      clearTimeout(timer);
      resolve(true);
    };
    client.postMessage(message, [channel.port2]);
  });
}

/** Opens a notification of another account: the page switches with the ticket. */
async function openForAccount(account, path) {
  const target = new URL(ownPath(path), self.location.origin);
  target.searchParams.set(
    ACCOUNT_TICKET_PARAM,
    await leaveTicket(ACCOUNT_TICKET_URL, { accountId: account.id }),
  );

  const clientList = await clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const client = clientList.find((entry) => "focus" in entry);
  if (client) {
    try {
      await client.focus();
      // The page decides: it may be in a call, which a switch would end.
      if (await askPage(client, { type: "OPEN_FOR_ACCOUNT", url: target.href })) return client;
      if (client.navigate) return await client.navigate(target.href);
    } catch (_) {}
  }
  return clients.openWindow ? clients.openWindow(target.href) : null;
}

/** The caller hung up or nobody answered: its "is calling" goes away. */
async function closeCallNotifications(channelName) {
  if (!channelName) return;
  try {
    const shown = await self.registration.getNotifications();
    shown
      .filter((n) => n.data?.type === "incoming_call" && n.data.channelName === channelName)
      .forEach((n) => n.close());
  } catch (_) {}
}

async function focusExistingCallClient() {
  const clientList = await clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  for (const client of clientList) {
    if (client.url.includes(self.location.origin) && "focus" in client) {
      try {
        await client.focus();
      } catch (_) {}
      return client;
    }
  }
  return null;
}

// Safari (including the iOS home-screen app) refuses to show a navigation
// response that was produced by a redirect, e.g. a host that rewrites
// /index.html to /. Serving such a cached copy offline fails with "Safari
// can't open the page", so store and serve a plain copy instead.
async function cleanResponse(response) {
  if (!response || !response.redirected) return response;
  const body = await response.blob();
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

// The first page load is not controlled by a newly installed worker, so the
// app bundles must be precached here rather than relying on runtime caching.
const urlsToCache = ["/", "/index.html", "/manifest.json", ASSET_MANIFEST_URL];

async function getPrecacheUrls() {
  try {
    const response = await fetch(ASSET_MANIFEST_URL, { cache: "no-store" });
    if (!response.ok) return urlsToCache;

    const manifest = await response.json();
    const assetUrls = Object.values(manifest.files || {})
      .filter((assetUrl) => typeof assetUrl === "string")
      .map((assetUrl) => new URL(assetUrl, self.location.origin).pathname);

    return [...new Set([...urlsToCache, ...assetUrls])];
  } catch (error) {
    console.warn("Service Worker: Could not read asset manifest:", error);
    return urlsToCache;
  }
}

// Remote images worth keeping: the small copies of our own uploads
// (/api/media/...?w=640), Cloudinary image uploads (both have a new URL when
// the picture changes) and Google account avatars.
function remoteImageKind(request, url) {
  if (request.method !== "GET" || request.headers.has("range")) return null;
  if (request.destination && request.destination !== "image") return null;
  if (url.hostname === "res.cloudinary.com" && url.pathname.includes("/image/upload/")) {
    return "immutable";
  }
  if (url.pathname.startsWith("/api/media/") && url.searchParams.has("w")) {
    return "immutable";
  }
  if (/(^|\.)googleusercontent\.com$|(^|\.)ggpht\.com$/i.test(url.hostname)) {
    return "revalidate";
  }
  return null;
}

// Pictures that may be a saved thumbnail: YouTube's, our own media host's,
// Facebook's and Cloudinary's stills of videos.
function mayBeSavedThumbnail(request, url) {
  return (
    request.destination === "image" &&
    (/(^|\.)(ytimg\.com|youtube\.com|fbcdn\.net)$/i.test(url.hostname) ||
      url.hostname === "res.cloudinary.com" ||
      url.pathname.startsWith("/api/media/"))
  );
}

async function respondWithThumbnail(request) {
  try {
    const cache = await caches.open(THUMBNAIL_CACHE_NAME);
    const saved = await cache.match(request.url);
    if (saved) return saved;
  } catch (_) {}
  return fetch(request).catch(async (error) => {
    const picture = await savedProfilePicture(request.url);
    if (picture) return picture;
    throw error;
  });
}

let imageTrimTimer = null;
function scheduleImageCacheTrim() {
  if (imageTrimTimer) return;
  imageTrimTimer = setTimeout(async () => {
    imageTrimTimer = null;
    try {
      const cache = await caches.open(IMAGE_CACHE_NAME);
      const keys = await cache.keys();
      const excess = keys.length - IMAGE_CACHE_MAX_ENTRIES;
      for (let i = 0; i < excess; i += 1) {
        await cache.delete(keys[i]);
      }
    } catch (_) {}
  }, 5000);
}

// A CORS copy can be stored without the size padding browsers add to opaque
// responses. Hosts that refuse CORS just load the normal way, uncached.
async function fetchAndStoreImage(cache, key) {
  const response = await fetch(key, {
    mode: "cors",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (response && response.ok && response.type !== "opaque") {
    try {
      await cache.put(key, response.clone());
      scheduleImageCacheTrim();
    } catch (_) {}
  }
  return response;
}

// The saved copy of a picture at the top of my profile, whatever size was
// saved. Only after the network failed: it is for being offline.
async function savedProfilePicture(url) {
  try {
    const cache = await caches.open(MY_PROFILE_CACHE_NAME);
    return await cache.match(url, { ignoreSearch: true });
  } catch (_) {
    return undefined;
  }
}

async function respondWithCachedImage(event, request, kind) {
  const key = request.url;
  let cache = null;
  try {
    cache = await caches.open(IMAGE_CACHE_NAME);
    const cached = await cache.match(key);
    if (cached) {
      if (kind === "revalidate") {
        // Show the stored picture now; swap in a newer one for next time.
        event.waitUntil(fetchAndStoreImage(cache, key).catch(() => {}));
      }
      return cached;
    }
  } catch (_) {}

  if (cache) {
    try {
      const response = await fetchAndStoreImage(cache, key);
      if (response && response.ok) return response;
    } catch (_) {}
  }
  const saved = await savedProfilePicture(key);
  if (saved) return saved;
  return respondWithThumbnail(request);
}

// Pages come from the network first, so a new version of the site shows up the
// next time it is opened, also in the iPhone home-screen app. They used to come
// from the cache first, which kept phones on an old version until this file
// changed. The stored copy is for being offline or on a very slow connection.
const PAGE_TIMEOUT_MS = 5000;
// Files that say which version, or which server, is live.
const ALWAYS_FRESH_PATHS = new Set([
  "/app-config.json",
  ASSET_MANIFEST_URL,
  "/manifest.json",
]);

const offlineResponse = () =>
  new Response("You are offline. Please check your internet connection.", {
    status: 503,
    statusText: "Service Unavailable",
    headers: new Headers({ "Content-Type": "text/html; charset=utf-8" }),
  });

const storedShell = async () =>
  (await caches.match("/index.html")) || (await caches.match("/"));

async function respondWithPage(event, request) {
  const network = fetch(request).then((response) => {
    if (response.ok) event.waitUntil(refreshStoredApp().catch(() => {}));
    return response;
  });
  // Do not let a lost race end as an unhandled rejection.
  network.catch(() => {});
  // Keeps the worker alive, so a slow page still updates the stored app.
  event.waitUntil(network.catch(() => {}));

  let timer = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), PAGE_TIMEOUT_MS);
  });
  try {
    const response = await Promise.race([network, timeout]);
    // The site answers unknown addresses with a page too; only a broken or
    // restarting server (5xx) is worth replacing with the stored copy.
    if (response && response.status < 500) return cleanResponse(response);
    const shell = await storedShell();
    if (shell) return cleanResponse(shell);
    return cleanResponse(response || (await network));
  } catch (_) {
    const shell = await storedShell().catch(() => null);
    return shell ? cleanResponse(shell) : offlineResponse();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAndStoreFile(request) {
  const response = await fetch(request);
  if (response && response.status === 200) {
    const copy = response.clone();
    try {
      const cache = await caches.open(STATIC_CACHE_NAME);
      await cache.put(request, copy);
    } catch (_) {}
  }
  return response;
}

// With an event, a newer copy is fetched in the background as well, once per
// file while the worker runs.
const refreshedFiles = new Set();
async function respondWithStoredFile(request, event) {
  const cached = await caches.match(request).catch(() => null);
  if (cached) {
    if (event && !refreshedFiles.has(request.url)) {
      refreshedFiles.add(request.url);
      event.waitUntil(fetchAndStoreFile(request).catch(() => {}));
    }
    return cached;
  }
  return fetchAndStoreFile(request).catch(offlineResponse);
}

async function respondWithFreshFile(request) {
  try {
    const response = await fetchAndStoreFile(request);
    if (response.status < 500) return response;
    return (await caches.match(request)) || response;
  } catch (_) {
    return (await caches.match(request)) || offlineResponse();
  }
}

// Keeps the stored (offline) app on the live version. All files of the new
// version are stored before the page that needs them replaces the old one, so
// the stored app always opens.
let refreshingStoredApp = null;
function refreshStoredApp() {
  if (!refreshingStoredApp) {
    refreshingStoredApp = storeLiveApp().finally(() => {
      refreshingStoredApp = null;
    });
  }
  return refreshingStoredApp;
}

function bundleFiles(manifestText) {
  if (!manifestText) return [];
  return Object.values(JSON.parse(manifestText).files || {})
    .filter((file) => typeof file === "string")
    .map((file) => new URL(file, self.location.origin).pathname)
    .filter((path) => path.startsWith("/static/") && !path.endsWith(".map"));
}

async function storeLiveApp() {
  const response = await fetch(ASSET_MANIFEST_URL, { cache: "no-store" });
  if (!response.ok) return;
  const manifestText = await response.text();
  const cache = await caches.open(STATIC_CACHE_NAME);
  const stored = await cache.match(STORED_VERSION_KEY);
  const storedText = stored ? await stored.text() : "";
  if (storedText === manifestText) return;

  const files = bundleFiles(manifestText);
  for (const path of files) {
    if (await cache.match(path)) continue;
    const file = await fetch(path);
    if (!file.ok) return; // mid-deploy: try again on the next page
    await cache.put(path, file);
  }
  const pages = [];
  for (const path of ["/", "/index.html"]) {
    const page = await fetch(path, { cache: "no-store" });
    if (!page.ok) return;
    pages.push([path, await cleanResponse(page)]);
  }
  for (const [path, page] of pages) await cache.put(path, page);
  await cache.put(STORED_VERSION_KEY, new Response(manifestText));

  // A page that is still open on the previous version may need its files.
  const keep = new Set([...files, ...bundleFiles(storedText)]);
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/static/") && !keep.has(pathname)) {
      await cache.delete(request);
    }
  }
}

// Install event - cache critical resources
self.addEventListener("install", (event) => {
  console.log("Service Worker: Installing...");

  // Always skip waiting first to activate immediately
  // Then try to cache resources (non-blocking - failures are OK)
  event.waitUntil(
    (async () => {
      try {
        // Skip waiting first
        await self.skipWaiting();
        console.log("Service Worker: Skip waiting complete");
      } catch (skipError) {
        console.warn(
          "Service Worker: Skip waiting failed (non-critical):",
          skipError,
        );
      }

      // Try to cache resources (non-blocking)
      try {
        const cache = await caches.open(STATIC_CACHE_NAME);
        console.log(
          "Service Worker: Cache opened, attempting to cache resources...",
        );

        const precacheUrls = await getPrecacheUrls();

        // Cache resources individually so one failure doesn't break installation
        const cachePromises = precacheUrls.map(async (url) => {
          try {
            const response = await fetch(url);
            if (response && response.ok) {
              await cache.put(url, await cleanResponse(response));
              console.log("Service Worker: Cached", url);
              return { url, success: true };
            } else {
              console.warn(
                "Service Worker: Failed to cache",
                url,
                "- Status:",
                response?.status,
              );
              return { url, success: false };
            }
          } catch (error) {
            // Resource doesn't exist or failed to fetch - this is OK
            console.warn(
              "Service Worker: Could not cache",
              url,
              ":",
              error.message,
            );
            return { url, success: false };
          }
        });

        // Wait for all cache attempts (but don't fail if some fail)
        const results = await Promise.allSettled(cachePromises);
        const successful = results.filter(
          (r) => r.status === "fulfilled" && r.value?.success,
        ).length;
        console.log(
          `Service Worker: Installation complete - cached ${successful}/${precacheUrls.length} resources`,
        );
      } catch (cacheError) {
        // Caching failed, but that's OK - installation still succeeds
        console.warn(
          "Service Worker: Cache operation failed (non-critical):",
          cacheError,
        );
      }

      // Always resolve successfully
      console.log(
        "Service Worker: Installation handler completed successfully",
      );
    })(),
  );
});

// Activate event - clean up old caches
self.addEventListener("activate", (event) => {
  console.log("Service Worker: Activating...");
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames.map((cacheName) => {
            // Delete old cache versions
            if (
              cacheName !== CACHE_NAME &&
              cacheName !== STATIC_CACHE_NAME &&
              cacheName !== IMAGE_CACHE_NAME &&
              cacheName !== THUMBNAIL_CACHE_NAME &&
              cacheName !== FACE_MODEL_CACHE_NAME &&
              cacheName !== SESSION_CACHE_NAME &&
              cacheName !== MY_PROFILE_CACHE_NAME
            ) {
              console.log("Service Worker: Deleting old cache:", cacheName);
              return caches.delete(cacheName);
            }
          }),
        );
      })
      .then(() => {
        console.log("Service Worker: Activation complete");
        return self.clients.claim();
      }),
  );
});

// Fetch event - serve from cache when offline
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Skip caching for localhost
  const isLocalhost =
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1" ||
    url.hostname === "[::1]" ||
    self.location.hostname === "localhost" ||
    self.location.hostname === "127.0.0.1" ||
    self.location.hostname === "[::1]";
  if (isLocalhost) {
    return; // Let browser handle requests directly, no caching
  }

  // Skip non-GET requests
  if (request.method !== "GET") {
    return;
  }

  // Media playback on iOS relies on byte-range requests. A cached 200
  // response cannot satisfy those requests reliably, so always let media
  // reach the network.
  if (
    request.headers.has("range") ||
    url.pathname.match(/\.(mp4|m4v|mov|webm|m3u8|mp3|wav|ogg|m4a|aac)$/i)
  ) {
    return;
  }

  const imageKind = remoteImageKind(request, url);
  if (imageKind) {
    event.respondWith(respondWithCachedImage(event, request, imageKind));
    return;
  }
  if (mayBeSavedThumbnail(request, url)) {
    event.respondWith(respondWithThumbnail(request));
    return;
  }

  // Skip cross-origin requests (except for same origin)
  if (!url.origin.startsWith(self.location.origin)) {
    return;
  }

  // Skip Socket.IO and WebSocket connections
  if (
    url.pathname.startsWith("/socket.io/") ||
    request.url.startsWith("ws://") ||
    request.url.startsWith("wss://")
  ) {
    return;
  }

  // Skip audio files to prevent download manager interception
  if (url.pathname.match(/\.(wav|mp3|ogg|m4a|aac)$/i)) {
    return;
  }

  // Skip API calls (they need network)
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // The iPhone profile opens like a page but is a file: on a slow connection
  // Safari must keep waiting for it, not get the app instead.
  if (url.pathname.endsWith(".mobileconfig")) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(respondWithPage(event, request));
    return;
  }
  // Hashed bundles never change, so the stored copy is always right.
  if (url.pathname.startsWith("/static/")) {
    event.respondWith(respondWithStoredFile(request));
    return;
  }
  if (ALWAYS_FRESH_PATHS.has(url.pathname)) {
    event.respondWith(respondWithFreshFile(request));
    return;
  }
  // Logos, icons and other files that keep their name when they change: show
  // the stored copy now and store the newest one for next time. The face
  // models are several MB and do not change.
  event.respondWith(
    respondWithStoredFile(
      request,
      url.pathname.startsWith("/models/") ? null : event,
    ),
  );
});

// Push event - handle incoming push notifications
self.addEventListener("push", (event) => {
  console.log("Push event received:", event);

  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (error) {
      data = { title: "New Notification", body: event.data.text() };
    }
  }

  const payloadData = data.data || {};
  const isCall = payloadData.type === "incoming_call";
  const isBump = payloadData.type === "bump";

  const callActions =
    Array.isArray(data.actions) && data.actions.length > 0
      ? data.actions
      : CALL_ACTIONS;

  const options = {
    body: data.body || "You have a new notification",
    icon: data.icon || payloadData.callerProfilePic || "/apple-touch-icon.png",
    // Status bars draw the badge from its shape only, so a full-colour icon
    // would show as a blank square.
    badge:
      data.badge && data.badge !== "/apple-touch-icon.png"
        ? data.badge
        : "/notification-badge.png",
    image: data.image,
    tag:
      data.tag ||
      (isCall
        ? `incoming-call-${payloadData.channelName || "ring"}`
        : isBump
          ? `bump-${payloadData.senderId || "user"}`
          : "default"),
    data: payloadData,
    actions: isCall ? callActions : data.actions || [],
    requireInteraction: isCall ? true : data.requireInteraction || false,
    // Play ringtone where the platform allows a custom notification sound
    silent: isCall ? false : data.silent || false,
    sound: isCall
      ? data.sound || payloadData.ringtoneSrc || payloadData.sound || DEFAULT_CALL_RINGTONE
      : data.sound,
    timestamp: data.timestamp || Date.now(),
    vibrate: isCall
      ? [300, 100, 300, 100, 300]
      : isBump
        ? [80, 40, 140, 40, 80]
        : data.vibrate || [200, 100, 200],
    dir: "ltr",
    lang: "en",
    renotify: true,
    sticky: false,
  };

  event.waitUntil(
    (async () => {
      if (payloadData.type === "missed_call") {
        await closeCallNotifications(payloadData.channelName);
      }
      // I answered or declined it on another device: this one only had to stop
      // ringing. A push has to show something, so it says so quietly and goes
      // away by itself.
      const handledElsewhere = payloadData.type === "missed_call" && !!payloadData.callHandled;
      if (handledElsewhere) {
        options.silent = true;
        delete options.vibrate; // not allowed together with silent
        delete options.sound;
        options.requireInteraction = false;
      }
      // For an account that is signed in here but not in use: the open pages
      // show someone else's account, so they don't handle it and it always
      // gets a notification that says who it is for.
      const otherAccount = await otherAccountFor(payloadData);
      if (otherAccount) {
        options.tag = `${options.tag}:${otherAccount.id}`;
        // Declining needs that account's session; not answering does the same.
        if (isCall) options.actions = [{ action: "accept_call", title: "Switch and accept" }];
      }

      // Best-effort: focus an existing app tab first so in-page ringtone can start sooner.
      // Browsers may still ignore this when there is no user activation.
      if (isBump && !otherAccount) {
        try {
          const clientList = await clients.matchAll({
            type: "window",
            includeUncontrolled: true,
          });
          const visibleClients = clientList.filter(
            (client) => client.visibilityState === "visible",
          );
          // Visible tab already handles bumpUser over the socket — don't
          // also PLAY_BUMP + show a second OS notification.
          if (visibleClients.length > 0) {
            return;
          }
          const target = clientList[0];
          if (target) {
            target.postMessage({
              type: "PLAY_BUMP",
              data: payloadData,
            });
          }
        } catch (_) {}
      }

      // Chat message while an app tab is visible: the page already shows an
      // in-app toast (or nothing, if that chat is open), so a second OS
      // notification is a duplicate. Safari / iOS require every push to show
      // a notification (or they revoke the subscription), so always show there.
      // The same for a missed call: the page showed the call itself.
      if (!otherAccount && ["message", "chat", "missed_call"].includes(payloadData.type)) {
        const ua = (self.navigator && self.navigator.userAgent) || "";
        const mustAlwaysShow =
          /iPhone|iPad|iPod/i.test(ua) ||
          !/Chrome|Chromium|Edg|Firefox|OPR/i.test(ua);
        if (!mustAlwaysShow) {
          try {
            const clientList = await clients.matchAll({
              type: "window",
              includeUncontrolled: true,
            });
            if (clientList.some((client) => client.visibilityState === "visible")) {
              return;
            }
          } catch (_) {}
        }
      }

      if (isCall && !otherAccount) {
        try {
          await focusExistingCallClient();
        } catch (_) {}

        try {
          const clientList = await clients.matchAll({
            type: "window",
            includeUncontrolled: true,
          });
          clientList.forEach((client) => {
            client.postMessage({
              type: "INCOMING_CALL_PUSH",
              data: payloadData,
            });
          });
        } catch (_) {}
      }
      const title = data.title || "Connect App";
      await self.registration.showNotification(
        otherAccount ? `${title} (for ${otherAccount.name})` : title,
        options,
      );
      if (isCall) {
        await new Promise((resolve) => {
          setTimeout(async () => {
            const notifications = await self.registration.getNotifications({
              tag: options.tag,
            });
            notifications.forEach((notification) => notification.close());
            resolve();
          }, CALL_RING_DURATION_MS);
        });
      }
      if (handledElsewhere) {
        await new Promise((resolve) => setTimeout(resolve, 4000));
        const shown = await self.registration.getNotifications({ tag: options.tag });
        shown.forEach((notification) => notification.close());
      }
    })(),
  );
});

// Notification click event (body tap or Accept / Reject actions)
self.addEventListener("notificationclick", (event) => {
  console.log("Notification click received:", event);

  event.notification.close();

  const data = event.notification.data || {};
  const isCall = data.type === "incoming_call";
  const action = event.action || "";

  event.waitUntil(
    (async () => {
      const otherAccount = await otherAccountFor(data);
      if (!otherAccount) return openNotification(data, isCall, action);
      return openForAccount(
        otherAccount,
        isCall
          ? await buildCallOpenUrl(data, action === "accept_call" ? "accept" : "")
          : data.url || data.link || "/",
      );
    })(),
  );
});

// For the account in use, or with only one account.
async function openNotification(data, isCall, action) {
  if (!isCall) {
    return focusOrOpenCallClient(data.url || data.link || "/", null);
  }

  // Reject from notification action — notify open clients + open with reject if needed
  if (action === "reject_call") {
    const clientList = await clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });
    if (clientList.length) {
      for (const client of clientList) {
        try {
          client.postMessage({
            type: "INCOMING_CALL_ACTION",
            action: "reject",
            data,
          });
        } catch (_) {}
      }
      const focused = clientList.find((c) => "focus" in c);
      if (focused) await focused.focus();
      return focused;
    }
    return focusOrOpenCallClient(await buildCallOpenUrl(data, "reject"), {
      type: "INCOMING_CALL_ACTION",
      action: "reject",
      data,
    });
  }

  // Accept from notification action — open app and auto-answer
  if (action === "accept_call") {
    return focusOrOpenCallClient(await buildCallOpenUrl(data, "accept"), {
      type: "INCOMING_CALL_ACTION",
      action: "accept",
      data,
    });
  }

  // Body tap — open incoming call UI (ringtone continues in-app)
  return focusOrOpenCallClient(await buildCallOpenUrl(data), {
    type: "INCOMING_CALL_PUSH",
    data,
  });
}

// Background sync for offline notifications
self.addEventListener("sync", (event) => {
  if (event.tag === "background-sync") {
    event.waitUntil(
      Promise.resolve().then(() => {
        console.log("Background sync triggered");
        // Handle background sync logic here
      }),
    );
  }
});

// Message event - handle messages from main thread
self.addEventListener("message", (event) => {
  console.log("Service Worker received message:", event.data);

  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});
