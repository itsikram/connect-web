/* eslint-disable testing-library/no-node-access, testing-library/no-unnecessary-act */
/**
 * The real chess page against the real game server (server/sockets/chessSocket.js),
 * both in this process: a game with the computer, one with another person, and
 * two people on one device.
 */
import React from "react";
import { render, act, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";

const path = require("path");

const PORT = 4960 + Number(process.env.JEST_WORKER_ID || 0);
const URL = `http://localhost:${PORT}`;
const ME = "a".repeat(24);
const FRIEND = "b".repeat(24);

const mockProfile = { _id: "a".repeat(24), fullName: "Ada Player", profilePic: "", coverPic: "" };
const mockPosts = [];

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
jest.mock("../../ludo/hooks/useLudoVoice", () => ({
  useLudoVoice: () => ({ micOn: false, voiceConnecting: false, voiceError: null, toggleMic: () => {}, isSpeakingUid: () => false }),
}));
jest.mock("../../../utils/toastUtils", () => ({ showChessInviteToast: () => 1, dismissToast: () => {} }));
jest.mock("../../../utils/openComposer", () => ({ openCreatePost: (post) => mockPosts.push(post) }));
jest.mock("../../../utils/offlineUtils", () => ({
  getSocketUrl: () => `http://localhost:${4960 + Number(process.env.JEST_WORKER_ID || 0)}`,
}));

// eslint-disable-next-line import/first
import ChessGame from "..";

jest.setTimeout(60 * 1000);

const SERVER_DIR = path.resolve(__dirname, "../../../../../server");
let server;
let friend;
let refuseNextAccept = false;

const $ = (selector) => document.querySelector(selector);
const testId = (id) => $(`[data-testid="${id}"]`);
const square = (name) => $(`button[data-square="${name}"]`);
const button = (re) =>
  [...document.querySelectorAll("button")].reverse().find((b) => !b.disabled && re.test(`${b.textContent.trim()}|${b.getAttribute("aria-label") || ""}`));
const pause = (ms) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const until = async (check, what) => {
  const started = Date.now();
  for (;;) {
    const result = check();
    if (result) return result;
    if (Date.now() - started > 9000) throw new Error(`Never happened: ${what}\n${document.body.textContent.slice(0, 700)}`);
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
const moves = () => [...document.querySelectorAll(".chess-moves__move")].map((m) => m.textContent);
const play = async (from, to) => {
  await until(() => square(from)?.className.includes("is-mine"), `my piece on ${from}`);
  await click(square(from));
  await click(square(to));
};
const pieceOn = (name) => $(`.chess-piece[data-square="${name}"]`)?.dataset.piece;

const open = (at = "/chess-game", state) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: at.split("?")[0], search: at.includes("?") ? `?${at.split("?")[1]}` : "", state }]}>
      <Routes>
        <Route path="/chess-game/*" element={<ChessGame />} />
        <Route path="*" element={<Navigate to="/chess-game" />} />
      </Routes>
    </MemoryRouter>,
  );

beforeAll(() => {
  ["error", "log", "warn", "debug"].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  const { Server } = require(path.join(SERVER_DIR, "node_modules/socket.io"));
  const chessSocket = require(path.join(SERVER_DIR, "sockets/chessSocket"));
  server = new Server(PORT, { cors: { origin: "*" } });
  server.on("connection", (socket) => {
    socket.join(`user_${socket.handshake.query?.profile}`);
    socket.use(([event, , answer], next) => {
      if (event !== "chess:accept" || !refuseNextAccept) return next();
      refuseNextAccept = false;
      return answer({ ok: false, error: "server", message: "Try that again." });
    });
    chessSocket(server, socket, socket.handshake.query?.profile);
  });
});

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  mockPosts.length = 0;
  const { io } = jest.requireActual("socket.io-client");
  friend = io(URL, { query: { profile: FRIEND }, transports: ["websocket"], forceNew: true });
  friend.invites = [];
  friend.on("chess:state", (state) => {
    if (!friend.latest || state.gameId !== friend.latest.gameId || state.version > friend.latest.version) friend.latest = state;
  });
  friend.on("chess:invite", (invite) => friend.invites.push(invite));
  friend.ask = (event, payload = {}) => new Promise((resolve) => friend.emit(event, payload, resolve));
  friend.move = (from, to) => friend.ask("chess:move", { gameId: friend.latest.gameId, ply: friend.latest.ply, from, to });
  await new Promise((resolve) => friend.on("connect", resolve));
});

afterEach(() => {
  friend.close();
  cleanup();
});

afterAll(async () => {
  server.disconnectSockets(true);
  await new Promise((resolve) => server.close(resolve));
});

/** A game between Ada (White, on the page) and the friend, one move in. */
const startWithFriend = async () => {
  open();
  await press(/^Play online/);
  await press(/^BBo Friend/);
  await press(/^Invite Bo/);
  await until(() => testId("chess-lobby"), "the waiting room");
  await until(() => friend.invites.length, "the invitation");
  const { gameId } = friend.invites[0];
  const joined = await friend.ask("chess:accept", { gameId, connect: { name: "Bo Friend" } });
  expect(joined.ok).toBe(true);
  await until(() => !testId("chess-lobby"), "the game to start");
  await play("e2", "e4");
  await until(() => friend.latest?.ply === 1, "the friend to see the move");
  return gameId;
};

test("a game with the computer: play, take back, pause, leave and come back, give up, play again", async () => {
  open();
  await press(/^Vs computer/);
  await press(/^Easy/);
  await press(/^Start game/);
  await play("e2", "e4");
  expect(pieceOn("e4")).toBe("wp"); // shown before the server answered
  await until(() => moves().length === 2, "the computer's answer");
  expect(moves()[0]).toBe("e4");

  await press(/^Undo/);
  await until(() => moves().length === 0, "both moves taken back");
  expect(pieceOn("e2")).toBe("wp");
  await play("d2", "d4");
  await until(() => moves().length === 2, "the computer's answer");

  await press(/Pause$/);
  await until(() => testId("chess-paused"), "the pause card");
  await press(/^Save and exit/);
  await until(() => $(".chess-saved__open"), "the saved game");
  expect($(".chess-saved__status").textContent).toBe("Paused");
  await click($(".chess-saved__open"));
  await until(() => testId("chess-paused"), "the pause card again");
  await press(/^Resume/);
  await until(() => !testId("chess-paused"), "the game to go on");
  expect(moves()).toHaveLength(2);

  await press(/^Give up/);
  await click($(".chess-dialog .chess-btn--danger"));
  await until(() => testId("chess-result"), "the result");
  expect(testId("chess-result").textContent).toMatch(/You lost/);
  await click($(".chess-result .chess-btn--main"));
  await until(() => !testId("chess-result") && moves().length <= 1, "a new game");
  // Colours swap for the next game.
  await until(() => $(".chess-board__squares").firstChild.dataset.square === "h1", "the board to turn round");
});

test("a game with a friend: invite, moves, a refused and an accepted draw, rematch, share", async () => {
  const gameId = await startWithFriend();
  await friend.move("d7", "d5");
  await until(() => moves().length === 2, "the friend's move");
  await friend.ask("chess:draw", { gameId });
  await until(() => testId("chess-offer"), "the draw offer");
  await press(/^Decline/);
  await until(() => !testId("chess-offer"), "the offer to go");
  await play("e4", "d5");
  await until(() => friend.latest.ply === 3, "the capture to arrive");
  expect(testId("chess-player-w").textContent).toContain("+1");

  await friend.ask("chess:resign", { gameId });
  await until(() => testId("chess-result"), "the result");
  expect(testId("chess-result").textContent).toMatch(/You win!.*Bo Friend gave up/);
  await press(/^Share win/);
  expect(mockPosts[0].caption).toBe("Ada Player just won a chess game on Connect!");

  await click($(".chess-result .chess-btn--main"));
  await until(() => friend.latest.rematch, "the rematch request");
  await friend.ask("chess:answer", { gameId, what: "rematch", yes: true });
  await until(() => !testId("chess-result") && moves().length === 0, "the next game");
  expect(friend.latest.round).toBe(2);
});

test("a friend who goes away can be replaced by the computer", async () => {
  const gameId = await startWithFriend();
  await friend.ask("chess:board:closed", { gameId });
  await until(() => testId("chess-peer-away"), "the away notice");
  await press(/^Use computer/);
  await until(() => moves().length === 2, "the computer to go on");
  expect(testId("chess-peer-away")).toBeNull();
});

test("a link to a friend's game asks first, then joins", async () => {
  const made = await friend.ask("chess:create", { opponent: { kind: "open" }, color: "w", host: { name: "Bo Friend" } });
  open(`/chess-game?gameId=${made.gameId}`); // older links
  await until(() => testId("chess-join"), "the question about the older link");
  expect(friend.latest?.status).not.toBe("playing");
  await click($(".chess-dialog .chess-btn--main"));
  await until(() => $(".chess-player") && !testId("chess-join") && !testId("chess-lobby"), "the seat to be taken");
  await until(() => friend.latest?.status === "playing", "the game to start");
  expect($(".chess-board__squares").firstChild.dataset.square).toBe("h1"); // Ada is Black
  cleanup();

  const second = await friend.ask("chess:create", { opponent: { kind: "open" }, color: "w", host: { name: "Bo Friend" } });
  open(`/chess-game/${second.gameId}`);
  await until(() => testId("chess-join"), "the question");
  await click($(".chess-dialog .chess-btn--main"));
  await until(() => friend.latest?.gameId === second.gameId && friend.latest.status === "playing", "the second game to start");
});

test("the question about a free seat goes away when somebody else takes it", async () => {
  const { gameId } = await friend.ask("chess:create", { opponent: { kind: "open" }, color: "w", host: { name: "Bo Friend" } });
  open(`/chess-game/${gameId}`);
  await until(() => testId("chess-join"), "the question");
  const { io } = jest.requireActual("socket.io-client");
  const third = io(URL, { query: { profile: "c".repeat(24) }, transports: ["websocket"], forceNew: true });
  const taken = await new Promise((resolve) => third.emit("chess:accept", { gameId, connect: { name: "Cat" } }, resolve));
  expect(taken.ok).toBe(true);
  await until(() => !testId("chess-join"), "the question to go");
  third.close();
});

test("taking the seat of an invitation can be tried again when it fails", async () => {
  const { gameId } = await friend.ask("chess:create", { opponent: { kind: "invite", profileId: ME }, color: "w", host: { name: "Bo Friend" } });
  refuseNextAccept = true;
  open(`/chess-game/${gameId}`, { acceptInvite: true });
  await until(() => testId("chess-join"), "the question");
  expect(document.body.textContent).toContain("Try that again.");
  await click($(".chess-dialog .chess-btn--main"));
  await until(() => friend.latest?.gameId === gameId && friend.latest.status === "playing", "the game to start");
  await until(() => !testId("chess-join"), "the question to go");
});

test("two people on one device: the board turns, moves can be looked back at, and mate ends it", async () => {
  open();
  await press(/^Pass & play/);
  await press(/^Start game/);
  await play("f2", "f3");
  await play("e7", "e5");
  await play("g2", "g4");
  await until(() => $(".chess-board__squares").firstChild.dataset.square === "h1", "the board to turn to Black");
  await click($(".chess-moves__move"));
  await until(() => pieceOn("e7") === "bp" && pieceOn("f3") === "wp", "the position after the first move");
  await press(/^Back to now/);
  await play("d8", "h4");
  await until(() => testId("chess-result"), "the result");
  expect(testId("chess-result").textContent).toMatch(/Player 2 wins!.*by checkmate/);
  await press(/^See the board/);
  expect($(".chess-piece__body.is-fallen")).toBeTruthy();
});

test("a game that is gone says so", async () => {
  open("/chess-game/nothing-here");
  await until(() => testId("chess-gone"), "the message");
  await press(/^Back to chess/);
  await until(() => $(".chess-mode"), "the menu");
});
