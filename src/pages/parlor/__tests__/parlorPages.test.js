/* eslint-disable testing-library/no-node-access, testing-library/no-unnecessary-act */
/**
 * The real game pages: whole games against the computer on the device table,
 * "pass the phone", and an online game over a socket that is only a pair of
 * functions in front of the real host (lib/core.js).
 */
import React from "react";
import { render, act, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const ME = "a".repeat(24);
const FRIEND = "b".repeat(24);

const mockProfile = { _id: "a".repeat(24), fullName: "Ada Player", profilePic: "", coverPic: "" };
const mockSounds = [];
const mockWire = {};

jest.mock("react-redux", () => ({ useSelector: (selector) => selector({ profile: mockProfile }) }));
jest.mock("../../../api/api", () => ({
  __esModule: true,
  default: {
    get: (url) =>
      Promise.resolve({ data: url.includes("getConnects") ? [{ _id: "b".repeat(24), fullName: "Bo Friend", profilePic: "" }] : {} }),
    post: () => Promise.resolve({ data: {} }),
  },
}));
jest.mock("../../../utils/audioUnlock", () => ({
  unlockAudio: () => Promise.resolve(),
  resumeAudioFromGesture: () => null,
  getAudioContext: () => null,
}));
jest.mock("../../../hooks/useGameSound", () => {
  const play = (name) => mockSounds.push(name);
  const sound = { enabled: true, toggle: () => {}, play };
  return { useGameSound: () => sound };
});
jest.mock("../../../utils/toastUtils", () => ({
  PARLOR_TOASTS: { police: () => 1, callbreak: () => 1, pool: () => 1 },
  showChessInviteToast: () => 1,
  dismissToast: () => {},
}));
jest.mock("../../../utils/openComposer", () => ({ openCreatePost: () => {} }));
jest.mock("../../ludo/hooks/useLudoVoice", () => ({
  useLudoVoice: (options) => {
    mockWire.voice = options;
    return { micOn: false, voiceConnecting: false, voiceError: null, toggleMic: () => {}, isSpeakingUid: () => false };
  },
}));
jest.mock("../../ludo/hooks/useLudoSocket", () => ({
  useLudoSocket: () => {
    const react = require("react");
    const [connected, setConnected] = react.useState(mockWire.connected);
    mockWire.setConnected = setConnected;
    return { socket: mockWire.socket, socketRef: mockWire.socketRef, connected, request: mockWire.request };
  },
}));

// eslint-disable-next-line import/first
import CallBreakGame from "../CallBreakGame";
// eslint-disable-next-line import/first
import ChorPoliceGame from "../ChorPoliceGame";
// eslint-disable-next-line import/first
import PoolGame from "../PoolGame";

const { createTableCore } = require("../lib/core");
const { callbreakGame } = require("../lib/callbreak");

jest.setTimeout(120 * 1000);

const ACTIONS = { "state:get": "state", "invites:dismiss": "decline", "invites:get": "invites", "games:get": "games", "replace:bot": "replaceBot", "board:closed": "away", ping: "presence" };

let core; // the "server"
let sent; // what was asked of it
const listeners = new Map();
const hear = (event, payload) => (listeners.get(event) || []).forEach((fn) => fn(payload));

const ask = (profileId, event, payload = {}) => {
  const name = event.replace(/^callbreak:/, "");
  return core.handle(ACTIONS[name] || name, profileId, payload, { socketId: profileId });
};

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  mockSounds.length = 0;
  listeners.clear();
  sent = [];
  core = createTableCore({
    game: callbreakGame,
    emit: (target, event, payload) => {
      if (target === `user_${ME}` || target.startsWith("callbreak_")) Promise.resolve().then(() => hear(event, payload));
    },
  });
  mockWire.connected = true;
  mockWire.socket = {
    on: (event, fn) => listeners.set(event, [...(listeners.get(event) || []), fn]),
    off: (event, fn) => listeners.set(event, (listeners.get(event) || []).filter((one) => one !== fn)),
    emit: (event, payload, ack) => {
      if (!event.startsWith("callbreak:")) return;
      const result = event.endsWith(":invites:get") ? { ok: true, invites: [] } : ask(ME, event, payload);
      if (ack) ack(result);
    },
    connect: () => {},
    disconnect: () => {},
  };
  mockWire.socketRef = { current: mockWire.socket };
  mockWire.request = (event, payload) => {
    sent.push([event, payload]);
    return Promise.resolve(ask(ME, event, payload));
  };
});
afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

const $ = (selector) => document.querySelector(selector);
const all = (selector) => document.querySelectorAll(selector);
const testId = (id) => $(`[data-testid="${id}"]`);
const button = (re) =>
  [...all("button")].reverse().find((b) => !b.disabled && re.test(`${b.textContent.trim()}|${b.getAttribute("aria-label") || ""}`));
const text = () => document.body.textContent;

const settle = async () => {
  for (let i = 0; i < 12; i += 1) await null; // eslint-disable-line no-await-in-loop
};
const pause = async (ms = 100) => {
  for (let t = 0; t < ms; t += 100) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => {
      jest.advanceTimersByTime(100);
      await settle();
    });
  }
};
const click = async (element, what = "element") => {
  if (!element) throw new Error(`Nothing to click: ${what}\n${text().slice(0, 600)}`);
  await act(async () => {
    fireEvent.click(element);
    await settle();
  });
  await pause(100);
};

const open = async (Page, path) => {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={`/${path.split("/")[1]}/*`} element={<Page />} />
      </Routes>
    </MemoryRouter>,
  );
  await pause(300);
  return view;
};

/** Plays on until the result shows, doing whatever the screen asks. */
const playOn = async (next) => {
  for (let step = 0; step < 4000; step += 1) {
    const result = testId("police-result") || testId("callbreak-result");
    if (result) return result;
    const element = next();
    // eslint-disable-next-line no-await-in-loop
    if (element) await click(element);
    // eslint-disable-next-line no-await-in-loop
    else await pause(500);
  }
  throw new Error(`The game never ended\n${text().slice(0, 600)}`);
};

test.each([
  [ChorPoliceGame, "/chor-police-game", "Chor Police", "police"],
  [CallBreakGame, "/call-break-game", "Call Break", "callbreak"],
  [PoolGame, "/pool-game", "8 Ball Pool", "pool"],
])("the menu of game %#", async (Page, path, name, key) => {
  await open(Page, path);
  expect($("h1").textContent).toBe(name);
  expect(button(/Play with computer/)).toBeTruthy();
  expect(button(/Pass and play/)).toBeTruthy();
  expect(button(/Play online/)).toBeTruthy();
  expect(testId(`${key}-your-games`).textContent).toContain("Games you start are kept here");
  await click(button(/How to play/));
  expect(testId(`${key}-how`)).toBeTruthy();
});

test("a whole game of Chor Police against the computer, with no connection", async () => {
  mockWire.connected = false;
  mockWire.request = () => Promise.resolve({ ok: false, error: "offline" });
  await open(ChorPoliceGame, "/chor-police-game");
  await click(button(/Play with computer/), "computer");
  await click(button(/^Start game/), "start");
  expect($(".police-table")).toBeTruthy();
  const result = await playOn(() => button(/^Chor!/) || button(/^Next round/));
  expect(result.textContent).toMatch(/win|shared/i);
  expect(mockSounds).toEqual(expect.arrayContaining(["start", "deal"]));
  expect(mockSounds.some((name) => name === "right" || name === "wrong")).toBe(true);
  expect(JSON.parse(localStorage.getItem("parlor_police_games"))[0].ended).toBe(true);
});

test("a whole game of Call Break against the computer", async () => {
  await open(CallBreakGame, "/call-break-game");
  await click(button(/Play with computer/));
  await click(button(/^Start game/));
  expect(testId("callbreak-pass")).toBeNull();
  const result = await playOn(() => button(/\|Bid 2$/) || $("button.callbreak-card.is-legal") || button(/^Next round/));
  expect(result.textContent).toMatch(/win|shared/i);
  expect(sent.filter(([event]) => !/:games:get$/.test(event))).toEqual([]); // the game never went to the server
  expect(mockSounds).toEqual(expect.arrayContaining(["deal", "bid", "card", "trick"]));
});

test("a device game is kept and opened again", async () => {
  const view = await open(CallBreakGame, "/call-break-game");
  await click(button(/Play with computer/));
  await click(button(/^Start game/));
  view.unmount();
  await open(CallBreakGame, "/call-break-game");
  expect(testId("callbreak-your-games").textContent).toContain("On this device");
  await click($(".parlor-saved__open"), "saved game");
  expect($(".callbreak-table")).toBeTruthy();
});

test("Call Break on one phone: cards wait behind 'pass the phone' and are hidden after the move", async () => {
  await open(CallBreakGame, "/call-break-game");
  await click(button(/Pass and play/));
  await click(button(/^Start game/));
  for (let i = 0; i < 40 && !testId("callbreak-pass"); i += 1) await pause(300); // eslint-disable-line no-await-in-loop
  expect(testId("callbreak-pass").textContent).toContain("Pass the phone to");
  expect(all("button.callbreak-card")).toHaveLength(0);
  await click(button(/^Show my cards/));
  expect(all("button.callbreak-card")).toHaveLength(13);
  await click(button(/\|Bid 3$/));
  expect(testId("callbreak-pass")).toBeTruthy();
  expect(all("button.callbreak-card")).toHaveLength(0);
});

test("Chor Police on one phone: a hidden chit is only shown after passing the phone", async () => {
  await open(ChorPoliceGame, "/chor-police-game");
  await click(button(/Pass and play/));
  await click(button(/^Start game/));
  expect(all(".police-chit.is-folded")).toHaveLength(2);
  await click(button(/See the chit of/));
  expect(testId("police-pass").textContent).toContain("Pass the phone to");
  expect($('[data-testid="police-pass"] .police-chit')).toBeNull();
  await click(button(/^Open my chit/));
  expect($('[data-testid="police-pass"] .police-chit.is-open')).toBeTruthy();
  await click(button(/^Hide my chit/));
  expect(testId("police-pass")).toBeNull();
  expect(all(".police-chit.is-folded")).toHaveLength(2);
});

const startOnline = async () => {
  await open(CallBreakGame, "/call-break-game");
  await click(button(/Play online/));
  await click(button(/Bo Friend/), "the connect");
  await click(button(/^Invite Bo/), "invite");
  expect(testId("callbreak-lobby").textContent).toContain("Bo Friend");
  return [...core.games.keys()][0];
};

const accept = async (gameId) => {
  await act(async () => {
    ask(FRIEND, "callbreak:accept", { gameId });
    await settle();
  });
};

test("online: invite, the waiting room, computers fill the rest, and only my cards are drawn", async () => {
  const gameId = await startOnline();
  await accept(gameId);
  await click(button(/^Fill with computer/));
  expect($(".callbreak-table")).toBeTruthy();
  expect(all('.callbreak-hand svg[role="img"]')).toHaveLength(13);
  expect(all('.callbreak-felt svg[role="img"]').length).toBeLessThanOrEqual(3);
  expect(mockWire.voice).toMatchObject({ enabled: true, gameId, channelPrefix: "callbreak" });
});

test("online: a friend who leaves is replaced, and a lost connection rejoins", async () => {
  const gameId = await startOnline();
  await accept(gameId);
  await click(button(/^Fill with computer/));
  await act(async () => {
    ask(FRIEND, "callbreak:board:closed", { gameId });
    await settle();
  });
  await pause(200);
  expect(testId("callbreak-away").textContent).toContain("is away");

  await act(async () => mockWire.setConnected(false));
  await pause(1200);
  expect(testId("callbreak-reconnecting")).toBeTruthy();
  const joins = () => sent.filter(([event]) => event === "callbreak:join").length;
  const before = joins();
  await act(async () => mockWire.setConnected(true));
  await pause(300);
  expect(joins()).toBeGreaterThan(before);
  expect(testId("callbreak-reconnecting")).toBeNull();

  await click(button(/^Let the computer play/));
  expect(testId("callbreak-away")).toBeNull();
  expect(core.games.get(gameId).seats.filter((seat) => seat.kind === "bot")).toHaveLength(3);
});

test("leaving asks first", async () => {
  await open(CallBreakGame, "/call-break-game");
  await click(button(/Play with computer/));
  await click(button(/^Start game/));
  await click(button(/Leave game/));
  expect(testId("callbreak-ask").textContent).toContain("Delete this game?");
  await click(button(/^Delete\|/));
  expect(testId("callbreak-your-games").textContent).toContain("Games you start are kept here");
});
