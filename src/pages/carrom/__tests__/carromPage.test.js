/* eslint-disable testing-library/no-node-access, testing-library/no-unnecessary-act */
/**
 * The real carrom page against the real game host (server/sockets/carrom/core.js),
 * joined by a socket that is only a pair of functions: menu, a game with the
 * computer, one with another person, and two people on one device.
 */
import React from "react";
import { render, act, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";

const ME = "a".repeat(24);
const FRIEND = "b".repeat(24);

const mockProfile = { _id: "a".repeat(24), fullName: "Ada Player", profilePic: "", coverPic: "" };
const mockPosts = [];
const mockSounds = [];
const mockWire = {}; // the page's side of the socket, set up before each test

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
jest.mock("../hooks/useCarromSound", () => {
  const play = (name) => mockSounds.push(name);
  return { useCarromSound: () => ({ enabled: true, toggle: () => {}, play }) };
});
jest.mock("../../ludo/hooks/useLudoVoice", () => ({
  useLudoVoice: () => ({ micOn: false, voiceConnecting: false, voiceError: null, toggleMic: () => {}, isSpeakingUid: () => false }),
}));
jest.mock("../../../utils/toastUtils", () => ({
  showCarromInviteToast: () => 1,
  showChessInviteToast: () => 1,
  dismissToast: () => {},
}));
jest.mock("../../../utils/openComposer", () => ({ openCreatePost: (post) => mockPosts.push(post) }));
jest.mock("../../ludo/hooks/useLudoSocket", () => ({
  useLudoSocket: () => {
    const react = require("react");
    const [connected, setConnected] = react.useState(true);
    mockWire.setConnected = setConnected;
    return { socket: mockWire.socket, socketRef: mockWire.socketRef, connected, request: mockWire.request };
  },
}));

// eslint-disable-next-line import/first
import CarromGame from "..";

const { createCarromCore } = require("../../../../../server/sockets/carrom/core");

jest.setTimeout(60 * 1000);

let core;
let sent; // everything the page asked for: [event, payload]
let refuse; // an answer to give instead of the host's, by event

const ACTIONS = { "state:get": "state", "invites:dismiss": "decline", "invites:get": "invites", "games:get": "games", "replace:bot": "replaceBot", "seat:update": "updateSeat", "board:closed": "away", ping: "presence" };

/** One player's connection to the host, without a network. */
const connect = (profileId) => {
  const listeners = new Map();
  const ctx = { socketId: profileId };
  const ask = (event, payload = {}) => {
    const name = event.replace(/^carrom:/, "");
    return core.handle(ACTIONS[name] || name, profileId, payload, ctx);
  };
  return {
    ask,
    hear: (event, payload) => (listeners.get(event) || []).forEach((listener) => listener(payload)),
    on: (event, listener) => listeners.set(event, [...(listeners.get(event) || []), listener]),
    off: (event, listener) => listeners.set(event, (listeners.get(event) || []).filter((one) => one !== listener)),
  };
};

let mine;
let friend;

const $ = (selector) => document.querySelector(selector);
const testId = (id) => $(`[data-testid="${id}"]`);
const button = (re) =>
  [...document.querySelectorAll("button")].reverse().find((b) => !b.disabled && re.test(`${b.textContent.trim()}|${b.getAttribute("aria-label") || ""}`));
const pause = (ms) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const until = async (check, what, ms = 15000) => {
  const started = Date.now();
  for (;;) {
    const result = check();
    if (result) return result;
    if (Date.now() - started > ms) throw new Error(`Never happened: ${what}\n${document.body.textContent.slice(0, 700)}`);
    // eslint-disable-next-line no-await-in-loop
    await pause(30);
  }
};
const click = async (element, what = "element") => {
  if (!element) throw new Error(`Nothing to click: ${what}\n${document.body.textContent.slice(0, 700)}`);
  await act(async () => {
    fireEvent.click(element);
  });
};
const press = async (re) => click(await until(() => button(re), `a button ${re}`), String(re));
const asked = (event) => sent.filter(([name]) => name === event).map(([, payload]) => payload);

// jsdom has no pointer events: a mouse event with their name and a pointer id.
const pointer = async (type, x, y, more = {}) => {
  const { pointerId = 1, pointerType = "touch", button: which = 0 } = more;
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: which });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  await act(async () => {
    testId("carrom-board").dispatchEvent(event);
  });
};
const key = async (name, more = {}) => {
  await act(async () => {
    fireEvent.keyDown(testId("carrom-board"), { key: name, ...more });
  });
};
/** A pull across the board, in board units (the board is 1124 pixels wide here). */
const pull = async (dx, dy, more) => {
  await pointer("pointerdown", 500, 400, more);
  for (let k = 1; k <= 4; k += 1) {
    // eslint-disable-next-line no-await-in-loop
    await pointer("pointermove", 500 + (dx * k) / 4, 400 + (dy * k) / 4, more);
  }
};
const drag = async (dx, dy, more) => {
  await pull(dx, dy, more);
  await pointer("pointerup", 500 + dx, 400 + dy, more);
};
const mayShoot = () => until(() => $(".carrom-board.is-active"), "this player's turn");
const place = (id) => $(`[data-piece="${id}"]`);
const placeOf = (id) => {
  const [, x, y] = place(id).style.transform.match(/translate3d\(([-\d.]+)%, ([-\d.]+)%/);
  const r = id === 19 ? 28 : 22;
  const units = (part) => Math.round(((Number(part) / 100) * 2 * r + r) * 10) / 10;
  return { x: units(x), y: units(y) };
};

const open = (at = "/carrom-game", state) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: at.split("?")[0], search: at.includes("?") ? `?${at.split("?")[1]}` : "", state }]}>
      <Routes>
        <Route path="/carrom-game/*" element={<CarromGame />} />
        <Route path="*" element={<Navigate to="/carrom-game" />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  // Here and not once for all: react-scripts resets mocks before every test.
  ["log", "warn", "debug"].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  jest.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ x: 0, y: 0, left: 0, top: 0, width: 1124, height: 1124 }));
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("carrom_hint_seen", "1");
  mockPosts.length = 0;
  mockSounds.length = 0;
  sent = [];
  refuse = {};
  mine = connect(ME);
  friend = connect(FRIEND);
  friend.on("carrom:state", (state) => (friend.latest = state));
  core = createCarromCore({
    emit: (target, event, payload) => {
      // Like a network: later, and as a copy.
      const copy = JSON.stringify(payload);
      setTimeout(() => act(() => {
        if (target !== `user_${FRIEND}`) mine.hear(event, JSON.parse(copy));
        if (target !== `user_${ME}`) friend.hear(event, JSON.parse(copy));
      }), 5);
    },
  });
  const answer = (event, payload) => {
    sent.push([event, payload]);
    return refuse[event] ? refuse[event](payload) : mine.ask(event, payload);
  };
  mockWire.socket = {
    on: mine.on,
    off: mine.off,
    emit: (event, payload, ack) => {
      const result = answer(event, payload);
      if (ack) setTimeout(() => act(() => ack(result)), 5);
    },
    connect: () => {},
    disconnect: () => {},
  };
  mockWire.socketRef = { current: { ...mockWire.socket, connected: true } };
  mockWire.request = async (event, payload) => {
    await new Promise((resolve) => setTimeout(resolve, 8));
    return JSON.parse(JSON.stringify((await answer(event, payload)) ?? null));
  };
});

afterEach(cleanup);

const latest = () => [...core.games.values()][0];

/** Puts the pieces of the game somewhere else, once the news of its start is out. */
const arrange = async (change) => {
  await pause(20);
  change(latest().table);
};

/** A game between Ada (seat 0) and the friend. */
const startWithFriend = async ({ color = "w" } = {}) => {
  const made = mine.ask("carrom:create", { opponent: { kind: "open" }, color, host: { name: "Ada Player" } });
  open(`/carrom-game/${made.gameId}`);
  await until(() => testId("carrom-lobby"), "the waiting room");
  await act(async () => {
    friend.ask("carrom:accept", { gameId: made.gameId, connect: { name: "Bo Friend" } });
  });
  await until(() => !testId("carrom-lobby"), "the game to start");
  return made.gameId;
};

test("the menu starts a game against the computer with what was picked, and remembers it", async () => {
  open();
  await press(/^Vs computer/);
  await press(/^Hard/);
  await press(/^Points/);
  await press(/^You/);
  await press(/^Start game/);
  await until(() => testId("carrom-board"), "the board");
  const [setup] = asked("carrom:create");
  expect(setup).toMatchObject({ opponent: { kind: "bot", level: "hard" }, variant: "points", color: "w", host: { name: "Ada Player" } });
  expect(testId("carrom-player-0").textContent).toMatch(/Ada Player.*Your turn/);
  expect(testId("carrom-player-1").textContent).toMatch(/Computer.*Hard.*160 to go/);
  cleanup();

  open();
  await until(() => $(".chess-saved__open"), "the saved game");
  expect($(".chess-saved__status").textContent).toBe("Your turn");
  expect($(".chess-saved__meta").textContent).toMatch(/^Points · Not started/);
  expect(document.querySelectorAll(".carrom-mini circle").length).toBe(1 + 4 + 19);
  await press(/^Vs computer/);
  const picked = [...document.querySelectorAll('[role="radio"][aria-checked="true"]')].map((b) => b.textContent);
  expect(picked).toEqual([expect.stringMatching(/^Computer/), expect.stringMatching(/^Hard/), expect.stringMatching(/^Points/), "You"]);
});

test("a drag sends one shot the opposite way in whole numbers; the computer answers it", async () => {
  mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "w", host: { name: "Ada Player" } });
  open(`/carrom-game/${latest().gameId}`);
  await mayShoot();
  expect(placeOf(19)).toEqual({ x: 500, y: 842 });

  await pull(-60, 200);
  expect(testId("carrom-aim")).toBeTruthy();
  expect($(".carrom-power").textContent).toBe("50%");
  expect($(".carrom-ghost")).toBeTruthy();
  expect(asked("carrom:shoot")).toHaveLength(0);
  await pointer("pointerup", 440, 600);
  await until(() => asked("carrom:shoot").length === 1, "the shot to be sent");
  const [shot] = asked("carrom:shoot");
  expect(Object.values({ x: shot.x, dx: shot.dx, dy: shot.dy, power: shot.power, shots: shot.shots }).every(Number.isInteger)).toBe(true);
  expect(shot).toMatchObject({ gameId: latest().gameId, shots: 0, x: 500 });
  expect(shot.dy).toBeLessThan(0); // up the board, away from seat 0
  expect(shot.dx).toBeGreaterThan(0);
  expect(shot.dx / -shot.dy).toBeCloseTo(60 / 200, 2);
  expect(shot.power).toBe(497);
  expect(testId("carrom-aim")).toBe(null);
  expect(asked("carrom:aim")).toHaveLength(0); // nobody far away to see it

  // The computer shows its aim, without the ghost, and shoots.
  await until(() => testId("carrom-aim"), "the computer's aim");
  expect($(".carrom-ghost")).toBe(null);
  await until(() => asked("carrom:shoot").length === 2, "the computer's shot");
  expect(asked("carrom:shoot")[1]).toMatchObject({ shots: 1 });
  expect(asked("carrom:shoot")[1].dy).toBeGreaterThan(0);
  expect(latest().table.shots).toBe(2);
  expect(mockSounds).toEqual(expect.arrayContaining(["strike", "break"]));
});

test("the player in the other seat sees the board turned, and shoots down it", async () => {
  const made = friend.ask("carrom:create", { opponent: { kind: "open" }, color: "b", host: { name: "Bo Friend" } });
  open(`/carrom-game/${made.gameId}`);
  await until(() => testId("carrom-join"), "the question");
  await click($(".chess-dialog .chess-btn--main"));
  await mayShoot(); // Ada is seat 1 and plays white
  await until(() => placeOf(19).y === 842, "the board to turn to her"); // her striker is at the bottom all the same
  const queen = latest().table.pieces[0];
  expect(placeOf(0)).toEqual({ x: 1000 - queen[0], y: 1000 - queen[1] });

  await drag(-60, 200);
  await until(() => asked("carrom:shoot").length === 1, "the shot to be sent");
  const [shot] = asked("carrom:shoot");
  expect([shot.x, shot.dx, shot.dy, shot.power].every(Number.isInteger)).toBe(true);
  expect(shot.dy).toBeGreaterThan(0); // away from seat 1
  expect(shot.dx).toBeLessThan(0); // to her right, which is the board's left
  expect(shot.dx / -shot.dy).toBeCloseTo(60 / 200, 2);
  await until(() => friend.latest?.shots === 1, "the friend to see it");
});

test("a short pull, a cancelled one, the right mouse button and a second finger shoot nothing", async () => {
  mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "w" });
  open(`/carrom-game/${latest().gameId}`);
  await mayShoot();
  await drag(5, 20); // under 6%
  await pull(0, 200);
  await pointer("pointermove", 505, 410); // back to where it began
  expect(testId("carrom-aim")).toBe(null);
  await pointer("pointerup", 505, 410);
  await pull(0, 200);
  await pointer("pointercancel", 500, 600);
  expect(testId("carrom-aim")).toBe(null);
  await pointer("pointerup", 500, 600);
  await drag(0, 200, { pointerType: "mouse", button: 2 });
  await pull(0, 200);
  await pointer("pointerup", 500, 600, { pointerId: 2 });
  expect(testId("carrom-aim")).toBeTruthy(); // the first finger still aims
  await pointer("pointercancel", 500, 600);
  await pause(80);
  expect(asked("carrom:shoot")).toHaveLength(0);
});

test("keys: turn, push, move the striker, cancel, and Enter shoots", async () => {
  mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "w" });
  open(`/carrom-game/${latest().gameId}`);
  await mayShoot();
  await key("ArrowRight", { shiftKey: true });
  await key("ArrowUp");
  expect($(".carrom-power").textContent).toBe("55%");
  await key("Escape");
  expect(testId("carrom-aim")).toBe(null);
  await key(".");
  await key(".");
  await key(",");
  await key("ArrowRight", { shiftKey: true });
  await key("Enter");
  await until(() => asked("carrom:shoot").length === 1, "the shot to be sent");
  const [shot] = asked("carrom:shoot");
  expect(shot).toMatchObject({ x: 508, power: 500 });
  expect(shot.dx / -shot.dy).toBeCloseTo(Math.tan((5 * Math.PI) / 180), 3);
});

test("Enter held down shows the aim and doesn't shoot", async () => {
  mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "w" });
  open(`/carrom-game/${latest().gameId}`);
  await mayShoot();
  await key("Enter");
  await key("Enter", { repeat: true });
  await key("Enter", { repeat: true });
  await pause(60);
  expect(asked("carrom:shoot")).toHaveLength(0);
  expect($(".carrom-power").textContent).toBe("50%");
  await key("Enter");
  await until(() => asked("carrom:shoot").length === 1, "the shot of the second press");
});

test("the slider moves the striker, to the nearest place that is free", async () => {
  const { gameId } = mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "w" });
  await arrange((table) => (table.pieces[1] = [300, 842]));
  open(`/carrom-game/${gameId}`);
  await mayShoot();
  const slider = testId("carrom-slider");
  await act(async () => {
    fireEvent.change(slider, { target: { value: "420" } });
  });
  expect(placeOf(19).x).toBeCloseTo(420, 0);
  await act(async () => {
    fireEvent.change(slider, { target: { value: "310" } });
  });
  expect(placeOf(19).x).toBeCloseTo(350, 0);
  await act(async () => {
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
  });
  expect(placeOf(19).x).toBeCloseTo(250, 0); // over the piece, not stuck beside it
  expect(slider.value).toBe("250");
});

test("a refused shot goes back and says why", async () => {
  mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "w" });
  open(`/carrom-game/${latest().gameId}`);
  await mayShoot();
  const before = placeOf(1);
  refuse["carrom:shoot"] = () => ({ ok: false, error: "timeout", message: "The game server didn't answer." });
  await drag(0, 380);
  await until(() => $(".chess-notice"), "the message");
  expect($(".chess-notice").textContent).toBe("The game server didn't answer.");
  await mayShoot();
  expect(placeOf(1)).toEqual(before);
  refuse = {};
  await drag(0, 200);
  await until(() => latest().table.shots === 1, "the next shot to count");
});

test("a shot that counted although its answer got lost stays, without a word", async () => {
  mine.ask("carrom:create", { opponent: { kind: "local", name: "Sam" }, color: "w" });
  open(`/carrom-game/${latest().gameId}`);
  await mayShoot();
  let gaveUp = false;
  refuse["carrom:shoot"] = async (payload) => {
    mine.ask("carrom:shoot", payload);
    // The page only gives up on an answer long after the board has come.
    await new Promise((resolve) => setTimeout(resolve, 80));
    gaveUp = true;
    return { ok: false, error: "timeout", message: "The game server didn't answer." };
  };
  await drag(0, 120);
  await until(() => gaveUp, "the page to give up waiting");
  await pause(60);
  expect($(".chess-notice")).toBe(null);
  refuse = {};
  // Two people at one table: while it rolls it isn't clear yet who would give up.
  expect(button(/^Give up/)).toBeUndefined();
  await until(() => testId("carrom-player-1").className.includes("is-active"), "the second player's turn", 20000);
  await until(() => button(/^Give up/), "the pieces to rest");
  expect($(".chess-notice")).toBe(null);
  expect(latest().table.shots).toBe(1);
});

test("a friend: the aim goes both ways, going away, the result, share and rematch", async () => {
  const gameId = await startWithFriend();
  await mayShoot();
  await pull(0, 200);
  await until(() => asked("carrom:aim").some((aim) => aim.power), "the aim to be shared");
  const shared = asked("carrom:aim").find((aim) => aim.power);
  expect([shared.x, shared.dx, shared.dy, shared.power].every(Number.isInteger)).toBe(true);
  await pointer("pointerup", 500, 600);
  await until(() => testId("carrom-player-1").className.includes("is-active"), "the friend's turn", 20000);

  await act(async () => {
    friend.ask("carrom:aim", { gameId, x: 400, dx: 0, dy: 10000, power: 640 });
  });
  await until(() => testId("carrom-aim"), "the friend's aim");
  expect($(".carrom-power").textContent).toBe("64%");
  expect($(".carrom-ghost")).toBe(null);
  expect(placeOf(19)).toEqual({ x: 400, y: 158 });
  await act(async () => {
    friend.ask("carrom:shoot", { gameId, shots: 1, x: 400, dx: 0, dy: 10000, power: 640 });
  });
  await until(() => !testId("carrom-aim"), "the aim to go when the shot starts");

  await act(async () => {
    friend.ask("carrom:board:closed", { gameId });
  });
  await until(() => testId("carrom-peer-away"), "the away notice", 20000);
  await press(/^Nudge/);
  await until(() => $(".chess-notice"), "an answer");
  await act(async () => {
    friend.ask("carrom:join", { gameId });
    friend.ask("carrom:resign", { gameId });
  });
  await until(() => testId("carrom-result"), "the result", 20000);
  expect(testId("carrom-result").textContent).toMatch(/You win!.*Bo Friend gave up/);
  expect(mockSounds).toContain("win");
  await press(/^Share win/);
  expect(mockPosts[0].caption).toBe("Ada Player just won a carrom game on Connect!");

  await click($(".chess-result .chess-btn--main"));
  await until(() => friend.latest?.rematch, "the rematch request");
  await act(async () => {
    friend.ask("carrom:answer", { gameId, what: "rematch", yes: true });
  });
  await until(() => !testId("carrom-result") && latest().round === 2, "the next game");
  expect(latest().seats[0].color).toBe("b"); // colours swap
});

test("pause, save and exit, resume, and a lost connection", async () => {
  mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "w" });
  open(`/carrom-game/${latest().gameId}`);
  await mayShoot();
  await press(/Pause$/);
  await until(() => testId("carrom-paused"), "the pause card");
  expect($(".carrom-board.is-active")).toBe(null);
  await drag(0, 200);
  await press(/^Save and exit/);
  await until(() => $(".chess-saved__open"), "the saved game");
  expect($(".chess-saved__status").textContent).toBe("Paused");
  await click($(".chess-saved__open"));
  await press(/^Resume/);
  await mayShoot();
  expect(asked("carrom:shoot")).toHaveLength(0);

  await pull(0, 200);
  act(() => mockWire.setConnected(false));
  await until(() => testId("carrom-reconnecting"), "the cover");
  expect(testId("carrom-aim")).toBe(null);
  await pointer("pointerup", 500, 600);
  act(() => mockWire.setConnected(true));
  await mayShoot();
  expect(testId("carrom-reconnecting")).toBe(null);
  expect(asked("carrom:shoot")).toHaveLength(0);
});

test("the last piece: the result card, and the board stays to look at", async () => {
  const { gameId } = mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "w" });
  await arrange((table) => {
    table.pieces = table.pieces.map(() => null);
    table.pieces[1] = [100, 115];
    table.pieces[10] = [800, 400];
    table.got = [[2, 3, 4, 5, 6, 7, 8, 9, 0], [11, 12, 13, 14, 15, 16, 17, 18]];
    table.queen = { at: "covered", seat: 0 };
    table.shots = 30;
  });
  open(`/carrom-game/${gameId}`);
  await mayShoot();
  expect(testId("carrom-player-0").querySelector(".carrom-tray").getAttribute("aria-label")).toBe("8 of 9 pieces pocketed, has the queen");
  // From the middle of the line at the piece in front of the far left pocket.
  const [dx, dy] = [500 - 100, 842 - 115];
  await drag((dx * 160) / dy, 160);
  await until(() => testId("carrom-result"), "the result", 20000);
  expect(testId("carrom-result").textContent).toMatch(/You win!Won by 4 points\./);
  await press(/^See the board/);
  expect(testId("carrom-result")).toBe(null);
  expect(place(1).className).toContain("is-down");
  await press(/^Again/);
  await until(() => latest().round === 2, "the next game");
});

test("two people on one device: the board turns to each, unless it is told not to", async () => {
  open();
  await press(/^Pass & play/);
  await press(/^Start game/);
  await mayShoot();
  await drag(0, 90);
  await until(() => testId("carrom-player-1").className.includes("is-active"), "the second player's turn", 20000);
  await mayShoot(); // once the board has turned
  await until(() => placeOf(19).y === 842, "the striker at the bottom");
  await drag(0, 90);
  await until(() => asked("carrom:shoot").length === 2, "the second shot");
  expect(asked("carrom:shoot")[1].dy).toBeGreaterThan(0);

  await click($(".chess-switch input"));
  await until(() => testId("carrom-player-0").className.includes("is-active"), "the first player's turn", 20000);
  await mayShoot();
  await drag(0, 90);
  await until(() => testId("carrom-player-1").className.includes("is-active"), "the second player again", 20000);
  await mayShoot();
  expect(placeOf(19).y).toBe(158); // at the top now
  await drag(0, -90);
  await until(() => asked("carrom:shoot").length === 4, "a shot down the board");
  expect(asked("carrom:shoot")[3].dy).toBeGreaterThan(0);
});

test("the hint shows once, and leaves with the first shot", async () => {
  localStorage.clear();
  mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "w" });
  const { gameId } = latest();
  open(`/carrom-game/${gameId}`);
  await until(() => testId("carrom-hint"), "the hint");
  await press(/^How to play/);
  expect(testId("carrom-how").querySelectorAll("li")).toHaveLength(5);
  await click($(".chess-dialog .chess-btn--main"));
  await drag(0, 200);
  await until(() => !testId("carrom-hint"), "the hint to go");
  cleanup();
  open(`/carrom-game/${gameId}`);
  await until(() => testId("carrom-board"), "the board again");
  await pause(200);
  expect(testId("carrom-hint")).toBe(null);
});

test("a moving finger draws the aim again and leaves the pieces alone", async () => {
  mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "w" });
  open(`/carrom-game/${latest().gameId}`);
  await mayShoot();
  const changes = [];
  const observer = new MutationObserver((list) => changes.push(...list));
  observer.observe($(".carrom-pieces"), { subtree: true, attributes: true, childList: true });
  await pull(40, 260);
  await pause(50);
  observer.disconnect();
  const touched = new Set(changes.map((change) => change.target.closest("[data-piece]")?.dataset.piece));
  expect([...touched].filter((id) => id !== "19")).toEqual([]);
  await pointer("pointercancel", 0, 0);
});

test("a game that is gone says so, and give up asks first", async () => {
  open("/carrom-game/nothing-here");
  await until(() => testId("carrom-gone"), "the message");
  await press(/^Back to carrom/);
  await until(() => $(".chess-mode"), "the menu");
  await press(/^Vs computer/);
  await press(/^Start game/);
  await mayShoot();
  await press(/^Give up/);
  await until(() => testId("carrom-ask-resign"), "the question");
  await click($(".chess-dialog .chess-btn--danger"));
  await until(() => testId("carrom-result"), "the result");
  expect(testId("carrom-result").textContent).toMatch(/Computer wins.*You gave up/);
  expect(mockSounds).toContain("lose");
});

test("a shared link: the question goes away when somebody else takes the seat, and this player watches", async () => {
  const { gameId } = friend.ask("carrom:create", { opponent: { kind: "open" }, color: "w", host: { name: "Bo Friend" } });
  open(`/carrom-game/${gameId}`);
  await until(() => testId("carrom-join"), "the question");
  await act(async () => {
    core.handle("accept", "c".repeat(24), { gameId, connect: { name: "Cy Third" } }, { socketId: "c" });
  });
  await until(() => !testId("carrom-join"), "the question to close");
  expect(testId("carrom-board")).not.toBe(null);
  expect(document.body.textContent).toMatch(/You're watching this game/);
});

test("an older link asks too, before it takes the seat", async () => {
  const { gameId } = friend.ask("carrom:create", { opponent: { kind: "open" }, color: "w", host: { name: "Bo Friend" } });
  open(`/carrom-game?gameId=${gameId}`);
  await until(() => testId("carrom-join"), "the question");
  await pause(100);
  expect(latest().status).toBe("lobby");
  expect(asked("carrom:accept")).toEqual([]);
  await press(/^Play\|/);
  await until(() => latest().status === "playing", "the game to start");
});

test("an accepted invitation that didn't get through asks again", async () => {
  const { gameId } = friend.ask("carrom:create", { opponent: { kind: "invite", profileId: ME, name: "Ada Player" }, color: "w", host: { name: "Bo Friend" } });
  refuse["carrom:accept"] = () => ({ ok: false, error: "timeout", message: "The game server didn't answer." });
  open(`/carrom-game/${gameId}`, { acceptInvite: true });
  await until(() => testId("carrom-join"), "the question");
  refuse = {};
  await press(/^Play\|/);
  await until(() => latest().status === "playing", "the game to start");
  await until(() => !testId("carrom-join"), "the question to close");
});

test("a deleted game is silent: the computer doesn't play on behind the message", async () => {
  const { gameId } = mine.ask("carrom:create", { opponent: { kind: "bot", level: "easy" }, color: "b" });
  open(`/carrom-game/${gameId}`);
  await until(() => testId("carrom-board"), "the board");
  // Deleted on another device while the computer is about to shoot, and it can't.
  refuse["carrom:shoot"] = () => ({ ok: false, error: "not_found", message: "This game is gone." });
  await act(async () => mine.hear("carrom:game:removed", { gameId, reason: "host_left" }));
  await until(() => testId("carrom-gone"), "the message");
  await pause(200);
  const before = [asked("carrom:shoot").length, mockSounds.length];
  await pause(4000);
  expect([asked("carrom:shoot").length, mockSounds.length]).toEqual(before);
});

test("replaced by the computer: the rest of the game makes no sound here", async () => {
  const gameId = await startWithFriend({ color: "b" });
  await until(() => testId("carrom-board"), "the board");
  await act(async () => mine.hear("carrom:seat:replaced", { gameId }));
  await until(() => testId("carrom-gone"), "the message");
  const before = mockSounds.length;
  await act(async () => {
    // The friend took the other seat, so away from there is down the board.
    friend.ask("carrom:shoot", { gameId, shots: 0, x: 500, dx: 0, dy: 10000, power: 900 });
  });
  await until(() => latest().table.shots === 1, "the friend's shot to count");
  await pause(2500);
  expect(mockSounds.length).toBe(before);
});
