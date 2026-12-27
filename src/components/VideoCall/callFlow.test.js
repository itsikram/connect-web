// Calls between two people on the real VideoCall and AudioCall components: a
// fake socket plays the server, a fake Agora client records what the browser
// joins and leaves. Covers the ways a call used to get stuck, get lost or ring
// with the wrong tone.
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
// A store that re-renders its readers when it changes, like the real one.
const mockStore = { state: { setting: {}, profile: {} }, readers: new Set() };
const changeSettings = (setting) => {
  mockStore.state = { setting: { ringtone: 1, connectChatSettings: {}, ...setting }, profile: {} };
  mockStore.readers.forEach((render) => render());
};
jest.mock("react-redux", () => {
  const { useEffect, useReducer } = require("react");
  return {
    useSelector: (fn) => {
      const [, render] = useReducer((n) => n + 1, 0);
      useEffect(() => {
        mockStore.readers.add(render);
        return () => mockStore.readers.delete(render);
      }, []);
      return fn(mockStore.state);
    },
    useDispatch: () => () => {},
  };
});
jest.mock("../../contexts/CallMinimizeContext", () => ({
  useCallMinimize: () => ({
    minimizeCall: () => {},
    endMinimizedCall: () => {},
    updateMinimizedCall: () => {},
  }),
}));
const mockServer = { callState: "ringing", tokenDelay: 0, stateAsked: 0 };
jest.mock("../../api/api", () => ({
  __esModule: true,
  default: {
    post: (url) => {
      if (url.includes("/call/state")) {
        mockServer.stateAsked += 1;
        return Promise.resolve({ data: { state: mockServer.callState } });
      }
      const reply = { data: { appId: "app", token: "tok" } };
      if (!mockServer.tokenDelay) return Promise.resolve(reply);
      return new Promise((resolve) => setTimeout(() => resolve(reply), mockServer.tokenDelay));
    },
    get: () => Promise.resolve({ data: {} }),
  },
}));
const mockAgora = { clients: [], tracks: [], leaveDelay: 0 };
jest.mock("agora-rtc-sdk-ng", () => {
  const track = (kind) => {
    const t = {
      trackMediaType: kind,
      kind,
      closed: false,
      play: () => {},
      stop: () => {},
      close: () => {
        t.closed = true;
      },
      setEnabled: async () => {},
      setMuted: async () => {},
      on: () => {},
      getMediaStreamTrack: () => ({ getSettings: () => ({}), stop: () => {} }),
    };
    mockAgora.tracks.push(t);
    return t;
  };
  const client = () => {
    const handlers = {};
    const c = {
      joined: null,
      left: 0,
      on: (event, fn) => {
        handlers[event] = fn;
      },
      fire: (event, ...args) => handlers[event]?.(...args),
      leave: async () => {
        c.left += 1;
        if (mockAgora.leaveDelay) await new Promise((r) => setTimeout(r, mockAgora.leaveDelay));
        c.connectionState = "DISCONNECTED";
      },
      publish: async (t) => {
        c.localTracks = c.localTracks.concat(t);
      },
      unpublish: async () => {},
      subscribe: async () => {},
      removeAllListeners: () => {},
      remoteUsers: [],
      localTracks: [],
      connectionState: "DISCONNECTED",
    };
    mockAgora.clients.push(c);
    return c;
  };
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
jest.mock("../../rtc/agoraClient", () => ({
  joinWithRetry: async (client, { channel }) => {
    client.joined = channel;
    client.connectionState = "CONNECTED";
    return 1;
  },
}));
jest.mock("../../utils/audioPreloader", () => ({
  __esModule: true,
  default: { hasBuffer: () => false, stopBuffer: () => {}, playBuffer: () => null },
}));
jest.mock("../../utils/audioUnlock", () => ({
  unlockAudio: async () => {},
  playAudioWithWebAudio: (el) => el.play(),
  initializeAudioUnlock: () => {},
  isAudioContextRunning: () => false,
  onNextUserGesture: () => () => {},
}));
jest.mock("../../utils/callNotification", () => ({
  showCallNotification: () => {},
  closeCallNotification: () => {},
}));
jest.mock("../../utils/useIsMobile", () => ({ __esModule: true, default: () => false }));
jest.mock("../CallTranscript/CallTranscript", () => ({ __esModule: true, default: () => null }));
jest.mock("../../callRecording/CallRecording", () => ({ __esModule: true, default: () => null }));
jest.mock("../../hooks/useScreenShare", () => ({
  __esModule: true,
  default: () => ({
    isScreenUser: () => false,
    handleExistingUser: () => {},
    replayRemoteScreen: () => {},
    setJoined: () => {},
    remoteScreenRef: { current: null },
    toggleSharing: () => {},
  }),
}));
jest.mock("../CallScreen/CallScreen", () => ({
  __esModule: true,
  formatCallDuration: () => "0:00",
  default: (props) =>
    props.open === false ? null : (
      <div data-testid={`screen-${props.type}`} data-phase={props.phase} data-status={props.statusText}>
        <button onClick={props.onAccept}>Accept</button>
        <button onClick={props.onDecline}>Decline</button>
        <button onClick={props.onEnd}>End</button>
      </div>
    ),
}));

/* ---------- fake media elements ------------------------------------------ */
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
proto.play = async function play() {
  elements.add(this);
  this._paused = false;
};
proto.pause = function pause() {
  this._paused = true;
};
proto.load = function load() {
  this._paused = true;
};
const ringingTones = () =>
  [...elements]
    .filter((el) => !el.paused)
    .map((el) => String(el.getAttribute("src") || el.src || "").split("/").pop())
    .filter((name) => !name.includes("beep"));

/* ---------- harness -------------------------------------------------------- */
const socket = require("../../common/socket").default;
const VideoCall = require("./VideoCall").default;
const AudioCall = require("../AudioCall/AudioCall").default;
const { dispatchIncomingCallFromPush } = require("../../utils/incomingCallFromPush");

const ME = "me000000000000000000000a";
const PEER = "peer0000000000000000000b";
const wait = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
const App = () => (
  <>
    <VideoCall myId={ME} />
    <AudioCall myId={ME} />
  </>
);
let channelNumber = 0;
const newChannel = () => `${PEER}-${ME}-${(channelNumber += 1)}`;
const sent = (event) => socket.sent.filter((m) => m.event === event).map((m) => m.data);

const ring = async (kind, channelName, extra = {}) => {
  await act(async () => {
    socket.deliver(`incoming-${kind}-call`, {
      from: PEER,
      channelName,
      isAudio: kind === "audio",
      callerName: "Peer",
      ...extra,
    });
  });
  await wait(30);
};
const placeCall = async (kind, channelName) => {
  await act(async () => {
    window.dispatchEvent(
      new CustomEvent(kind === "audio" ? "startAudioCall" : "startVideoCall", {
        detail: { to: PEER, channelName, callerName: "Peer" },
      }),
    );
  });
  await wait(30);
};
const push = (kind, channelName, options) =>
  act(async () => {
    dispatchIncomingCallFromPush(
      { callerId: PEER, channelName, isAudio: kind === "audio" ? "true" : "false", callerName: "Peer" },
      options,
    );
  });
const phaseOf = (kind) => screen.queryByTestId(`screen-${kind}`)?.dataset.phase || null;
const statusOf = (kind) => screen.queryByTestId(`screen-${kind}`)?.dataset.status || null;
const click = async (label) => {
  await act(async () => {
    fireEvent.click(screen.getByText(label));
  });
  await wait(30);
};

beforeAll(() => {
  navigator.mediaDevices = { enumerateDevices: async () => [] };
  ["log", "warn", "error"].forEach((level) =>
    jest.spyOn(console, level).mockImplementation(() => {}),
  );
  window.alert = () => {};
});

describe.each(["video", "audio"])("%s call", (kind) => {
  let view;
  beforeEach(() => {
    changeSettings({});
    Object.assign(mockServer, { callState: "ringing", tokenDelay: 0, stateAsked: 0 });
    Object.assign(mockAgora, { clients: [], tracks: [], leaveDelay: 0 });
    socket.sent.length = 0;
    elements.clear();
    sessionStorage.clear();
    localStorage.clear();
    view = render(<App />);
  });
  afterEach(() => {
    jest.useRealTimers();
    view.unmount();
  });

  describe("ringtone", () => {
    test("rings with the ringtone from settings that loaded after the page opened", async () => {
      const played = [];
      const play = proto.play;
      proto.play = async function record() {
        played.push(String(this.getAttribute("src") || this.src).split("/").pop());
        return play.call(this);
      };
      try {
        // Settings arrive from the server after mounting.
        await act(async () => changeSettings({ ringtone: 4 }));
        await ring(kind, newChannel());
        expect(ringingTones()).toEqual(["phone-ringtone-telephone.mp3"]);
        // The default tone is never heard first.
        expect(played.filter((name) => name.includes("default-ringtone"))).toEqual([]);
      } finally {
        proto.play = play;
      }
    });

    test("a person's own ringtone wins over my default", async () => {
      await act(async () =>
        changeSettings({ ringtone: 2, connectChatSettings: { [PEER]: { ringtone: 5 } } }),
      );
      await ring(kind, newChannel());
      expect(ringingTones()).toEqual(["phone-ringtone-office.mp3"]);
    });

    test("settings that arrive while it rings change the tone, and only once", async () => {
      await ring(kind, newChannel());
      expect(ringingTones()).toEqual(["default-ringtone.mp3"]);
      await act(async () => changeSettings({ ringtone: 3 }));
      await wait(50);
      expect(ringingTones()).toEqual(["old-telephone.mp3"]);
      await click("Decline");
      expect(ringingTones()).toEqual([]);
    });
  });

  describe("calls that follow each other quickly", () => {
    test("a call that comes in while the last one is still leaving rings, and keeps ringing", async () => {
      const first = newChannel();
      await ring(kind, first);
      await click("Accept");
      await act(async () => socket.deliver("call-accepted", { channelName: first, isAudio: kind === "audio" }));
      await wait(50);
      expect(mockAgora.clients.some((c) => c.joined === first)).toBe(true);
      mockAgora.leaveDelay = 300;
      await act(async () => socket.deliver(`${kind}-call-ended`, { channelName: first }));
      const second = newChannel();
      await ring(kind, second);
      expect(phaseOf(kind)).toBe("incoming");
      await wait(700);
      expect(phaseOf(kind)).toBe("incoming");
      expect(ringingTones()).toHaveLength(1);
      expect(sent(`${kind}-call-reject`)).toEqual([]);
    });

    test("hanging up while the connection is being restored still leaves the channel", async () => {
      const channel = newChannel();
      await ring(kind, channel);
      await click("Accept");
      await act(async () => socket.deliver("call-accepted", { channelName: channel, isAudio: kind === "audio" }));
      await wait(50);
      const client = mockAgora.clients.find((c) => c.joined === channel);
      client.connectionState = "RECONNECTING";
      await click("End");
      expect(client.left).toBeGreaterThan(0);
      expect(mockAgora.tracks.every((t) => t.closed)).toBe(true);
    });

    test("a call that ends while it is still being set up is not joined afterwards", async () => {
      mockServer.tokenDelay = 300;
      const channel = newChannel();
      await ring(kind, channel);
      await click("Accept");
      await act(async () => socket.deliver("call-accepted", { channelName: channel, isAudio: kind === "audio" }));
      await act(async () => socket.deliver(`${kind}-call-ended`, { channelName: channel }));
      await wait(900);
      expect(mockAgora.clients.filter((c) => c.joined && !c.left)).toEqual([]);
      expect(mockAgora.tracks.filter((t) => !t.closed)).toEqual([]);
      expect(phaseOf(kind)).not.toBe("connecting");
    });
  });

  describe("messages that never arrive", () => {
    const later = async (ms) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
      await act(async () => {});
    };

    test("an outgoing call nobody ends closes with 'No answer'", async () => {
      const channel = newChannel();
      await placeCall(kind, channel);
      jest.useFakeTimers();
      // Placed again under fake timers: the first one is closed by hand.
      await act(async () => fireEvent.click(screen.getByText("End")));
      await later(3000);
      socket.sent.length = 0;
      const second = newChannel();
      await act(async () => {
        window.dispatchEvent(
          new CustomEvent(kind === "audio" ? "startAudioCall" : "startVideoCall", {
            detail: { to: PEER, channelName: second, callerName: "Peer" },
          }),
        );
      });
      expect(phaseOf(kind)).toBe("outgoing");
      await later(61 * 1000);
      expect(phaseOf(kind)).toBe("outgoing");
      await later(7500);
      expect(statusOf(kind)).toBe("No answer");
      expect(sent(`${kind}-call-cancel`)).toEqual([{ to: PEER, channelName: second }]);
      await later(3000);
      expect(phaseOf(kind)).toBe(null);
    });

    test("an incoming call nobody ends closes by itself", async () => {
      jest.useFakeTimers();
      await act(async () => {
        socket.deliver(`incoming-${kind}-call`, {
          from: PEER, channelName: newChannel(), isAudio: kind === "audio", callerName: "Peer",
        });
      });
      expect(phaseOf(kind)).toBe("incoming");
      await later(69 * 1000);
      expect(phaseOf(kind)).toBe(null);
    });

    test("answered, but the other person never arrives: the call closes for both", async () => {
      jest.useFakeTimers();
      const channel = newChannel();
      await act(async () => {
        socket.deliver(`incoming-${kind}-call`, {
          from: PEER, channelName: channel, isAudio: kind === "audio", callerName: "Peer",
        });
      });
      await act(async () => fireEvent.click(screen.getByText("Accept")));
      await act(async () => socket.deliver("call-accepted", { channelName: channel, isAudio: kind === "audio" }));
      await later(5000);
      expect(phaseOf(kind)).toBe("connecting");
      await later(46 * 1000);
      expect(sent(`${kind}-call-end`)).toEqual([{ to: PEER, channelName: channel }]);
      await later(3000);
      expect(phaseOf(kind)).toBe(null);
    });

    test("the caller hung up while this browser was offline", async () => {
      await ring(kind, newChannel());
      mockServer.callState = "finished";
      await act(async () => socket.deliver("connect"));
      await wait(50);
      expect(phaseOf(kind)).toBe(null);
      expect(ringingTones()).toEqual([]);
    });

    test("answered on my phone while this browser was offline", async () => {
      await ring(kind, newChannel());
      mockServer.callState = "accepted";
      await act(async () => socket.deliver("connect"));
      await wait(50);
      expect(phaseOf(kind)).toBe(null);
      expect(sent(`${kind}-call-reject`)).toEqual([]);
    });

    test("they answered while this browser was offline: the call connects", async () => {
      const channel = newChannel();
      await placeCall(kind, channel);
      mockServer.callState = "accepted";
      await act(async () => socket.deliver("connect"));
      await wait(80);
      expect(["connecting", "connected"]).toContain(phaseOf(kind));
      expect(mockAgora.clients.some((c) => c.joined === channel)).toBe(true);
    });
  });

  describe("calls from a notification", () => {
    test("opening the notification shows the call", async () => {
      await push(kind, newChannel());
      await wait(30);
      expect(phaseOf(kind)).toBe("incoming");
      expect(phaseOf(kind === "audio" ? "video" : "audio")).toBe(null);
    });

    test("Accept on the notification answers it", async () => {
      const channel = newChannel();
      await push(kind, channel, { action: "accept" });
      await wait(500);
      expect(sent("answer-call")).toEqual([
        { to: PEER, channelName: channel, isAudio: kind === "audio", pushToken: "" },
      ]);
    });

    test("a notification opened before the call screens have loaded still shows the call", async () => {
      view.unmount();
      const channel = newChannel();
      await push(kind, channel, { action: "accept" });
      view = render(<App />);
      await wait(500);
      expect(sent("answer-call")).toEqual([
        { to: PEER, channelName: channel, isAudio: kind === "audio", pushToken: "" },
      ]);
    });

    test("a notification for a call that is already over does not keep ringing", async () => {
      mockServer.callState = "finished";
      await push(kind, newChannel());
      await wait(80);
      expect(phaseOf(kind)).toBe(null);
      expect(ringingTones()).toEqual([]);
    });

    test("a push that arrives after the caller hung up does not ring again", async () => {
      const channel = newChannel();
      await ring(kind, channel);
      await act(async () => socket.deliver(`${kind}-call-cancelled`, { channelName: channel }));
      await wait(30);
      mockServer.callState = "unknown";
      await push(kind, channel);
      await wait(50);
      expect(phaseOf(kind)).toBe(null);
      expect(sent(`${kind}-call-reject`)).toEqual([]);
    });
  });

  describe("two people calling each other at once", () => {
    test("their call is not turned away as busy, and is answered when the server rings it", async () => {
      const mine = newChannel();
      const theirs = newChannel();
      await placeCall(kind, mine);
      await ring(kind, theirs);
      expect(sent(`${kind}-call-reject`)).toEqual([]);
      expect(phaseOf(kind)).toBe("outgoing");
      await act(async () =>
        socket.deliver(`${kind}-call-cancelled`, { channelName: mine, reason: "crossed" }),
      );
      await ring(kind, theirs, { crossed: true });
      await wait(500);
      expect(sent("answer-call")).toEqual([
        { to: PEER, channelName: theirs, isAudio: kind === "audio", pushToken: "" },
      ]);
      expect(ringingTones()).toEqual([]);
    });

    test("the same with one voice and one video call: theirs rings", async () => {
      const other = kind === "audio" ? "video" : "audio";
      const mine = newChannel();
      const theirs = newChannel();
      await placeCall(kind, mine);
      await ring(other, theirs);
      expect(sent(`${other}-call-reject`)).toEqual([]);
      await act(async () =>
        socket.deliver(`${kind}-call-cancelled`, { channelName: mine, reason: "crossed" }),
      );
      await ring(other, theirs);
      await wait(400);
      expect(phaseOf(other)).toBe("incoming");
      expect(sent("answer-call")).toEqual([]);
    });

    test("somebody else calling meanwhile still hears busy", async () => {
      await placeCall(kind, newChannel());
      await ring(kind, "third-channel", { from: "third0000000000000000c" });
      expect(sent(`${kind}-call-reject`)).toEqual([
        { to: "third0000000000000000c", channelName: "third-channel", reason: "busy", pushToken: "" },
      ]);
    });
  });
});
