import { renderHook, act } from "@testing-library/react";
import useAgentSpeech from "./useAgentSpeech";
import { markCallActive, markCallIdle } from "../utils/callSession";
import { resetAgentEcho } from "../components/modal/AIAgentModal/agentEcho";

// speechSynthesis is one queue shared by the whole page: the agent must only
// stop or resume speech it started itself.
const installFakeSynth = () => {
  const synth = {
    speaking: false,
    paused: false,
    pending: false,
    queue: [],
    getVoices: jest.fn(() => []),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    resume: jest.fn(),
    cancel: jest.fn(),
    speak: jest.fn((utterance) => {
      synth.queue.push(utterance);
      synth.speaking = true;
    }),
  };
  window.speechSynthesis = synth;
  window.SpeechSynthesisUtterance = function SpeechSynthesisUtterance(text) {
    this.text = text;
  };
  return synth;
};

let synth;

beforeEach(() => {
  jest.useFakeTimers();
  resetAgentEcho();
  synth = installFakeSynth();
});

afterEach(() => {
  markCallIdle("audio");
  jest.useRealTimers();
  delete window.speechSynthesis;
  delete window.SpeechSynthesisUtterance;
});

describe("useAgentSpeech shares the speech engine politely", () => {
  it("cancel() leaves speech the agent did not start alone", () => {
    const { result } = renderHook(() => useAgentSpeech());
    // e.g. "speak message" is reading a chat message aloud.
    synth.speaking = true;
    act(() => result.current.cancel());
    expect(synth.cancel).not.toHaveBeenCalled();
  });

  it("stops its own speech on unmount, and only its own", () => {
    const { unmount: unmountIdle } = renderHook(() => useAgentSpeech());
    unmountIdle();
    expect(synth.cancel).not.toHaveBeenCalled();

    const { result, unmount } = renderHook(() => useAgentSpeech());
    act(() => {
      result.current.flush(1, "Opening your settings now.", "en");
    });
    expect(synth.speak).toHaveBeenCalledTimes(1);
    unmount();
    expect(synth.cancel).toHaveBeenCalledTimes(1);
  });

  it("does not resume speech another feature paused", () => {
    renderHook(() => useAgentSpeech());
    synth.speaking = true;
    synth.paused = true;
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(synth.resume).not.toHaveBeenCalled();
  });

  it("does not cut off later speech once its own line has finished", () => {
    const { result } = renderHook(() => useAgentSpeech());
    act(() => {
      result.current.speak("Okay.", { lang: "en" });
    });
    const [utterance] = synth.queue;
    act(() => {
      synth.speaking = false;
      utterance.onend();
    });
    // Another feature starts talking; the agent's fallback timer fires later.
    synth.speaking = true;
    act(() => {
      jest.advanceTimersByTime(30000);
    });
    expect(synth.cancel).not.toHaveBeenCalled();
    expect(result.current.speaking).toBe(false);
  });

  it("stops talking when a call starts", () => {
    const { result } = renderHook(() => useAgentSpeech());
    act(() => {
      result.current.flush(2, "Calling Rahim now.", "en");
    });
    expect(result.current.speaking).toBe(true);
    act(() => {
      markCallActive("audio", "test-channel");
    });
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    expect(result.current.speaking).toBe(false);
  });

  it("never speaks during a call", () => {
    markCallActive("audio", "test-channel");
    const { result } = renderHook(() => useAgentSpeech());
    act(() => {
      result.current.flush(3, "Hello there, how are you?", "en");
    });
    expect(synth.speak).not.toHaveBeenCalled();
  });
});
