import {
  IDLE_CLOSE_MS,
  LOAD_RETRY_BASE_MS,
  __resetOnDeviceExpressionsForTests,
  isOnDeviceExpressionDetectionRunning,
  FACE_MODEL_CACHE,
  loadFaceLandmarker,
  preloadFaceLandmarker,
  startOnDeviceExpressionDetection,
} from "./onDeviceExpressions";

let mockCreate;
const mockLandmarkers = [];

jest.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: () => Promise.resolve({}) },
  FaceLandmarker: { createFromOptions: (...args) => mockCreate(...args) },
}));

const newLandmarker = () => {
  const landmarker = {
    detectForVideo: jest.fn(() => ({ faceLandmarks: [], faceBlendshapes: [] })),
    close: jest.fn(),
  };
  mockLandmarkers.push(landmarker);
  return landmarker;
};

// A playing camera <video>: every read of currentTime is a new frame.
const playingVideo = () => {
  let time = 0;
  return {
    readyState: 4,
    videoWidth: 640,
    get currentTime() {
      time += 1;
      return time;
    },
  };
};

let hidden = false;
const setHidden = (value) => {
  hidden = value;
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeAll(() => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
});

beforeEach(() => {
  jest.useFakeTimers();
  hidden = false;
  mockLandmarkers.length = 0;
  mockCreate = jest.fn(() => Promise.resolve(newLandmarker()));
  // No network in tests: MediaPipe (mocked) is left to get the model itself.
  global.fetch = jest.fn(() => Promise.reject(new Error("no network")));
  __resetOnDeviceExpressionsForTests();
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  __resetOnDeviceExpressionsForTests();
  jest.useRealTimers();
  console.warn.mockRestore();
});

const detections = () => mockLandmarkers.reduce((n, l) => n + l.detectForVideo.mock.calls.length, 0);

describe("on-device expression detection", () => {
  it("runs only one detection per tab", async () => {
    const first = await startOnDeviceExpressionDetection(playingVideo());
    await startOnDeviceExpressionDetection(playingVideo());
    expect(mockCreate).toHaveBeenCalledTimes(1);
    const before = detections();
    jest.advanceTimersByTime(66 * 10);
    // One loop at up to 20 fps, not two.
    expect(detections() - before).toBeLessThanOrEqual(14);
    first.stop(); // already replaced: harmless
    expect(isOnDeviceExpressionDetectionRunning()).toBe(true);
  });

  it("does nothing while the tab is hidden and resumes when it is shown", async () => {
    const detector = await startOnDeviceExpressionDetection(playingVideo());
    setHidden(true);
    jest.advanceTimersByTime(200);
    const atHide = detections();
    jest.advanceTimersByTime(5000);
    expect(detections()).toBe(atHide);
    // No timer keeps waking up a hidden tab.
    expect(jest.getTimerCount()).toBe(0);

    setHidden(false);
    jest.advanceTimersByTime(66 * 5);
    expect(detections()).toBeGreaterThan(atHide);
    detector.stop();
  });

  it("closes the landmarker a while after the last detection stopped", async () => {
    const first = await startOnDeviceExpressionDetection(playingVideo());
    first.stop();
    jest.advanceTimersByTime(IDLE_CLOSE_MS / 2);
    // Back to a chat soon: the same landmarker, no new download.
    const second = await startOnDeviceExpressionDetection(playingVideo());
    expect(mockCreate).toHaveBeenCalledTimes(1);
    second.stop();
    expect(mockLandmarkers[0].close).not.toHaveBeenCalled();
    jest.advanceTimersByTime(IDLE_CLOSE_MS);
    await Promise.resolve();
    expect(mockLandmarkers[0].close).toHaveBeenCalledTimes(1);
    expect(isOnDeviceExpressionDetectionRunning()).toBe(false);
  });

  it("does not download the model again right after it failed", async () => {
    mockCreate = jest.fn(() => Promise.reject(new Error("offline")));
    await expect(startOnDeviceExpressionDetection(playingVideo())).rejects.toThrow("offline");
    const attempts = mockCreate.mock.calls.length; // GPU, then CPU
    await expect(startOnDeviceExpressionDetection(playingVideo())).rejects.toMatchObject({
      code: "EXPRESSIONS_BACKOFF",
    });
    expect(mockCreate).toHaveBeenCalledTimes(attempts);
    // Someone pressing Start again is not told to wait.
    await expect(startOnDeviceExpressionDetection(playingVideo(), { retryNow: true })).rejects.toThrow("offline");
    expect(mockCreate.mock.calls.length).toBeGreaterThan(attempts);

    mockCreate = jest.fn(() => Promise.resolve(newLandmarker()));
    jest.advanceTimersByTime(2 * LOAD_RETRY_BASE_MS + 10);
    await expect(loadFaceLandmarker()).resolves.toBeTruthy();
  });

  it("stops and reports when detection keeps failing", async () => {
    mockCreate = jest.fn(() =>
      Promise.resolve({
        detectForVideo: jest.fn(() => {
          throw new Error("context lost");
        }),
        close: jest.fn(),
      }),
    );
    const onError = jest.fn();
    await startOnDeviceExpressionDetection(playingVideo(), { onError });
    for (let i = 0; i < 20; i += 1) {
      jest.advanceTimersByTime(100);
      // The CPU landmarker loads through a few promises.
      for (let j = 0; j < 10; j += 1) await Promise.resolve();
    }
    expect(onError).toHaveBeenCalledTimes(1);
    expect(isOnDeviceExpressionDetectionRunning()).toBe(false);
  });

  describe("the model's download", () => {
    const bytes = new Uint8Array(1200000);
    const answer = () => ({ ok: true, arrayBuffer: () => Promise.resolve(bytes.buffer) });
    let saved;
    beforeEach(() => {
      saved = new Map();
      global.fetch = jest.fn(() => Promise.resolve(answer()));
      global.Response = class {
        constructor(body) {
          this.body = body;
        }
        arrayBuffer() {
          return Promise.resolve(this.body.buffer);
        }
      };
      global.caches = {
        open: jest.fn(() =>
          Promise.resolve({
            match: (url) => Promise.resolve(saved.get(url)),
            put: (url, response) => Promise.resolve(saved.set(url, response)),
          }),
        ),
      };
    });
    afterEach(() => {
      delete global.caches;
      delete global.Response;
    });

    it("happens once, then the copy on this device is used", async () => {
      await loadFaceLandmarker();
      expect(global.caches.open).toHaveBeenCalledWith(FACE_MODEL_CACHE);
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockCreate.mock.calls[0][1].baseOptions.modelAssetBuffer).toHaveLength(bytes.length);

      __resetOnDeviceExpressionsForTests(); // the next visit
      await loadFaceLandmarker();
      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(mockCreate.mock.calls[1][1].baseOptions.modelAssetBuffer).toHaveLength(bytes.length);
    });

    it("is left to MediaPipe when it fails here", async () => {
      global.fetch = jest.fn(() => Promise.reject(new Error("blocked")));
      await loadFaceLandmarker();
      expect(mockCreate.mock.calls[0][1].baseOptions.modelAssetPath).toMatch(/face_landmarker\.task$/);
    });

    it("can be started ahead, and is freed again when nothing uses it", async () => {
      await preloadFaceLandmarker();
      expect(mockCreate).toHaveBeenCalledTimes(1);
      const detector = await startOnDeviceExpressionDetection(playingVideo());
      expect(mockCreate).toHaveBeenCalledTimes(1);
      detector.stop();
      jest.advanceTimersByTime(IDLE_CLOSE_MS);
      await Promise.resolve();
      expect(mockLandmarkers[0].close).toHaveBeenCalledTimes(1);
    });
  });
});
