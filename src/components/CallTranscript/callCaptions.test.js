import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";

jest.mock("../../store", () => ({
  __esModule: true,
  default: { getState: () => ({ setting: { language: "bn" } }) },
}));

const mockSockets = [];
class MockSocket {
  constructor(url) {
    this.url = url;
    this.readyState = 1;
    this.sent = [];
    mockSockets.push(this);
  }
  send(data) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
    this.closed = true;
  }
  // Server to client.
  receive(payload) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
}

let mockOpenFails = 0;
jest.mock("../../hooks/useComposerLiveTranscribe", () => {
  const actual = jest.requireActual("../../hooks/useComposerLiveTranscribe");
  return {
    __esModule: true,
    ...actual,
    speechSocketUrls: () => ["wss://example.test/ws/speech?token=t"],
    // A plain function: CRA's resetMocks would clear a jest.fn before each test.
    openSpeechSocket: (url) =>
      mockOpenFails-- > 0 ? Promise.reject(new Error("down")) : Promise.resolve(new MockSocket(url)),
  };
});

const mockSocketListeners = {};
jest.mock("../../common/socket", () => ({
  __esModule: true,
  default: {
    on: (name, fn) => {
      (mockSocketListeners[name] = mockSocketListeners[name] || new Set()).add(fn);
    },
    off: (name, fn) => mockSocketListeners[name]?.delete(fn),
    emit: jest.fn(),
  },
}));

// eslint-disable-next-line import/first
import { audioBufferToPcm16k, createCallCaptions, findPeerAudioTrack } from "./callCaptions";
// eslint-disable-next-line import/first
import CallTranscript from "./CallTranscript";

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

const makeTrack = () => {
  const track = { callback: null, frameSize: 0 };
  track.setAudioFrameCallback = jest.fn((callback, frameSize) => {
    track.callback = callback;
    track.frameSize = frameSize;
  });
  return track;
};

const audioBuffer = (channels, sampleRate) => ({
  numberOfChannels: channels.length,
  sampleRate,
  length: channels[0].length,
  getChannelData: (index) => channels[index],
});

const textMessages = (socket) =>
  socket.sent.filter((item) => typeof item === "string").map((item) => JSON.parse(item));
const audioMessages = (socket) => socket.sent.filter((item) => item instanceof ArrayBuffer);

beforeAll(() => {
  // jsdom has WebSocket.OPEN (1); the code only reads it.
  if (!global.WebSocket) global.WebSocket = { OPEN: 1 };
  expect(global.WebSocket.OPEN).toBe(1);
});

beforeEach(() => {
  jest.useFakeTimers();
  mockSockets.length = 0;
  mockOpenFails = 0;
  localStorage.clear();
  Object.keys(mockSocketListeners).forEach((key) => delete mockSocketListeners[key]);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("audioBufferToPcm16k", () => {
  it("mixes stereo to mono and keeps every third sample of 48 kHz", () => {
    const left = new Float32Array(48).fill(0.5);
    const right = new Float32Array(48).fill(-0.5);
    const pcm = new Int16Array(audioBufferToPcm16k(audioBuffer([left, right], 48000)));
    expect(pcm.length).toBe(16);
    expect(Array.from(pcm).every((value) => value === 0)).toBe(true);

    const loud = new Int16Array(audioBufferToPcm16k(audioBuffer([new Float32Array(48).fill(0.5)], 48000)));
    expect(loud.length).toBe(16);
    expect(loud[0]).toBe(Math.floor(0.5 * 0x7fff));
  });
});

describe("findPeerAudioTrack", () => {
  it("skips a shared screen's audio", () => {
    const screenTrack = makeTrack();
    const cameraTrack = makeTrack();
    const client = {
      remoteUsers: [
        { uid: 2147483700, audioTrack: screenTrack },
        { uid: 52, audioTrack: cameraTrack },
      ],
    };
    expect(findPeerAudioTrack(client, (user) => user.uid >= 2147483648)).toBe(cameraTrack);
    expect(findPeerAudioTrack({ remoteUsers: [] })).toBeNull();
  });
});

describe("createCallCaptions", () => {
  const setup = (overrides = {}) => {
    const track = makeTrack();
    const client = { remoteUsers: [{ uid: 7, audioTrack: track }] };
    const events = { partial: [], final: [], status: [] };
    const captions = createCallCaptions({
      getClient: () => client,
      isScreenUser: (user) => user.uid >= 2147483648,
      onPartial: (text) => events.partial.push(text),
      onFinal: (text) => events.final.push(text),
      onStatus: (status) => events.status.push(status),
      ...overrides,
    });
    return { track, client, events, captions };
  };

  it("taps their track, streams 16 kHz PCM and reports their words", async () => {
    const { track, events, captions } = setup();
    captions.start();
    expect(track.setAudioFrameCallback).toHaveBeenCalledWith(expect.any(Function), 2048);

    // Audio before the socket is open is kept and sent first.
    track.callback(audioBuffer([new Float32Array(2048).fill(0.25)], 48000));
    await flush();
    const ws = mockSockets[0];
    expect(ws).toBeTruthy();
    const [start] = textMessages(ws);
    expect(start).toMatchObject({
      type: "start",
      language: "auto",
      hint: "bn",
      mimeType: "audio/l16",
      encoding: "linear16",
      sampleRate: 16000,
    });
    expect(audioMessages(ws)).toHaveLength(1);
    expect(audioMessages(ws)[0].byteLength).toBe(Math.floor(2048 / 3) * 2);
    expect(events.status).toEqual(["connecting", "on"]);

    track.callback(audioBuffer([new Float32Array(2048)], 48000));
    expect(audioMessages(ws)).toHaveLength(2);

    ws.receive({ type: "partial", text: "আমি এখন" });
    ws.receive({ type: "final", text: "আমি এখন আসছি" });
    ws.receive({ type: "final", text: "", empty: true });
    expect(events.partial).toEqual(["আমি এখন", ""]);
    expect(events.final).toEqual(["আমি এখন আসছি"]);

    captions.stop();
    expect(track.setAudioFrameCallback).toHaveBeenLastCalledWith(null);
    expect(textMessages(ws).pop()).toEqual({ type: "stop" });
    expect(ws.closed).toBe(true);
    expect(events.status.pop()).toBe("off");
  });

  it("follows a new track when they rejoin and never uses a screen share", async () => {
    const { track, client, captions } = setup();
    captions.start();
    await flush();
    const rejoined = makeTrack();
    client.remoteUsers = [{ uid: 2147483655, audioTrack: makeTrack() }, { uid: 7, audioTrack: rejoined }];
    jest.advanceTimersByTime(1000);
    expect(track.setAudioFrameCallback).toHaveBeenLastCalledWith(null);
    expect(rejoined.setAudioFrameCallback).toHaveBeenCalledWith(expect.any(Function), 2048);
    expect(client.remoteUsers[0].audioTrack.setAudioFrameCallback).not.toHaveBeenCalled();
    captions.stop();
  });

  it("keeps the speech service fed with silence while they are quiet", async () => {
    const { captions } = setup();
    captions.start();
    await flush();
    const ws = mockSockets[0];
    jest.advanceTimersByTime(1000);
    const silence = audioMessages(ws);
    expect(silence.length).toBeGreaterThanOrEqual(3);
    expect(silence[0].byteLength).toBe(8000);
    expect(new Int16Array(silence[0]).every((value) => value === 0)).toBe(true);
    captions.stop();
  });

  it("reconnects when the connection drops, and gives up after several tries", async () => {
    const { events, captions } = setup();
    captions.start();
    await flush();
    mockSockets[0].drop();
    expect(events.status).toContain("reconnecting");
    jest.advanceTimersByTime(1000);
    await flush();
    expect(mockSockets).toHaveLength(2);
    expect(textMessages(mockSockets[1])[0].type).toBe("start");

    mockOpenFails = 99;
    mockSockets[1].drop();
    for (let i = 0; i < 8; i += 1) {
      jest.advanceTimersByTime(16000);
      await flush();
    }
    expect(events.status.pop()).toBe("failed");
    expect(captions.isRunning()).toBe(false);
  });
});

describe("CallTranscript", () => {
  const renderCaptions = (track = makeTrack()) => {
    const client = { remoteUsers: [{ uid: 7, audioTrack: track }] };
    render(
      <CallTranscript
        enabled
        channelName="ch-1"
        myId="me"
        peerName="Rahim Uddin"
        getClient={() => client}
        isScreenUser={() => false}
      />,
    );
    return track;
  };

  it("shows what the other person says once captions are on, and remembers the choice", async () => {
    const track = renderCaptions();
    expect(screen.queryByRole("log")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /captions/i }));
    expect(localStorage.getItem("connectCallCaptions")).toBe("1");
    expect(screen.getByText("Starting captions…")).toBeTruthy();
    await act(flush);
    expect(track.setAudioFrameCallback).toHaveBeenCalled();
    expect(screen.getByText("Captions will appear when Rahim speaks")).toBeTruthy();

    act(() => mockSockets[0].receive({ type: "partial", text: "hello the" }));
    expect(screen.getByRole("log").textContent).toContain("Rahim: hello the");
    act(() => mockSockets[0].receive({ type: "final", text: "Hello there." }));
    expect(screen.getByRole("log").textContent).toBe("Rahim: Hello there.");

    fireEvent.click(screen.getByRole("button", { name: /captions on/i }));
    expect(localStorage.getItem("connectCallCaptions")).toBeNull();
    expect(track.setAudioFrameCallback).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("log")).toBeNull();
  });

  it("starts by itself when captions were left on", async () => {
    localStorage.setItem("connectCallCaptions", "1");
    const track = renderCaptions();
    await act(flush);
    expect(track.setAudioFrameCallback).toHaveBeenCalled();
    expect(mockSockets).toHaveLength(1);
  });

  it("shows words an older Connect version sends only while captions are off here", () => {
    renderCaptions();
    const relay = (payload) =>
      act(() => mockSocketListeners["call-transcript"].forEach((fn) => fn(payload)));
    relay({ channelName: "ch-1", senderId: "friend", text: "From the old app", isFinal: true });
    relay({ channelName: "other", senderId: "friend", text: "Another call", isFinal: true });
    expect(screen.getByRole("log").textContent).toBe("Rahim: From the old app");

    fireEvent.click(screen.getByRole("button", { name: /captions/i }));
    expect(mockSocketListeners["call-transcript"].size).toBe(0);
  });
});
