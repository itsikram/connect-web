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
  // Its connection timeout fires seconds later, during another test.
  addEventListener() {}
  removeEventListener() {}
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

/*
 * A microphone that dies while the screen says "Listening…". iPhone Safari
 * mutes or ends a capture when another one starts or after an interruption;
 * the hook has to notice, take the microphone back, or stop listening.
 */
describe("a live microphone stays alive, or says so", () => {
  const originalWebSocket = window.WebSocket;
  const originalAudioContext = window.AudioContext;
  const originalMediaDevices = navigator.mediaDevices;
  let contexts;
  let tracks;
  let getUserMedia;

  class OpenSocket {
    static OPEN = 1;
    constructor() {
      this.readyState = 0;
      this.listeners = {};
      setTimeout(() => {
        this.readyState = 1;
        (this.listeners.open || []).forEach((listener) => listener());
      }, 0);
    }
    addEventListener(type, listener) {
      (this.listeners[type] ||= []).push(listener);
    }
    removeEventListener(type, listener) {
      this.listeners[type] = (this.listeners[type] || []).filter((item) => item !== listener);
    }
    send() {}
    close() {
      this.readyState = 3;
    }
  }

  class FakeAudioContext {
    constructor() {
      this.state = "running";
      this.sampleRate = 16000;
      this.destination = {};
      contexts.push(this);
    }
    createMediaStreamSource() {
      return { connect() {}, disconnect() {} };
    }
    createScriptProcessor() {
      this.processor = { connect() {}, disconnect() {}, onaudioprocess: null };
      return this.processor;
    }
    createGain() {
      return { gain: { value: 1 }, connect() {}, disconnect() {} };
    }
    resume() {
      return Promise.resolve();
    }
    close() {
      this.state = "closed";
      return Promise.resolve();
    }
    /** The browser hands over a block of microphone audio. */
    pump() {
      if (this.state !== "running") return;
      this.processor?.onaudioprocess?.({
        inputBuffer: { getChannelData: () => new Float32Array(160) },
      });
    }
  }

  const newTrack = () => {
    const track = {
      readyState: "live",
      muted: false,
      stop: jest.fn(() => {
        track.stopped = true;
      }),
      addEventListener: jest.fn(),
    };
    tracks.push(track);
    return track;
  };

  /** Time passes; the microphone delivers audio unless told otherwise. */
  const pass = async (ms, { audio = true } = {}) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 250) {
      if (audio) contexts.forEach((context) => context.pump());
      // eslint-disable-next-line no-await-in-loop
      await act(async () => {
        jest.advanceTimersByTime(250);
        for (let turn = 0; turn < 8; turn += 1) {
          // eslint-disable-next-line no-await-in-loop
          await Promise.resolve();
        }
      });
    }
  };

  const listen = async (hook) => {
    let outcome;
    act(() => {
      outcome = hook.result.current.start("auto");
    });
    await pass(500);
    return outcome;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    contexts = [];
    tracks = [];
    getUserMedia = jest.fn(async () => {
      const track = newTrack();
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });
    window.WebSocket = OpenSocket;
    window.AudioContext = FakeAudioContext;
  });

  afterEach(() => {
    jest.useRealTimers();
    window.WebSocket = originalWebSocket;
    window.AudioContext = originalAudioContext;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices,
    });
  });

  const mount = () => renderHook(() => useComposerLiveTranscribe({ onFinal: () => {} }));

  test("keeps listening while audio arrives", async () => {
    const agent = mount();
    expect(await listen(agent)).toBe(true);
    await pass(8000);
    expect(agent.result.current.listening).toBe(true);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    agent.unmount();
  });

  test("only one listens at a time: the newer one takes the microphone", async () => {
    const agent = mount();
    const voiceTyping = mount();
    await listen(agent);
    expect(agent.result.current.listening).toBe(true);
    await listen(voiceTyping);
    expect(voiceTyping.result.current.listening).toBe(true);
    expect(agent.result.current.listening).toBe(false);
    expect(tracks[0].stop).toHaveBeenCalled();
    // The one that lost it cannot take the newer one down by stopping again.
    act(() => agent.result.current.stop());
    await pass(1000);
    expect(voiceTyping.result.current.listening).toBe(true);
    expect(tracks[1].stop).not.toHaveBeenCalled();
    agent.unmount();
    voiceTyping.unmount();
  });

  test("takes the microphone back when the browser ends it", async () => {
    const agent = mount();
    await listen(agent);
    tracks[0].readyState = "ended";
    await pass(2000);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(agent.result.current.listening).toBe(true);
    await pass(4000);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    agent.unmount();
  });

  test("takes it back when it stays muted, but leaves a short mute alone", async () => {
    const agent = mount();
    await listen(agent);
    tracks[0].muted = true;
    await pass(1200);
    tracks[0].muted = false;
    await pass(4000);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    tracks[0].muted = true;
    await pass(4500);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(agent.result.current.listening).toBe(true);
    agent.unmount();
  });

  test("takes it back when audio stops arriving", async () => {
    const agent = mount();
    await listen(agent);
    await pass(7000, { audio: false });
    expect(getUserMedia.mock.calls.length).toBeGreaterThanOrEqual(2);
    agent.unmount();
  });

  test("stops listening when the microphone cannot be had back", async () => {
    const agent = mount();
    await listen(agent);
    getUserMedia.mockImplementation(async () => {
      throw new Error("NotAllowedError");
    });
    tracks[0].readyState = "ended";
    await pass(3000);
    expect(agent.result.current.listening).toBe(false);
    agent.unmount();
  });

  test("gives up after repeated failures instead of pretending", async () => {
    const agent = mount();
    await listen(agent);
    // Every new capture is dead on arrival.
    getUserMedia.mockImplementation(async () => {
      const track = newTrack();
      track.readyState = "ended";
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    });
    tracks[0].readyState = "ended";
    await pass(8000);
    expect(agent.result.current.listening).toBe(false);
    expect(getUserMedia.mock.calls.length).toBeLessThanOrEqual(4);
    agent.unmount();
  });
});
