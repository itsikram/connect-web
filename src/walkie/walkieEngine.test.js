import { createWalkieEngine } from "./walkieEngine";

const engine = () => createWalkieEngine({ send: () => {}, onState: () => {} });

test("mu-law round trip stays close to the input", () => {
  const { muLawEncode, muLawDecode } = engine()._internals;
  for (const x of [-1, -0.5, -0.01, 0, 0.003, 0.25, 0.9, 1]) {
    const back = muLawDecode(muLawEncode(x));
    expect(Math.abs(back - x)).toBeLessThan(Math.max(0.002, Math.abs(x) * 0.07));
  }
});

test("downsample 48 kHz to 16 kHz averages groups of three", () => {
  const { downsample } = engine()._internals;
  const out = downsample(new Float32Array([0, 0.3, 0.6, 1, 1, 1]), 48000, 16000);
  expect(Array.from(out).map((v) => +v.toFixed(2))).toEqual([0.3, 1]);
});

test("base64 helpers round trip bytes", () => {
  const { toBase64, fromBase64 } = engine()._internals;
  const bytes = new Uint8Array([0, 1, 127, 128, 255]);
  expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
});

test("private and mDNS addresses count as local network", () => {
  const { isPrivate } = engine()._internals;
  expect(isPrivate("192.168.1.20")).toBe(true);
  expect(isPrivate("10.0.0.5")).toBe(true);
  expect(isPrivate("172.20.1.1")).toBe(true);
  expect(isPrivate("3f2a-uuid.local")).toBe(true);
  expect(isPrivate("8.8.8.8")).toBe(false);
  expect(isPrivate("172.40.1.1")).toBe(false);
});

test("join sends walkie:join and server errors surface", () => {
  const sent = [];
  let last;
  const e = createWalkieEngine({ send: (ev, p) => sent.push([ev, p]), onState: (s) => { last = s; } });
  e.join("abc");
  expect(sent).toEqual([["walkie:join", { peerId: "abc", backlog: true }]]);
  expect(last.status).toBe("joining");
  e.handle("walkie:error", { code: "not_connected", message: "nope" });
  expect(last.status).toBe("error");
  expect(last.error).toBe("nope");
});

// ---- turns (the floor) --------------------------------------------------

const fakeMic = () => {
  const track = { readyState: "live", enabled: true, stop: jest.fn() };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  Object.defineProperty(global.navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: jest.fn(async () => stream) },
  });
  return track;
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const joined = (selfId) => ({
  peerId: "peer",
  selfId,
  members: [{ socketId: "them1", profileId: "peer" }],
  holder: null,
  iceServers: [],
});
const openSession = () => {
  const sent = [];
  let last;
  const e = createWalkieEngine({ send: (ev, p) => sent.push([ev, p]), onState: (s) => { last = s; } });
  e.join("peer");
  e.handle("walkie:joined", joined("me1"));
  return {
    e,
    state: () => last,
    talks: () => sent.filter(([ev]) => ev === "walkie:talk").map(([, p]) => p.talking),
  };
};

test("the microphone only sends while it is my turn and the button is held", async () => {
  const track = fakeMic();
  const { e, state, talks } = openSession();
  e.pressTalk();
  await settle();
  expect(track.enabled).toBe(false); // asked, not given yet
  e.handle("walkie:floor", { holder: "me1" });
  expect(track.enabled).toBe(true);
  expect(state().talking).toBe("me");
  e.releaseTalk();
  expect(track.enabled).toBe(false);
  expect(talks()).toEqual([true, false]);
});

test("a turn the server ends lets go of the button", async () => {
  const track = fakeMic();
  const { e, state, talks } = openSession();
  e.pressTalk();
  await settle();
  e.handle("walkie:floor", { holder: "me1" });
  e.handle("walkie:floor", { holder: null }); // the time limit for one turn
  expect(state().talking).toBe(null);
  expect(track.enabled).toBe(false);
  e.releaseTalk(); // the finger comes up later: nothing more to send
  expect(talks()).toEqual([true]);
  e.pressTalk();
  await settle();
  expect(talks()).toEqual([true, true]);
});

test("the microphone is let go after the server ends a turn with the button still held", async () => {
  const track = fakeMic();
  const e = createWalkieEngine({ send: () => {}, micIdleMs: 20 });
  e.join("peer");
  e.handle("walkie:joined", joined("me1"));
  e.pressTalk();
  await settle();
  e.handle("walkie:floor", { holder: "me1" });
  e.handle("walkie:floor", { holder: null }); // the time limit for one turn
  e.releaseTalk(); // the finger lifts afterwards
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(track.stop).toHaveBeenCalled();
  e.destroy();
});

test("letting go and pressing again at once keeps the new turn", async () => {
  fakeMic();
  const { e, state, talks } = openSession();
  e.pressTalk();
  await settle();
  e.handle("walkie:floor", { holder: "me1" });
  e.releaseTalk();
  e.pressTalk();
  await settle();
  e.handle("walkie:floor", { holder: null }); // the end of the first turn
  expect(state().requesting).toBe(true);
  e.handle("walkie:floor", { holder: "me1" });
  expect(state().talking).toBe("me");
  expect(talks()).toEqual([true, false, true]);
});

test("a reconnect while the button is held asks for the turn again", async () => {
  fakeMic();
  const { e, state, talks } = openSession();
  e.pressTalk();
  await settle();
  e.handle("walkie:floor", { holder: "me1" });
  e.handle("walkie:joined", joined("me2")); // new socket after the reconnect
  expect(talks()).toEqual([true, true]);
  e.handle("walkie:floor", { holder: "me2" });
  expect(state().talking).toBe("me");
});

test("the other person's turn never opens my microphone", async () => {
  const track = fakeMic();
  const { e, state, talks } = openSession();
  e.pressTalk();
  await settle();
  e.handle("walkie:floor-denied", { holder: "them1" });
  e.handle("walkie:floor", { holder: "them1", holderProfileId: "peer" });
  expect(state().talking).toBe("them");
  expect(track.enabled).toBe(false);
  e.pressTalk(); // busy: no request goes out
  await settle();
  expect(talks()).toEqual([true]);
});

// ---- Auto join ------------------------------------------------------------

const autoSession = (options = {}) => {
  const sent = [];
  const states = [];
  const e = createWalkieEngine({
    send: (ev, p) => sent.push([ev, p]),
    onState: (s) => states.push(s),
    ...options,
  });
  e.join("peer", { auto: true });
  return { e, sent, last: () => states[states.length - 1] };
};

test("a session that joins by itself says so, and never asks for the microphone", () => {
  const getUserMedia = jest.fn();
  Object.defineProperty(global.navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  const { e, sent, last } = autoSession();
  expect(sent).toEqual([["walkie:join", { peerId: "peer", backlog: true, auto: true }]]);
  e.handle("walkie:joined", { ...joined("me1"), autoJoin: true });
  e.handle("walkie:floor", { holder: "them1", holderProfileId: "peer" });
  e.handle("walkie:audio", { from: "them1", seq: 1, data: "AAAA" });
  e.handle("walkie:floor", { holder: null });
  expect(last().auto).toBe(true);
  expect(last().autoJoin).toBe(true);
  expect(last().micReady).toBe(false);
  expect(getUserMedia).not.toHaveBeenCalled();
  expect(sent.filter(([ev]) => ev === "walkie:talk" || ev === "walkie:audio")).toEqual([]);
});

test("a session that joined by itself closes when the other person has gone", () => {
  jest.useFakeTimers();
  try {
    const { e, sent, last } = autoSession({ aloneMs: 1000 });
    e.handle("walkie:joined", joined("me1"));
    e.handle("walkie:peer-left", { socketId: "them1" });
    expect(last().status).toBe("waiting");
    jest.advanceTimersByTime(1100);
    expect(last().status).toBe("idle");
    expect(last().ended).toBe("alone");
    expect(sent[sent.length - 1]).toEqual(["walkie:leave", { idle: true }]);
  } finally {
    jest.useRealTimers();
  }
});

test("it stays open once the person opened it, or when they started it", () => {
  jest.useFakeTimers();
  try {
    const auto = autoSession({ aloneMs: 1000 });
    auto.e.handle("walkie:joined", joined("me1"));
    auto.e.adopt();
    auto.e.handle("walkie:peer-left", { socketId: "them1" });
    jest.advanceTimersByTime(5000);
    expect(auto.last().status).toBe("waiting");

    const own = openSession();
    own.e.handle("walkie:peer-left", { socketId: "them1" });
    jest.advanceTimersByTime(60000);
    expect(own.state().status).toBe("waiting");
  } finally {
    jest.useRealTimers();
  }
});

test("a join by itself the server refuses closes without a sound", () => {
  const { e, sent, last } = autoSession();
  e.handle("walkie:auto-denied", { peerId: "peer", reason: "elsewhere" });
  expect(last().status).toBe("idle");
  expect(last().ended).toBe("elsewhere");
  expect(sent.filter(([ev]) => ev === "walkie:leave")).toEqual([]);
});

test("the Auto join switch is sent and follows the server", () => {
  const { e, state } = openSession();
  const sent = [];
  const e2 = createWalkieEngine({ send: (ev, p) => sent.push([ev, p]), onState: () => {} });
  e2.join("peer");
  e2.handle("walkie:joined", { ...joined("me1"), autoJoin: true });
  e2.setAutoJoin(false);
  expect(sent[sent.length - 1]).toEqual(["walkie:auto-join", { peerId: "peer", on: false }]);
  expect(e2.getState().autoJoin).toBe(false);
  // Changed on another device of mine.
  e.handle("walkie:auto-join", { peerId: "peer", on: true });
  expect(state().autoJoin).toBe(true);
  e.handle("walkie:auto-join", { peerId: "someone-else", on: false });
  expect(state().autoJoin).toBe(true);
});

test("the microphone is let go a while after the last press", async () => {
  jest.useFakeTimers();
  try {
    const track = fakeMic();
    const sent = [];
    let last;
    const e = createWalkieEngine({ send: (ev, p) => sent.push([ev, p]), onState: (s) => { last = s; }, micIdleMs: 1000 });
    e.join("peer");
    e.handle("walkie:joined", joined("me1"));
    e.pressTalk();
    await Promise.resolve();
    await Promise.resolve();
    e.handle("walkie:floor", { holder: "me1" });
    expect(last.micReady).toBe(true);
    e.releaseTalk();
    jest.advanceTimersByTime(900);
    expect(track.stop).not.toHaveBeenCalled();
    jest.advanceTimersByTime(200);
    expect(track.stop).toHaveBeenCalled();
    expect(last.micReady).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

test("a device without WebRTC is a relay peer", () => {
  const { e, state } = openSession();
  e.handle("walkie:peer-joined", { socketId: "phone", profileId: "peer", relayOnly: true });
  expect(state().peers.find((p) => p.socketId === "phone").link).toBe("relay");
});
