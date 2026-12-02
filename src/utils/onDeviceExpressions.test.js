import {
  IDLE_CLOSE_MS,
  LOAD_RETRY_BASE_MS,
  __resetOnDeviceExpressionsForTests,
  isOnDeviceExpressionDetectionRunning,
  loadFaceLandmarker,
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
    // One loop at ~15 fps, not two.
    expect(detections() - before).toBeLessThanOrEqual(11);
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

    mockCreate = jest.fn(() => Promise.resolve(newLandmarker()));
    jest.advanceTimersByTime(LOAD_RETRY_BASE_MS + 10);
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
});
