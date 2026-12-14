import {
  MAX_THUMBNAILS,
  loadThumbnail,
  saveThumbnails,
} from "./mediaThumbnails";

const A = "https://i.ytimg.com/vi/a/hqdefault.jpg";
const B = "https://i.ytimg.com/vi/b/hqdefault.jpg";
let kept;
let online;

const picture = (type = "image/jpeg", ok = true) => {
  const response = {
    ok,
    blob: async () => ({ type, size: 3 }),
    clone: () => response,
  };
  return response;
};

beforeEach(() => {
  kept = new Map();
  online = jest.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  global.caches = {
    open: async () => ({
      match: async (url) => kept.get(url),
      put: async (url, response) => kept.set(url, response),
      keys: async () => [...kept.keys()],
      delete: async (url) => kept.delete(url),
    }),
  };
  global.fetch = jest.fn(async () => picture());
});

afterEach(() => {
  online.mockRestore();
  delete global.caches;
});

it("keeps each picture once, and reads it without a connection", async () => {
  await saveThumbnails([A, "", undefined, A, B, "data:image/png;base64,AA"]);
  expect([...kept.keys()]).toEqual([A, B]);
  expect(global.fetch).toHaveBeenCalledTimes(2);

  online.mockReturnValue(false);
  global.fetch.mockRejectedValue(new TypeError("offline"));
  expect(await loadThumbnail(A)).toEqual({ type: "image/jpeg", size: 3 });
  await saveThumbnails([A, "https://x.test/new.jpg"]);
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

it("does not keep errors or things that are not pictures", async () => {
  global.fetch.mockResolvedValueOnce(picture("image/jpeg", false));
  expect(await loadThumbnail(A)).toBeNull();
  global.fetch.mockResolvedValueOnce(picture("text/html"));
  expect(await loadThumbnail(A)).toBeNull();
  const video = { ...picture(), headers: new Headers({ "content-type": "video/mp4" }) };
  video.blob = jest.fn();
  global.fetch.mockResolvedValueOnce(video);
  expect(await loadThumbnail(A)).toBeNull();
  expect(video.blob).not.toHaveBeenCalled();
  global.fetch.mockRejectedValueOnce(new TypeError("not allowed"));
  expect(await loadThumbnail(A)).toBeNull();
  expect(kept.size).toBe(0);
  expect(await loadThumbnail(A)).not.toBeNull();
});

it("still loads where nothing can be kept, and drops the oldest when full", async () => {
  delete global.caches;
  expect(await loadThumbnail(A)).not.toBeNull();
  await saveThumbnails([A]);

  global.caches = { open: async () => ({ match: async (url) => kept.get(url), put: async (url, response) => kept.set(url, response), keys: async () => [...kept.keys()], delete: async (url) => kept.delete(url) }) };
  for (let i = 0; i < MAX_THUMBNAILS; i += 1) kept.set(`https://x.test/${i}`, picture());
  await saveThumbnails([B]);
  expect(kept.size).toBe(MAX_THUMBNAILS);
  expect(kept.has("https://x.test/0")).toBe(false);
  expect(kept.has(B)).toBe(true);
});
