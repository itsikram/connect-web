// Incoming ringtone and outgoing ringback (calling beep) on the real
// VideoCall and AudioCall components: a fake socket plays the server, and a
// fake media element model tracks what is audible. Agora, the call screen UI
// and storage are stubbed.
import React from "react";
import { act, render, fireEvent, screen } from "@testing-library/react";

jest.mock("../../common/socket", () => {
  const { EventEmitter } = require("events");
  const s = new EventEmitter();
  s.setMaxListeners(100);
  s.sent = [];
  s.deliver = (event, data) => EventEmitter.prototype.emit.call(s, event, data);
  s.emit = (event, data) => {
    s.sent.push({ event, data });
    return true;
  };
  s.off = s.removeListener.bind(s);
  return { __esModule: true, default: s };
});
jest.mock("react-redux", () => ({
  useSelector: (fn) => fn({ setting: { ringtone: "1" }, profile: {} }),
  useDispatch: () => () => {},
}));
jest.mock("../../contexts/CallMinimizeContext", () => ({
  useCallMinimize: () => ({
    minimizeCall: () => {},
    endMinimizedCall: () => {},
    updateMinimizedCall: () => {},
  }),
}));
jest.mock("../../api/api", () => ({
  __esModule: true,
  default: {
    post: () => Promise.resolve({ data: { appId: "app", token: "tok" } }),
    get: () => Promise.resolve({ data: {} }),
  },
}));
jest.mock("agora-rtc-sdk-ng", () => {
  const track = (kind) => ({
    trackMediaType: kind,
    kind,
    play: () => {},
    stop: () => {},
    close: () => {},
    setEnabled: async () => {},
    setMuted: async () => {},
    on: () => {},
    getMediaStreamTrack: () => ({ getSettings: () => ({}) }),
  });
  const client = () => ({
    on: () => {},
    join: async () => 1,
    leave: async () => {},
    publish: async () => {},
    unpublish: async () => {},
    subscribe: async () => {},
    removeAllListeners: () => {},
    remoteUsers: [],
    localTracks: [],
    connectionState: "DISCONNECTED",
  });
  return {
    __esModule: true,
    default: {
      createClient: client,
      createMicrophoneAndCameraTracks: async () => [track("audio"), track("video")],
      createMicrophoneAudioTrack: async () => track("audio"),
      createCameraVideoTrack: async () => track("video"),
      getCameras: async () => [],
      setLogLevel: () => {},
      preload: async () => {},
    },
  };
});
jest.mock("../../rtc/agoraClient", () => ({ joinWithRetry: async () => 1 }));
jest.mock("../../utils/audioPreloader", () => ({
  __esModule: true,
  default: {
    hasBuffer: () => false,
    stopBuffer: () => {},
    playBuffer: () => null,
    preload: async () => {},
    playNotificationSound: async () => {},
  },
}));
jest.mock("../../utils/audioUnlock", () => ({
  unlockAudio: async () => {},
  playAudioWithWebAudio: (el) => el.play(),
  initializeAudioUnlock: () => {},
  isAudioContextRunning: () => false,
  onNextUserGesture: () => () => {},
  getAudioContext: () => null,
  resumeAudioFromGesture: () => {},
}));
jest.mock("../../utils/callNotification", () => ({
  showCallNotification: () => {},
  closeCallNotification: () => {},
}));
jest.mock("../../utils/useIsMobile", () => ({ __esModule: true, default: () => false }));
jest.mock("../CallTranscript/CallTranscript", () => ({ __esModule: true, default: () => null }));
jest.mock("../../hooks/useScreenShare", () => ({
  __esModule: true,
  default: () => ({
    isScreenUser: () => false,
    handleRemotePublished: () => {},
    handleRemoteUnpublished: () => {},
    handleRemoteLeft: () => {},
    handleExistingUser: () => {},
    setJoined: () => {},
    remoteScreenRef: { current: null },
    remoteScreenOn: false,
    supported: false,
    sharing: false,
    starting: false,
    toggleSharing: () => {},
    stopAll: () => {},
    cleanup: () => {},
  }),
}));
jest.mock("../CallScreen/CallScreen", () => ({
  __esModule: true,
  formatCallDuration: () => "0:00",
  default: (props) =>
    props.open === false ? null : (
      <div data-testid={`call-${props.mode || "x"}`}>
        <button onClick={props.onAccept}>Accept</button>
        <button onClick={props.onDecline}>Decline</button>
        <button onClick={props.onEnd}>End</button>
        {props.children}
      </div>
    ),
}));

/* ---------- fake media elements ---------------------------------------- */
// play() settles after PLAY_DELAY_MS (decoding/start latency); pause() or
// load() before that rejects it with AbortError, like browsers do.
let PLAY_DELAY_MS = 30;
const elements = new Set();
const proto = window.HTMLMediaElement.prototype;
Object.defineProperty(proto, "paused", {
  configurable: true,
  get() {
    return this._paused !== false;
  },
});
Object.defineProperty(proto, "readyState", {
  configurable: true,
  get() {
    return this.getAttribute("src") || this._src ? 4 : 0;
  },
});
proto.play = function play() {
  elements.add(this);
  const el = this;
  if (el._pending) el._pending.superseded = true;
  const pending = {};
  el._pending = pending;
  return new Promise((resolve, reject) => {
    pending.reject = reject;
    setTimeout(() => {
      if (pending.aborted) return;
      if (el._pending === pending) el._pending = null;
      el._paused = false;
      resolve();
    }, PLAY_DELAY_MS);
  });
};
const abortPending = (el, why) => {
  const p = el._pending;
  if (!p) return;
  el._pending = null;
  p.aborted = true;
  const err = new Error(why);
  err.name = "AbortError";
  p.reject(err);
};
proto.pause = function pause() {
  abortPending(this, "The play() request was interrupted by a call to pause()");
  this._paused = true;
};
proto.load = function load() {
  abortPending(this, "The play() request was interrupted by a new load request");
  this._paused = true;
};

const audibleWith = (needle) =>
  [...elements].filter(
    (el) =>
      !el.paused &&
      !el.muted &&
      el.volume > 0 &&
      String(el.getAttribute("src") || el.src || "").includes(needle),
  ).length;
const ringtoneOn = () => audibleWith("ringtone") > 0;
const ringbackOn = () => audibleWith("calling-beep") > 0;

/* ---------- harness ------------------------------------------------------ */
const socket = require("../../common/socket").default;
const VideoCall = require("./VideoCall").default;
const AudioCall = require("../AudioCall/AudioCall").default;

const wait = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));

beforeAll(() => {
  navigator.mediaDevices = {
    enumerateDevices: async () => [],
    getUserMedia: async () => ({ getTracks: () => [] }),
  };
  window.HTMLMediaElement.prototype.setSinkId = undefined;
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});

beforeEach(() => {
  PLAY_DELAY_MS = 30;
  socket.sent.length = 0;
});

const mountBoth = () =>
  render(
    <>
      <VideoCall myId="me000000000000000000000a" />
      <AudioCall myId="me000000000000000000000a" />
    </>,
  );

const ring = async (kind, channelName, extra = {}) => {
  await act(async () => {
    socket.deliver(`incoming-${kind}-call`, {
      from: "peer0000000000000000000b",
      channelName,
      isAudio: kind === "audio",
      callerName: "Peer",
      callerProfilePic: "",
      ...extra,
    });
  });
  await wait(200);
};

const placeCall = async (kind, channelName) => {
  await act(async () => {
    window.dispatchEvent(
      new CustomEvent(kind === "audio" ? "startAudioCall" : "startVideoCall", {
        detail: { to: "peer0000000000000000000b", channelName, callerName: "Peer" },
      }),
    );
  });
  await wait(100);
};

describe.each(["video", "audio"])("%s call sounds", (kind) => {
  let view;
  beforeEach(() => {
    view = mountBoth();
  });
  afterEach(() => {
    view.unmount();
    elements.clear();
  });

  test("incoming call rings and keeps ringing", async () => {
    await ring(kind, `c-${kind}-1`);
    expect(ringtoneOn()).toBe(true);
    await wait(500);
    expect(ringtoneOn()).toBe(true);
    await act(async () => socket.deliver(`${kind}-call-cancelled`, { channelName: `c-${kind}-1` }));
    await wait(100);
  });

  test.each([
    ["caller hangs up", (ch) => socket.deliver(`${kind}-call-cancelled`, { channelName: ch })],
    ["answered on another device", (ch) =>
      socket.deliver(`${kind}-call-cancelled`, { channelName: ch, reason: "answered_elsewhere" })],
    ["ring timeout", (ch) => socket.deliver("call-not-accepted", { channelName: ch, isAudio: kind === "audio" })],
  ])("ringtone stops when %s", async (_label, closeCall) => {
    const ch = `c-${kind}-${_label.replace(/\W/g, "")}`;
    await ring(kind, ch);
    expect(ringtoneOn()).toBe(true);
    await act(async () => closeCall(ch));
    await wait(100);
    expect(ringtoneOn()).toBe(false);
  });

  test.each([1, 5, 15, 60, 250])(
    "ringtone is still audible 1.5 s after ringing (play() takes %i ms to start)",
    async (delay) => {
      PLAY_DELAY_MS = delay;
      const ch = `c-${kind}-race-${delay}`;
      await ring(kind, ch);
      await wait(1500);
      expect(ringtoneOn()).toBe(true);
      await act(async () => socket.deliver(`${kind}-call-cancelled`, { channelName: ch }));
      await wait(100);
      expect(ringtoneOn()).toBe(false);
    },
  );

  test("ringtone stops on Accept and on Decline", async () => {
    await ring(kind, `c-${kind}-acc`);
    expect(ringtoneOn()).toBe(true);
    await act(async () => fireEvent.click(screen.getByText("Accept")));
    await wait(100);
    expect(ringtoneOn()).toBe(false);
    await act(async () => socket.deliver(`${kind}-call-ended`, { channelName: `c-${kind}-acc` }));
    await wait(2000);

    await ring(kind, `c-${kind}-dec`);
    expect(ringtoneOn()).toBe(true);
    await act(async () => fireEvent.click(screen.getByText("Decline")));
    await wait(100);
    expect(ringtoneOn()).toBe(false);
  });

  test("outgoing call: ringback plays while ringing and stops when answered", async () => {
    await placeCall(kind, `o-${kind}-1`);
    expect(ringbackOn()).toBe(true);
    expect(ringtoneOn()).toBe(false);
    await act(async () =>
      socket.deliver("call-accepted", { channelName: `o-${kind}-1`, isAudio: kind === "audio" }),
    );
    await wait(100);
    expect(ringbackOn()).toBe(false);
    await act(async () => socket.deliver(`${kind}-call-ended`, { channelName: `o-${kind}-1` }));
    await wait(2000);
  });

  test.each([
    ["declined", (ch) => socket.deliver(`${kind}-call-rejected`, { channelName: ch, reason: "declined" })],
    ["busy", (ch) => socket.deliver(`${kind}-call-rejected`, { channelName: ch, reason: "busy" })],
    ["no answer", (ch) => socket.deliver("call-not-accepted", { channelName: ch, isAudio: kind === "audio" })],
  ])("ringback stops when %s", async (label, closeCall) => {
    const ch = `o-${kind}-${label.replace(/\W/g, "")}`;
    await placeCall(kind, ch);
    expect(ringbackOn()).toBe(true);
    await act(async () => closeCall(ch));
    await wait(100);
    expect(ringbackOn()).toBe(false);
    await wait(2000);
  });

  test("ringback stops when I hang up while it rings", async () => {
    await placeCall(kind, `o-${kind}-hang`);
    expect(ringbackOn()).toBe(true);
    await act(async () => fireEvent.click(screen.getByText("End")));
    await wait(100);
    expect(ringbackOn()).toBe(false);
    await wait(2000);
  });
});
