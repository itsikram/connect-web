/* eslint-disable testing-library/no-node-access, testing-library/no-unnecessary-act, testing-library/no-container */
import React, { useEffect, useRef, useState } from "react";
import { render, act, fireEvent, screen, cleanup } from "@testing-library/react";
import PoolTable from "../PoolTable";
import { fitTable, pointOnTable, toView, viewBoxOf, pocketName } from "../geometry";
import { createShotFeed } from "../shotFeed";
import { createDeviceTable } from "../../lib/device";
import { poolGame } from "../../lib/pool";
import { chooseMove } from "../../lib/poolBot";
import { rack, simulate } from "../../lib/poolPhysics";

// Counts how often React draws the balls.
let mockBallDraws = 0;
jest.mock("../Balls", () => {
  const react = require("react");
  const Real = jest.requireActual("../Balls").default;
  const Counted = (props) => {
    mockBallDraws += 1;
    return react.createElement(Real, props);
  };
  return { __esModule: true, default: react.memo(Counted) };
});

jest.setTimeout(120 * 1000);

const seeded = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

let still = false;
let box = { width: 900, height: 500 };

beforeAll(() => {
  window.PointerEvent = class extends MouseEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? "touch";
    }
  };
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => box.width });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => box.height });
});

beforeEach(() => {
  jest.useFakeTimers();
  still = false;
  box = { width: 900, height: 500 };
  window.matchMedia = () => ({ matches: still });
});
afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

const RACK = () => rack(seeded(5));
const matchOf = (over) => ({
  seq: 1,
  phase: "break",
  turn: 0,
  breaker: 0,
  balls: RACK(),
  groups: [null, null],
  need: ["any", "any"],
  mustCall: false,
  inHand: "head",
  shots: 0,
  winner: null,
  reason: null,
  ...over,
});
const stateOf = (match, over) => ({
  gameId: "g",
  epoch: 1,
  version: match.seq,
  round: 1,
  status: "playing",
  mode: "computer",
  mySeat: 0,
  mySeats: [0],
  turnSeat: match.turn,
  players: [
    { seat: 0, kind: "human", name: "Ada Player" },
    { seat: 1, kind: "bot", name: "Computer", level: "medium" },
  ],
  lastAction: null,
  match,
  ...over,
});

const props = (state, over) => ({
  state,
  me: 0,
  canAct: true,
  send: jest.fn(() => Promise.resolve({ ok: true })),
  sendAim: jest.fn(),
  onAim: () => () => {},
  computerTurn: null,
  play: jest.fn(),
  onBusy: jest.fn(),
  ...over,
});

/** The drawing sits at (0, 0), one screen pixel per half view unit. */
const lay = (portrait) => {
  const view = viewBoxOf(portrait);
  const svg = screen.getByTestId("pool-play");
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: view.width / 2, height: view.height / 2 });
  const at = (x, y) => {
    const [vx, vy] = toView(portrait, x, y);
    return { clientX: vx / 2, clientY: vy / 2, pointerId: 1 };
  };
  return { svg, at };
};
const tap = (element, where) => {
  fireEvent.pointerDown(element, where);
  fireEvent.pointerUp(element, where);
};
const pull = (part) => {
  const bar = screen.getByTestId("pool-power");
  bar.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
  const where = { clientX: part * 100, clientY: part * 100, pointerId: 2 };
  fireEvent.pointerDown(bar, where);
  fireEvent.pointerUp(bar, where);
};
const ball = (container, id) => container.querySelector(`[data-ball="${id}"]`);
const placeOf = (element) => element.getAttribute("transform").match(/-?[\d.]+/g).slice(0, 2).map(Number);

test("turned and upright drawings point back to the same place on the table", () => {
  for (const portrait of [false, true]) {
    const view = viewBoxOf(portrait);
    const [vx, vy] = toView(portrait, 300, 700);
    const back = pointOnTable(portrait, { left: 10, top: 20, width: view.width, height: view.height }, vx + 10, vy + 20);
    expect(back).toEqual({ x: 300, y: 700 });
    const size = fitTable(portrait, 400, 400);
    expect(Math.max(size.width, size.height)).toBe(400);
  }
  expect(pocketName(false, 0)).toBe("Top left pocket");
  expect(pocketName(true, 0)).toBe("Bottom left pocket");
});

describe.each([
  ["landscape", { width: 900, height: 500 }, false],
  ["portrait", { width: 360, height: 640 }, true],
])("aiming, %s", (_name, size, portrait) => {
  test("a point on the drawing becomes the same whole-number shot", () => {
    box = size;
    const given = props(stateOf(matchOf()));
    const { container } = render(<PoolTable {...given} />);
    expect(container.firstChild.className).toContain(`is-${portrait ? "portrait" : "landscape"}`);
    const { svg, at } = lay(portrait);
    tap(svg, at(800, 200)); // from (500, 500): a 3-4-5 direction, up and to the right
    pull(0.5);
    expect(given.send).toHaveBeenCalledTimes(1);
    expect(given.send.mock.calls[0][0]).toEqual({ type: "shot", dx: 7071, dy: -7071, power: 500, top: 0, side: 0, x: 500, y: 500 });
  });
});

test("moving the finger redraws the cue, not the balls; a second pull sends nothing", () => {
  const given = props(stateOf(matchOf()));
  render(<PoolTable {...given} />);
  const { svg, at } = lay(false);
  const before = mockBallDraws;
  fireEvent.pointerDown(svg, at(900, 100));
  for (let i = 0; i < 20; i += 1) fireEvent.pointerMove(svg, at(900 + i * 20, 100 + i * 30));
  fireEvent.pointerUp(svg, at(1300, 700));
  expect(mockBallDraws).toBe(before);
  pull(0.01); // too short to be a shot
  expect(given.send).not.toHaveBeenCalled();
  pull(0.8);
  pull(0.8);
  expect(given.send).toHaveBeenCalledTimes(1);
});

test("a refused shot can be tried again", async () => {
  const given = props(stateOf(matchOf()), { send: jest.fn(() => Promise.resolve({ ok: false })) });
  render(<PoolTable {...given} />);
  lay(false);
  await act(async () => pull(0.5));
  await act(async () => pull(0.5));
  expect(given.send).toHaveBeenCalledTimes(2);
});

test("ball in hand: the white is dragged, stays off other balls and goes with the shot", () => {
  const balls = RACK();
  balls[0] = null;
  const given = props(stateOf(matchOf({ phase: "play", inHand: "table", balls, seq: 3 })));
  const { container } = render(<PoolTable {...given} />);
  const { svg, at } = lay(false);
  expect(placeOf(ball(container, 0))).toEqual([500, 500]);
  fireEvent.pointerDown(svg, at(500, 500));
  fireEvent.pointerMove(svg, at(700, 300));
  fireEvent.pointerUp(svg, at(700, 300));
  expect(placeOf(ball(container, 0))).toEqual([700, 300]);
  pull(0.3);
  expect(given.send.mock.calls[0][0]).toMatchObject({ x: 700, y: 300, power: 300 });
});

test("keyboard: move the white, turn the aim, draw back and shoot", () => {
  const given = props(stateOf(matchOf()));
  render(<PoolTable {...given} />);
  const svg = screen.getByTestId("pool-play");
  fireEvent.keyDown(svg, { key: "a" });
  fireEvent.keyDown(svg, { key: "ArrowRight", shiftKey: true });
  fireEvent.keyDown(svg, { key: "Enter" });
  expect(given.send).not.toHaveBeenCalled();
  fireEvent.keyDown(svg, { key: "ArrowUp" });
  fireEvent.keyDown(svg, { key: "Enter" });
  const shot = given.send.mock.calls[0][0];
  expect(shot).toMatchObject({ x: 480, y: 500, power: 550 });
  expect(shot.dy).toBeGreaterThan(500); // clockwise from due right goes down
});

test("the 8 needs a pocket named first", () => {
  const balls = new Array(16).fill(null);
  balls[0] = [500, 500];
  balls[8] = [1000, 300];
  balls[9] = [1500, 700];
  const match = matchOf({ phase: "play", inHand: null, balls, seq: 9, groups: ["solid", "stripe"], need: ["eight", "stripe"], mustCall: true });
  const given = props(stateOf(match));
  render(<PoolTable {...given} />);
  lay(false);
  pull(0.4);
  expect(given.send).not.toHaveBeenCalled();
  expect(screen.getByTestId("pool-said").textContent).toBe("Pick a pocket for the 8.");
  fireEvent.click(screen.getByRole("button", { name: "Top middle pocket" }));
  expect(screen.getByRole("button", { name: "Top middle pocket" }).getAttribute("aria-pressed")).toBe("true");
  pull(0.4);
  expect(given.send.mock.calls[0][0]).toMatchObject({ type: "shot", call: 1, power: 400 });
  expect(given.send.mock.calls[0][0].x).toBeUndefined();
});

test("after a weak break the player chooses, once", () => {
  const given = props(stateOf(matchOf({ phase: "choose", inHand: null, seq: 2 })));
  render(<PoolTable {...given} />);
  const again = screen.getByRole("button", { name: "Rack again and break" });
  fireEvent.click(again);
  expect(given.send).toHaveBeenCalledWith({ type: "choose", choice: "rebreak" });
  expect(screen.queryByTestId("pool-choice")).toBeNull();
});

test("spin is set on the white and goes with the shot", () => {
  const given = props(stateOf(matchOf()));
  render(<PoolTable {...given} />);
  lay(false);
  fireEvent.click(screen.getByRole("button", { name: "Spin: No spin" }));
  const pad = screen.getByTestId("pool-spin-pad");
  fireEvent.keyDown(pad, { key: "ArrowDown" });
  fireEvent.keyDown(pad, { key: "ArrowRight" });
  pull(0.5);
  expect(given.send.mock.calls[0][0]).toMatchObject({ top: -20, side: 20 });
});

const afterShot = (match, shot) => {
  const made = poolGame.move(match, match.turn, { type: "shot", ...shot }, seeded(11));
  return { match: poolGame.view(made.match), event: made.event };
};
const BREAK = { dx: 10000, dy: 37, power: 950, top: 0, side: 0, x: 500, y: 500 };

test("a shot is played out with its sounds and ends on the state's board", () => {
  const first = stateOf(matchOf());
  const given = props(first);
  const { container, rerender } = render(<PoolTable {...given} />);
  const { match, event } = afterShot(first.match, BREAK);
  const next = stateOf(match, { lastAction: { id: 1, type: "move", seat: 0, event } });
  rerender(<PoolTable {...given} state={next} canAct={false} />);
  expect(given.onBusy).toHaveBeenLastCalledWith(true);
  expect(given.play).toHaveBeenCalledWith("cue_hard", expect.anything());
  act(() => {
    jest.advanceTimersByTime(simulate(event.from, event.shot).duration + 1000);
  });
  expect(given.onBusy).toHaveBeenLastCalledWith(false);
  expect(given.play).toHaveBeenCalledWith("hit", expect.anything());
  const shownAt = match.balls.map((_spot, id) => {
    const element = ball(container, id);
    return element.style.display === "none" ? null : placeOf(element).map((v) => Math.round(v * 100) / 100);
  });
  expect(shownAt).toEqual(match.balls.map((spot) => spot && spot.map((v) => Math.round(v * 100) / 100)));
});

test("the feed keeps the order, animates only new shots and can be skipped", () => {
  const seen = [];
  const feed = createShotFeed({ onChange: () => {}, onEvent: (kind) => seen.push(kind) });
  const first = stateOf(matchOf());
  const one = afterShot(first.match, BREAK);
  const second = stateOf(one.match, { lastAction: { id: 1, type: "move", event: one.event } });
  const late = createShotFeed({ onChange: () => {}, onEvent: (kind) => seen.push(kind) });
  late.push(second); // opened after the shot: nothing to show
  expect(late.snapshot().playing).toBeNull();
  feed.push(first);
  feed.push(second);
  const paused = { ...second, version: second.version + 1, lastAction: { id: 2, type: "pause" } };
  feed.push(paused);
  feed.push(second); // old news
  expect(feed.snapshot().state).toBe(first);
  feed.skip();
  expect(feed.snapshot().state).toBe(paused);
  expect(seen.filter((kind) => kind === "shot")).toHaveLength(1);
});

test("the other player's aim is shown, and this player's is passed on", () => {
  let hear = null;
  const match = matchOf({ turn: 1 });
  const theirs = props(stateOf(match, { mode: "online" }), {
    canAct: false,
    onAim: (fn) => {
      hear = fn;
      return () => {};
    },
  });
  const { unmount } = render(<PoolTable {...theirs} />);
  expect(screen.queryByTestId("pool-aim")).toBeNull();
  act(() => hear({ seat: 1, seq: 1, aim: { dx: 10000, dy: 0, power: 400, top: 0, side: 0 } }));
  expect(screen.getByTestId("pool-aim").getAttribute("class")).toContain("is-them");
  unmount();

  const mine = props(stateOf(matchOf(), { mode: "online" }));
  render(<PoolTable {...mine} />);
  act(() => {
    jest.advanceTimersByTime(500);
  });
  expect(mine.sendAim).toHaveBeenCalledWith(expect.objectContaining({ dx: 10000, x: 500, y: 500, power: 0 }));
});

/** The table fed by the device host, as the game screen feeds it. */
const Offline = ({ device, gameId, seen }) => {
  const [state, setState] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    const take = (next) => {
      ref.current = next;
      seen.state = next;
      setState(next);
    };
    device.on("pool:state", take);
    device.emit("pool:join", { gameId });
    return () => device.off("pool:state", take);
  }, [device, gameId, seen]);
  const send = (move) =>
    new Promise((answer) => device.emit("pool:move", { gameId, seq: ref.current.match.seq, move }, answer)).then((result) => {
      if (result.ok) seen.moves += 1;
      return result;
    });
  seen.send = send;
  if (!state) return null;
  const player = state.players[state.turnSeat];
  const playing = state.status === "playing";
  return (
    <PoolTable
      {...props(state)}
      canAct={playing && state.turnSeat === 0}
      send={send}
      computerTurn={playing && player?.kind === "bot" ? { seat: state.turnSeat, level: player.level } : null}
    />
  );
};

test("a whole game against the computer, offline", async () => {
  still = true; // no animation: only the flow is under test
  const random = seeded(21);
  const device = createDeviceTable({ game: poolGame, profileId: "me", storage: { load: () => [], save: () => {} }, random });
  const spy = jest.spyOn(Math, "random").mockImplementation(seeded(99));
  const seen = { state: null, moves: 0 };
  let gameId = null;
  const settle = async (ms) => {
    await act(async () => {
      jest.advanceTimersByTime(ms);
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
  };
  device.emit("pool:create", { seats: [{ kind: "bot", level: "medium" }], options: {} }, (result) => (gameId = result.gameId));
  await settle(10);
  render(<Offline device={device} gameId={gameId} seen={seen} />);
  await settle(10);

  let computerShots = 0;
  let stuck = false;
  for (let turn = 0; turn < 600 && seen.state.status === "playing" && !stuck; turn += 1) {
    if (seen.state.turnSeat === 0) {
      const move = chooseMove(seen.state.match, "hard", random);
      await act(async () => {
        await seen.send(move);
      });
    } else {
      const before = seen.moves;
      for (let i = 0; i < 40 && seen.moves === before; i += 1) await settle(400);
      stuck = seen.moves === before;
      computerShots += 1;
    }
    await settle(20);
  }
  expect(stuck).toBe(false);
  spy.mockRestore();
  device.close();
  expect(seen.state.status).toBe("ended");
  expect(computerShots).toBeGreaterThan(0);
  expect([0, 1]).toContain(seen.state.result.winner);
});
