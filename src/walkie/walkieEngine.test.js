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
  expect(sent).toEqual([["walkie:join", { peerId: "abc" }]]);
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
