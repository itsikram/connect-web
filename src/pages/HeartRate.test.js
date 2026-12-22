import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import HeartRate from "./HeartRate";

// Menu → Heart rate, driven the way a phone drives it: press Start, the
// camera opens, frames arrive. The camera, the <video>, the canvas and (in
// Face mode) the face detector are stand-ins (jsdom has none); everything
// else is the real page and the real estimator. jsdom has no
// requestVideoFrameCallback, so frames come through the page's timer, as on
// browsers without it.

// The face detector: finds the face (or not) every time the page lets it run.
const mockDetector = { fail: false, ms: 60, visible: true, waits: [], running: 0 };
jest.mock("../utils/onDeviceExpressions", () => ({
  startOnDeviceExpressionDetection: (video, { onFrame, pace }) => {
    if (mockDetector.fail) return Promise.reject(new Error("the face model did not load"));
    let timer = 0;
    const tick = () => {
      const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
      points[33] = { x: 0.4, y: 0.42 };
      points[263] = { x: 0.6, y: 0.42 };
      points[10] = { x: 0.5, y: 0.2 };
      points[152] = { x: 0.5, y: 0.78 };
      onFrame({
        landmarks: mockDetector.visible ? points : null,
        at: performance.now() - mockDetector.ms,
        ms: mockDetector.ms,
        width: 320,
        height: 240,
      });
      const wait = pace(mockDetector.ms);
      mockDetector.waits.push(wait);
      timer = setTimeout(tick, wait + mockDetector.ms);
    };
    timer = setTimeout(tick, 400);
    mockDetector.running += 1;
    return Promise.resolve({
      stop: () => {
        clearTimeout(timer);
        mockDetector.running -= 1;
      },
    });
  },
}));

// Blood volume 0..1 at time t (s).
function pulse(t, bpm) {
  const period = 60 / bpm;
  const x = (t % period) / period;
  return Math.exp(-((x - 0.2) ** 2) / (2 * 0.06 ** 2)) + 0.4 * Math.exp(-((x - 0.48) ** 2) / (2 * 0.07 ** 2));
}

// Each test plays up to a minute of camera frames.
jest.setTimeout(120000);

let seed = 1;
const noise = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296 - 0.5;
};

// What the camera shows: (x 0..1, y 0..1, seconds) -> [r, g, b].
let picture = () => [0, 0, 0];
let track;

const fingertip = (bpm, colour) => (x, y, t) => {
  const p = pulse(t, bpm);
  return colour(x, p);
};
// Typical phone: the flash clips red; green and blue carry the pulse.
const red = (x, p) => [255, (95 - 40 * x) * (1 - 0.03 * p), (30 - 10 * x) * (1 - 0.03 * p)];
// Strong flash: an orange picture, green high.
const orange = (x, p) => [255, (228 - 30 * x) * (1 - 0.02 * p), (120 - 40 * x) * (1 - 0.03 * p)];
const room = (x, y) => ((Math.floor(x * 9) + Math.floor(y * 7)) % 2 ? [150, 150, 145] : [60, 70, 90]);
const dark = () => [9, 4, 4];
// A face: skin whose colour follows the pulse (green most), in a given light.
const faceSkin = (bpm, tone) => (x, y, t) => {
  const p = 0.016 * pulse(t, bpm);
  return [tone[0] * (1 - 0.33 * p), tone[1] * (1 - 0.77 * p), tone[2] * (1 - 0.53 * p)];
};
const daylight = [182, 132, 108];
const screenLight = [96, 104, 132]; // bluish: a screen or a cool lamp

beforeEach(() => {
  jest.useFakeTimers();
  seed = 1;
  localStorage.clear();
  localStorage.setItem("heart_rate_mode", "finger");
  Object.assign(mockDetector, { fail: false, ms: 60, visible: true, waits: [], running: 0 });
  track = {
    stopped: false,
    stop: jest.fn(() => {
      track.stopped = true;
    }),
    addEventListener: jest.fn(),
    getCapabilities: () => ({ torch: true }),
    getSettings: () => ({ torch: true, deviceId: "back" }),
    applyConstraints: jest.fn(() => Promise.resolve()),
  };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: jest.fn(() => Promise.resolve(stream)),
      getSupportedConstraints: () => ({ torch: true }),
      enumerateDevices: () => Promise.resolve([]),
    },
  });
  Object.defineProperty(HTMLMediaElement.prototype, "readyState", { configurable: true, get: () => 4 });
  Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 320 });
  Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => 240 });
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  // A 2D context that "draws" the current camera picture.
  HTMLCanvasElement.prototype.getContext = function getContext() {
    const canvas = this;
    return {
      setTransform() {},
      clearRect() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      closePath() {},
      stroke() {},
      ellipse() {},
      setLineDash() {},
      drawImage() {},
      getImageData(x0, y0, w, h) {
        const t = performance.now() / 1000;
        const data = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const [r, g, b] = picture((x0 + x) / canvas.width, (y0 + y) / canvas.height, t);
            const p = (y * w + x) * 4;
            data[p] = Math.round(r + 2 * noise());
            data[p + 1] = Math.round(g + 2 * noise());
            data[p + 2] = Math.round(b + 2 * noise());
            data[p + 3] = 255;
          }
        return { data };
      },
    };
  };
});

afterEach(() => {
  jest.useRealTimers();
});

// Lets the camera start (a chain of promises), then runs the clock.
const settle = async () => {
  for (let i = 0; i < 30; i++) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => {
      await Promise.resolve();
    });
  }
};
const run = async (seconds, until) => {
  for (let i = 0; i < seconds * 4; i++) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => {
      jest.advanceTimersByTime(250);
    });
    if (until && i % 4 === 3 && until()) return (i + 1) / 4;
  }
  return seconds;
};
const start = async () => {
  render(<HeartRate />);
  fireEvent.click(screen.getByRole("button", { name: /start/i }));
  await settle();
};
const savedBpm = () => JSON.parse(localStorage.getItem("heart_rate_history"))[0].bpm;
// The scan ended (with a reading, or with the reason there is none): the Stop
// button is gone. A text query, because role queries are slow in a long loop.
const finished = () => !screen.queryByText(/^\s*Stop\s*$/);

test("reads a fingertip pulse and saves it", async () => {
  picture = fingertip(72, red);
  await start();
  expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] });
  await run(3);
  expect(screen.getByText(/Hold still… \d+ s/)).toBeInTheDocument();
  const took = await run(40, finished);
  expect(screen.getByText(/Done\. Measure again/)).toBeInTheDocument();
  expect(Math.abs(savedBpm() - 72)).toBeLessThanOrEqual(2);
  expect(screen.getAllByText(String(savedBpm())).length).toBeGreaterThan(0); // the big number and the history
  expect(took).toBeLessThan(25);
  expect(JSON.parse(localStorage.getItem("heart_rate_history"))[0]).toMatchObject({ mode: "finger" });
  expect(track.stopped).toBe(true); // camera and flash off again
});

test("reads when a strong flash turns the picture orange", async () => {
  picture = fingertip(84, orange);
  await start();
  await run(45, finished);
  expect(screen.getByText(/Done\. Measure again/)).toBeInTheDocument();
  expect(Math.abs(savedBpm() - 84)).toBeLessThanOrEqual(2);
});

test("carries on when the fingertip slips off for a moment", async () => {
  let slipped = false;
  const finger = fingertip(66, red);
  picture = (x, y, t) => (slipped ? room(x, y) : finger(x, y, t));
  await start();
  await run(8);
  slipped = true;
  await run(1.5);
  expect(screen.getByText("Keep your fingertip on the camera")).toBeInTheDocument();
  slipped = false;
  const took = await run(40, finished);
  expect(screen.getByText(/Done\. Measure again/)).toBeInTheDocument();
  expect(Math.abs(savedBpm() - 66)).toBeLessThanOrEqual(2);
  expect(8 + 1.5 + took).toBeLessThan(30); // the count did not start again
});

test("without a fingertip the scan ends by itself and says so", async () => {
  picture = room;
  await start();
  await run(5);
  expect(screen.getByText("Place your fingertip over the camera and flash")).toBeInTheDocument();
  await run(60, finished);
  expect(screen.getByRole("alert")).toHaveTextContent(/No fingertip was found on the camera/);
  expect(track.stopped).toBe(true);
  expect(screen.getByRole("button", { name: /start/i })).toBeInTheDocument();
});

test("says what to fix when hardly any light gets through, then why there is no reading", async () => {
  picture = dark;
  await start();
  await run(8);
  expect(screen.getByRole("status")).toHaveTextContent(/Cover the flash too/);
  await run(60, finished);
  expect(screen.getByRole("alert")).toHaveTextContent(/Not enough light came through your finger/);
  expect(track.stopped).toBe(true);
});

// Camera calls that never answer (seen on some phones) must not hold the
// scan at "Starting the camera…".
test("starts scanning when the browser never answers the camera list", async () => {
  picture = fingertip(70, red);
  track.getCapabilities = () => ({}); // this camera has no flash: the page looks for another one
  navigator.mediaDevices.enumerateDevices = () => new Promise(() => {});
  await start();
  expect(screen.getByText("Starting the camera…")).toBeInTheDocument();
  await run(3);
  expect(screen.queryByText("Starting the camera…")).not.toBeInTheDocument();
  expect(screen.getByText(/Hold still… \d+ s|Place your fingertip over the camera/)).toBeInTheDocument();
});

test("starts scanning when the flash never answers", async () => {
  picture = fingertip(70, red);
  track.applyConstraints = jest.fn(() => new Promise(() => {}));
  await start();
  await run(5);
  expect(screen.getByText(/Hold still… \d+ s|Place your fingertip over the camera/)).toBeInTheDocument();
  expect(screen.getByText(/This browser can't turn on the flash/)).toBeInTheDocument();
});

test("a camera that gives no picture ends the scan and says so", async () => {
  Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 0 });
  await start();
  await run(20, finished);
  expect(screen.getByRole("alert")).toHaveTextContent(/The camera didn't give a picture/);
  expect(track.stopped).toBe(true);
});

describe("face mode", () => {
  beforeEach(() => localStorage.setItem("heart_rate_mode", "face"));

  test("reads the pulse from a face, also in bluish light on a slow phone", async () => {
    mockDetector.ms = 300; // one face detection takes this long
    picture = faceSkin(76, screenLight);
    await start();
    await run(3);
    expect(screen.getByText(/Hold still and breathe normally… \d+ s/)).toBeInTheDocument();
    const took = await run(60, finished);
    expect(screen.getByText(/Done\. Measure again/)).toBeInTheDocument();
    expect(Math.abs(savedBpm() - 76)).toBeLessThanOrEqual(2);
    expect(took).toBeLessThan(40);
    expect(JSON.parse(localStorage.getItem("heart_rate_history"))[0]).toMatchObject({ mode: "face" });
    // The detector was given a fifth of the time at most; the rest went to the camera.
    expect(Math.min(...mockDetector.waits)).toBeGreaterThanOrEqual(4 * 250);
    expect(mockDetector.running).toBe(0); // detector and camera off again
    expect(track.stopped).toBe(true);
  });

  test("carries on when the face is out of view for a moment", async () => {
    const face = faceSkin(68, daylight);
    picture = (x, y, t) => (mockDetector.visible ? face(x, y, t) : room(x, y));
    await start();
    await run(9);
    mockDetector.visible = false;
    await run(2);
    expect(screen.getByText("Keep your face in view")).toBeInTheDocument();
    mockDetector.visible = true;
    const took = await run(60, finished);
    expect(screen.getByText(/Done\. Measure again/)).toBeInTheDocument();
    expect(Math.abs(savedBpm() - 68)).toBeLessThanOrEqual(2);
    expect(9 + 2 + took).toBeLessThan(45); // the count did not start again
  });

  test("measures inside the oval when the face model can't load", async () => {
    mockDetector.fail = true;
    picture = faceSkin(88, daylight);
    await start();
    await run(60, finished);
    expect(screen.getByText(/Done\. Measure again/)).toBeInTheDocument();
    expect(Math.abs(savedBpm() - 88)).toBeLessThanOrEqual(2);
  });

  test("without a face the scan ends by itself and says so", async () => {
    mockDetector.visible = false;
    picture = room;
    await start();
    await run(3);
    expect(screen.getByText("Look at the camera, face in view")).toBeInTheDocument();
    const took = await run(120, finished);
    expect(took).toBeLessThan(90);
    expect(screen.getByRole("alert")).toHaveTextContent("No face was found");
    expect(localStorage.getItem("heart_rate_history")).toBeNull();
    expect(mockDetector.running).toBe(0);
  });

  test("a face in the dark gets a hint, then the reason", async () => {
    // Hardly any light: the pulse drowns in camera noise.
    picture = () => [40 + 30 * noise(), 30 + 30 * noise(), 26 + 30 * noise()];
    await start();
    await run(6);
    expect(screen.getByRole("status")).toHaveTextContent("Your face is quite dark");
    await run(90, finished);
    expect(screen.getByRole("alert")).toHaveTextContent("There wasn't enough light on your face");
    expect(localStorage.getItem("heart_rate_history")).toBeNull();
  }, 300000); // a full minute of frames
});
