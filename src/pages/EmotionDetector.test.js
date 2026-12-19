import React from "react";
import { MemoryRouter } from "react-router-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockDetector = { options: null, stop: null, setFaceProfile: null };
jest.mock("../utils/onDeviceExpressions", () => ({
  preloadFaceLandmarker: jest.fn(),
  startOnDeviceExpressionDetection: jest.fn(),
}));

// eslint-disable-next-line import/first
import EmotionDetector from "./EmotionDetector";
// eslint-disable-next-line import/first
import { preloadFaceLandmarker, startOnDeviceExpressionDetection } from "../utils/onDeviceExpressions";
// eslint-disable-next-line import/first
import { createExpressionClassifier } from "../utils/expressionClassifier";
// eslint-disable-next-line import/first
import { averageFace } from "../utils/testing/averageFaces";
// eslint-disable-next-line import/first
import { loadFaceProfile, loadLastCheck } from "../utils/faceProfile";

jest.setTimeout(90000);

const track = { stop: null };
const flush = () =>
  act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
const open = () =>
  render(
    <MemoryRouter>
      <EmotionDetector />
    </MemoryRouter>,
  );
const click = async (name) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
  await flush();
};

let classifier;
// Plays the part of the camera: `faceOf()` is in view for `ms`.
const show = async (ms, faceOf) => {
  await act(async () => {
    for (let t = 0; t < ms; t += 50) {
      jest.advanceTimersByTime(50);
      const at = performance.now();
      const frame = faceOf();
      const result = classifier.update(frame, at);
      mockDetector.options.onFrame({
        result,
        inspect: classifier.inspect(),
        landmarks: frame ? frame.landmarks : null,
        blendshapes: {},
        ms: 12,
        at,
        delegate: "GPU",
        width: 640,
        height: 480,
      });
    }
  });
};

beforeEach(() => {
  jest.useFakeTimers("modern");
  localStorage.clear();
  classifier = createExpressionClassifier();
  mockDetector.stop = jest.fn();
  mockDetector.setFaceProfile = jest.fn((profile) => classifier.setProfile(profile));
  // CRA resets mock implementations before each test.
  startOnDeviceExpressionDetection.mockImplementation(async (video, options) => {
    mockDetector.options = options;
    return { stop: mockDetector.stop, setFaceProfile: mockDetector.setFaceProfile };
  });
  track.stop = jest.fn();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: jest.fn(async () => ({ getTracks: () => [track] })) },
  });
  HTMLMediaElement.prototype.play = jest.fn(async () => {});
  HTMLElement.prototype.scrollIntoView = jest.fn();
  HTMLCanvasElement.prototype.getContext = jest.fn(() => ({ clearRect() {}, beginPath() {}, arc() {}, fill() {} }));
});

afterEach(() => {
  jest.useRealTimers();
});

test("shows the mood live, counts the session, and releases the camera", async () => {
  const { unmount } = open();
  expect(screen.getByText("Not running")).toBeInTheDocument();
  // The model gets ready at once; the camera waits for Start.
  expect(preloadFaceLandmarker).toHaveBeenCalledTimes(1);
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();

  await click("Start");
  expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
  await show(2000, () => averageFace());
  expect(document.querySelector(".emo-now-label")).toHaveTextContent("Relaxed");
  await show(2000, () => averageFace("Smiling"));
  expect(document.querySelector(".emo-now-label")).toHaveTextContent("Happy");
  expect(Number(screen.getByRole("meter", { name: "Happy" }).getAttribute("aria-valuenow"))).toBeGreaterThan(85);
  expect(screen.getByText("This session")).toBeInTheDocument();

  // Not sure enough to show a friend, but the person sees what it leans to.
  await show(2000, () => averageFace("Fear", { strength: 0.4 }));
  expect(document.querySelector(".emo-now-label")).toHaveTextContent(/^Maybe scared$/);
  expect(document.querySelector(".emo-now-meta")).toHaveTextContent(/^\d+% sure$/);
  expect(document.querySelector(".emo-bar.is-active")).toHaveTextContent("Scared");
  expect(document.querySelector(".emo-share-list")).toHaveTextContent("Not sure");
  expect(document.querySelector(".emo-history li")).toHaveTextContent("Not sure");
  // Talking with the same face: the bars do not call it relaxed either.
  const syllable = () => 0.04 + 0.26 * (0.5 + 0.5 * Math.sin((6 * Math.PI * performance.now()) / 1000));
  await show(2400, () => averageFace("Fear", { strength: 0.5, shapes: { jawOpen: syllable() } }));
  expect(document.querySelector(".emo-now-label")).toHaveTextContent(/^Speaking/);
  expect(document.querySelector(".emo-bar.is-active")).not.toHaveTextContent("Relaxed");
  await show(300, () => null);
  expect(screen.getByText("I can't see a face. Look at the camera.")).toBeInTheDocument();

  unmount();
  expect(mockDetector.stop).toHaveBeenCalled();
  expect(track.stop).toHaveBeenCalled();
});

// Makes whatever face the page asks for.
const follow = (strength) => () => {
  const asked = document.querySelector(".emo-ask strong")?.textContent || "";
  const label = {
    Happy: "Smiling", Surprised: "Surprised", Angry: "Angry", Sad: "Sad", Scared: "Fear", Disgusted: "Disgust",
  }[asked.split(": ")[1]];
  return averageFace(label || "Neutral", { strength });
};
const finish = async (strength) => {
  for (let i = 0; i < 200 && document.querySelector(".emo-ask"); i += 1) await show(500, follow(strength));
};

test("learns the person's faces, checks itself, and can forget them", async () => {
  open();
  await click("Check accuracy");
  expect(screen.getByText("1 of 14")).toBeInTheDocument();
  await finish(0.68);
  const before = loadLastCheck();
  expect(before).toMatchObject({ total: 14, trained: false });
  expect(before.right).toBeLessThan(14);
  expect(screen.getAllByText(/leaned that way, but not sure enough/).length).toBeGreaterThan(0);

  await click("Teach it your face");
  await finish(0.68);
  expect(screen.getByText(/It now knows your faces/)).toBeInTheDocument();
  expect(loadFaceProfile()).toBeTruthy();
  expect(mockDetector.setFaceProfile).toHaveBeenCalledWith(loadFaceProfile());

  await click("Check again");
  await finish(0.68);
  expect(document.querySelector(".emo-check-score")).toHaveTextContent("14 right · 0 wrong · 0 not sure");
  expect(loadLastCheck()).toMatchObject({ right: 14, wrong: 0, unsure: 0, total: 14, trained: true });

  await click("Forget my face");
  expect(loadFaceProfile()).toBeNull();
  expect(mockDetector.setFaceProfile).toHaveBeenLastCalledWith(null);
});

test("explains a blocked camera and a model that cannot load", async () => {
  navigator.mediaDevices.getUserMedia = jest.fn(async () => {
    throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
  });
  open();
  await click("Start");
  expect(await waitFor(() => screen.getByRole("alert"))).toHaveTextContent(/camera/i);

  navigator.mediaDevices.getUserMedia = jest.fn(async () => ({ getTracks: () => [track] }));
  startOnDeviceExpressionDetection.mockImplementation(async () => {
    throw new Error("offline");
  });
  await click("Start");
  expect(screen.getByRole("alert")).toHaveTextContent("The face model could not load");
  expect(track.stop).toHaveBeenCalled();
});
