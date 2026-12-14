import { act, renderHook } from "@testing-library/react";
import useComposerLiveTranscribe from "./useComposerLiveTranscribe";

jest.mock("../store", () => ({
  __esModule: true,
  default: { getState: () => ({ setting: { language: "en" } }) },
}));

// A socket that never opens: these tests only care about the microphone.
class SilentSocket {
  constructor() {
    this.readyState = 0;
  }
  send() {}
  close() {}
}

const deferredMic = () => {
  const track = { stop: jest.fn() };
  const stream = { getTracks: () => [track] };
  let resolve;
  const getUserMedia = jest.fn(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  return { track, stream, getUserMedia, resolve: () => resolve(stream) };
};

describe("useComposerLiveTranscribe", () => {
  const originalWebSocket = window.WebSocket;
  const originalAudioContext = window.AudioContext;
  const originalMediaDevices = navigator.mediaDevices;

  afterEach(() => {
    window.WebSocket = originalWebSocket;
    window.AudioContext = originalAudioContext;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices,
    });
  });

  test("stop() while the microphone is opening releases it", async () => {
    const mic = deferredMic();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: mic.getUserMedia },
    });
    window.WebSocket = SilentSocket;
    const audioContext = jest.fn(() => {
      throw new Error("capture must not start after stop()");
    });
    window.AudioContext = audioContext;

    const { result } = renderHook(() =>
      useComposerLiveTranscribe({ onFinal: () => {} }),
    );

    let started;
    act(() => {
      started = result.current.start("auto");
    });
    expect(mic.getUserMedia).toHaveBeenCalled();

    act(() => {
      result.current.stop();
    });
    let outcome;
    await act(async () => {
      mic.resolve();
      outcome = await started;
    });

    expect(outcome).toBe(false);
    expect(mic.track.stop).toHaveBeenCalled();
    expect(audioContext).not.toHaveBeenCalled();
    expect(result.current.listening).toBe(false);
  });

  test("Bangla connects while the microphone opens, and stop() does not start the browser recognizer", async () => {
    const mic = deferredMic();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: mic.getUserMedia },
    });
    const sockets = [];
    window.WebSocket = class extends SilentSocket {
      constructor(url) {
        super();
        sockets.push(url);
      }
      addEventListener() {}
      removeEventListener() {}
    };
    window.AudioContext = jest.fn();
    const browserRecognizer = jest.fn();
    window.webkitSpeechRecognition = browserRecognizer;

    try {
      const { result } = renderHook(() =>
        useComposerLiveTranscribe({ onFinal: () => {} }),
      );
      let started;
      act(() => {
        started = result.current.start("bn-BD");
      });
      expect(mic.getUserMedia).toHaveBeenCalledTimes(1);
      expect(sockets).toHaveLength(1);

      act(() => {
        result.current.stop();
      });
      let outcome;
      await act(async () => {
        mic.resolve();
        outcome = await started;
      });
      expect(outcome).toBe(false);
      expect(mic.track.stop).toHaveBeenCalled();
      expect(browserRecognizer).not.toHaveBeenCalled();
    } finally {
      delete window.webkitSpeechRecognition;
    }
  });
});
