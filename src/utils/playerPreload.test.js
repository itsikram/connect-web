const MB = 1024 ** 2;
const url = (name) => `https://media.example.com/${name}.mp4`;

let preload;
let callSession;
let requests;
let connection;

const setOnLine = (value) =>
  Object.defineProperty(navigator, "onLine", { value, configurable: true });

const setConnection = (type, saveData = false) => {
  const target = new EventTarget();
  connection = Object.assign(target, { type, saveData });
  Object.defineProperty(navigator, "connection", {
    value: connection,
    configurable: true,
  });
};

const settle = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};

// Each fetch waits until the test answers it.
const answer = async (
  name,
  { status = 200, type = "video/mp4", size = 10 * MB, announce = true } = {},
) => {
  const request = requests.find((r) => r.url === url(name) && !r.done);
  if (!request) throw new Error(`${name} was not requested`);
  request.done = true;
  request.resolve({
    status,
    headers: {
      get: (key) =>
        ({ "content-type": type, "content-length": announce ? String(size) : null })[
          key
        ] ?? null,
    },
    blob: async () => ({ size, name }),
  });
  await settle();
};

const asked = () => requests.map((r) => r.url.match(/([\w-]+)\.mp4$/)[1]);
const isSaved = (name) => preload.getPlayableSrc(url(name)) !== url(name);

const plan = async (owner, current, upcoming, playing = true) => {
  preload.setPreloadPlan(owner, {
    current: url(current),
    upcoming: upcoming.map(url),
    playing,
  });
  await settle();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetModules();
  jest.spyOn(console, "warn").mockImplementation(() => {});
  requests = [];
  setOnLine(true);
  setConnection("wifi");
  global.fetch = jest.fn(
    (target, { signal }) =>
      new Promise((resolve, reject) => {
        const request = { url: target, resolve, reject, aborted: false };
        signal.addEventListener("abort", () => {
          request.aborted = true;
          request.done = true;
          reject(new DOMException("Aborted", "AbortError"));
        });
        requests.push(request);
      }),
  );
  URL.createObjectURL = jest.fn((blob) => `blob:test/${blob.name}`);
  URL.revokeObjectURL = jest.fn();
  callSession = require("./callSession");
  preload = require("./playerPreload");
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test("reads the connection: Wi-Fi loads all, anything else only the next", () => {
  const mode = (type, saveData, onLine = true) =>
    preload.preloadModeFor({ onLine, connection: { type, saveData } });
  expect(mode("wifi")).toBe("all");
  expect(mode("ethernet")).toBe("all");
  expect(mode("wifi", true)).toBe("next");
  expect(mode("cellular")).toBe("next");
  expect(mode("none")).toBe("none");
  expect(mode("wifi", false, false)).toBe("none");
  // iPhone and desktop browsers do not say.
  expect(preload.preloadModeFor({ onLine: true, connection: null })).toBe("next");
  expect(preload.preloadModeFor({ onLine: true, connection: {} })).toBe("next");
});

test("lists the tracks still to come, wrapping only when repeating", () => {
  const list = ["a", "b", "c", "d"].map((u) => ({ url: u }));
  expect(preload.upcomingUrls(list, 1, false)).toEqual(["c", "d"]);
  expect(preload.upcomingUrls(list, 1, true)).toEqual(["c", "d", "a"]);
  expect(preload.upcomingUrls(list, 3, false)).toEqual([]);
});

test("skips device files, live streams and YouTube pages", () => {
  expect(preload.canPreload(url("a"))).toBe(true);
  expect(preload.canPreload("/api/media/main/file/a.mp4")).toBe(true);
  expect(preload.canPreload("blob:https://x/1")).toBe(false);
  expect(preload.canPreload("https://x.com/live.m3u8?x=1")).toBe(false);
  expect(preload.canPreload("https://www.youtube.com/watch?v=1")).toBe(false);
  expect(preload.canPreload("https://notyoutube.com/a.mp4")).toBe(true);
});

test("on Wi-Fi loads every next track, one at a time and in order", async () => {
  await plan("page", "a", ["b", "c", "d"]);
  expect(asked()).toEqual(["b"]);
  await answer("b");
  expect(asked()).toEqual(["b", "c"]);
  await answer("c");
  await answer("d");
  expect(asked()).toEqual(["b", "c", "d"]);
  expect(["b", "c", "d"].every(isSaved)).toBe(true);
  expect(isSaved("a")).toBe(false);
});

test("on mobile data loads only the next track, then the one after it", async () => {
  setConnection("cellular");
  await plan("page", "a", ["b", "c", "d"]);
  await answer("b");
  expect(asked()).toEqual(["b"]);
  await plan("page", "b", ["c", "d"]);
  await answer("c");
  expect(asked()).toEqual(["b", "c"]);
});

test("leaving Wi-Fi stops a later track but keeps the next one going", async () => {
  await plan("page", "a", ["b", "c"]);
  await answer("b");
  const later = requests[1];
  connection.type = "cellular";
  connection.dispatchEvent(new Event("change"));
  await settle();
  expect(later.aborted).toBe(true);
  expect(requests).toHaveLength(2);
});

test("waits until playback starts and while a call is on", async () => {
  await plan("page", "a", ["b", "c"], false);
  expect(asked()).toEqual([]);
  await plan("page", "a", ["b", "c"], true);
  expect(asked()).toEqual(["b"]);
  callSession.markCallActive("audio", "x");
  await settle();
  expect(requests[0].aborted).toBe(true);
  expect(requests).toHaveLength(1);
  callSession.markCallIdle("audio");
  await settle();
  expect(asked()).toEqual(["b", "b"]);
});

test("gives up on a failing track after two tries and goes on", async () => {
  await plan("page", "a", ["b", "c"]);
  await answer("b", { status: 500 });
  await answer("b", { status: 500 });
  expect(asked()).toEqual(["b", "b", "c"]);
  await answer("c");
  // A new current track is a new chance.
  await plan("page", "x", ["b"]);
  expect(asked()).toEqual(["b", "b", "c", "b"]);
});

test("stops a web page or an oversized file before reading it", async () => {
  await plan("page", "a", ["b", "c", "d"]);
  const [page] = requests;
  await answer("b", { type: "text/html" });
  expect(page.aborted).toBe(true);
  const big = requests[1];
  await answer("c", { size: preload.MAX_TRACK_BYTES + 1 });
  expect(big.aborted).toBe(true);
  expect(asked()).toEqual(["b", "c", "d"]);
  expect(isSaved("b") || isSaved("c")).toBe(false);
});

test("stays under the size limit without dropping nearer tracks", async () => {
  await plan("page", "a", ["b", "c", "d"]);
  await answer("b", { size: 250 * MB });
  await answer("c", { size: 240 * MB });
  await answer("d", { size: 100 * MB });
  expect([isSaved("b"), isSaved("c"), isSaved("d")]).toEqual([true, true, false]);
  expect(requests).toHaveLength(3); // no endless retry
  // Once "b" has been played it makes way.
  await plan("page", "c", ["d"]);
  await answer("d", { size: 100 * MB });
  expect([isSaved("b"), isSaved("c"), isSaved("d")]).toEqual([false, true, true]);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test/b");
});

test("a size the server did not announce is still checked", async () => {
  await plan("page", "a", ["b"]);
  await answer("b", { size: preload.MAX_TRACK_BYTES + 1, announce: false });
  expect(isSaved("b")).toBe(false);
  expect(requests).toHaveLength(1);
});

test("handing over to the pop-out keeps the download; closing stops it", async () => {
  await plan("page", "a", ["b", "c"]);
  await answer("b");
  preload.setPreloadPlan("page", null);
  await settle();
  jest.advanceTimersByTime(preload.HANDOVER_MS / 2);
  await plan("pop-out", "a", ["b", "c"]);
  jest.advanceTimersByTime(preload.HANDOVER_MS * 2);
  expect(requests[1].aborted).toBe(false);

  preload.setPreloadPlan("pop-out", null);
  jest.advanceTimersByTime(preload.HANDOVER_MS);
  await settle();
  expect(requests[1].aborted).toBe(true);
  expect(isSaved("b")).toBe(true);
  jest.advanceTimersByTime(preload.RELEASE_AFTER_MS);
  expect(isSaved("b")).toBe(false);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test/b");
});

test("a playing track keeps its source; the next one uses its copy", async () => {
  // Fresh module registry: the hooks must share React with the renderer.
  const FreshReact = require("react");
  const { act: freshAct } = require("react-dom/test-utils");
  const { createRoot: freshRoot } = require("react-dom/client");
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const playlist = [{ url: url("a") }, { url: url("b") }, { url: url("c") }];
  let player;
  const Player = ({ index }) => {
    preload.useTrackPreload({
      owner: "page",
      playlist,
      index,
      looping: true,
      enabled: true,
      playing: true,
    });
    player = preload.usePlayableSrc(playlist[index].url, String(index));
    return null;
  };
  const host = freshRoot(document.createElement("div"));
  const show = (index) =>
    freshAct(async () => {
      host.render(FreshReact.createElement(Player, { index }));
      await settle();
    });

  await show(0);
  expect(player.src).toBe(url("a"));
  await freshAct(() => answer("b"));
  await freshAct(() => answer("c"));
  await show(1);
  expect(player.src).toBe("blob:test/b");
  // "a" is loaded again for the repeat while "b" plays.
  await freshAct(() => answer("a"));
  await show(1);
  expect(player.src).toBe("blob:test/b");

  // A copy that will not play falls back to streaming, for good.
  await freshAct(async () => player.onPlaybackError());
  expect(player.src).toBe(url("b"));
  await show(0);
  expect(player.src).toBe("blob:test/a");
  await show(1);
  expect(player.src).toBe(url("b"));
  await freshAct(async () => host.unmount());
});

const OWN = "https://api.example.com/api/media/drive-1";
const ownUrl = (name) => `${OWN}/${name.repeat(12)}/${name}.mp4`;
const light = (name) => `${ownUrl(name)}?audio=1`;
const answerUrl = async (target, size = 4 * MB) => {
  const request = requests.find((r) => r.url === target && !r.done);
  if (!request) throw new Error(`${target} was not requested`);
  request.done = true;
  request.resolve({
    status: 200,
    headers: { get: (key) => (key === "content-type" ? "audio/mp4" : null) },
    blob: async () => ({ size, name: target.slice(OWN.length + 14) }),
  });
  await settle();
};

test("asks for the sound only of videos on our server, and nothing else", () => {
  expect(preload.audioOnlyUrl(ownUrl("a"))).toBe(light("a"));
  expect(preload.audioOnlyUrl(`${ownUrl("a")}#t=5`)).toBe(light("a"));
  expect(preload.audioOnlyUrl(`${OWN}/${"a".repeat(12)}`)).toBe(
    `${OWN}/${"a".repeat(12)}?audio=1`,
  );
  [
    light("a"),
    `${OWN}/${"a".repeat(12)}/song.mp3`,
    `${OWN}/${"a".repeat(12)}/song.M4A`,
    "https://media.example.com/a.mp4",
    "blob:https://connect.example.com/123",
    "",
  ].forEach((same) => expect(preload.audioOnlyUrl(same)).toBe(same));
});

test("audio mode preloads the sound only, except where a full copy is here", async () => {
  const list = (audioOnly) => {
    preload.setPreloadPlan("page", {
      current: ownUrl("a"),
      upcoming: [ownUrl("b"), ownUrl("c"), url("d")],
      playing: true,
      audioOnly,
    });
    return settle();
  };
  await list(false);
  expect(requests.map((r) => r.url)).toEqual([ownUrl("b")]);
  await answerUrl(ownUrl("b"), 40 * MB);
  expect(requests[1].url).toBe(ownUrl("c"));

  // Switching cancels the big download for the small one; "b" is already here.
  await list(true);
  expect(requests[1].aborted).toBe(true);
  expect(requests[2].url).toBe(light("c"));
  await answerUrl(light("c"));
  expect(requests[3].url).toBe(url("d"));

  expect(preload.getPlayableSrc(ownUrl("b"), true)).toBe("blob:test/b.mp4");
  expect(preload.getPlayableSrc(ownUrl("c"), true)).toBe(
    "blob:test/c.mp4?audio=1",
  );
  // The sound alone is no use once the picture is wanted.
  expect(preload.getPlayableSrc(ownUrl("c"), false)).toBe(ownUrl("c"));
});

test("switching mode changes the source; failures step down to the full video", async () => {
  const FreshReact = require("react");
  const { act: freshAct } = require("react-dom/test-utils");
  const { createRoot: freshRoot } = require("react-dom/client");
  global.IS_REACT_ACT_ENVIRONMENT = true;
  let player;
  const Player = ({ name, audioOnly }) => {
    player = preload.usePlayableSrc(ownUrl(name), name, audioOnly);
    return null;
  };
  const host = freshRoot(document.createElement("div"));
  const show = (name, audioOnly) =>
    freshAct(async () => {
      host.render(FreshReact.createElement(Player, { name, audioOnly }));
    });
  const fail = () => freshAct(async () => player.onPlaybackError());

  await show("a", false);
  expect(player.src).toBe(ownUrl("a"));
  await show("a", true);
  expect(player.src).toBe(light("a"));
  await fail();
  expect(player.src).toBe(ownUrl("a"));
  // Nothing left to step down to.
  await fail();
  expect(player.src).toBe(ownUrl("a"));

  // Another track gets a fresh start, and so does this one when it returns.
  await show("b", true);
  expect(player.src).toBe(light("b"));
  await show("a", true);
  expect(player.src).toBe(light("a"));
  await freshAct(async () => host.unmount());
});
