import { openingPieces, simulate, wholeAim } from "../lib/physics";
import { newTable, playShot } from "../lib/rules";
import { REST_MS, RETURN_MS, createTableFeed, soundsOf } from "../lib/tableFeed";

const BREAK = { x: 500, dx: 300, dy: -10000, power: 900 };
const SOFT = { x: 500, dx: 0, dy: -10000, power: 120 };

let version;
let actionId;

/** A state as the host sends it. */
const stateOf = (table, extra = {}) => {
  version += 1;
  return {
    gameId: "g",
    epoch: "e",
    version,
    round: 1,
    status: "playing",
    paused: false,
    variant: table.variant,
    pieces: table.pieces,
    got: table.got,
    queen: table.queen,
    shots: table.shots,
    turnSeat: table.turn,
    result: null,
    players: table.colors.map((color, seat) => ({ seat, color, name: `P${seat}`, score: 0, left: 9 })),
    lastAction: null,
    ...extra,
  };
};
/** The host plays a shot: the next table, and the state that tells about it. */
const hostShot = (table, shot) => {
  const played = playShot(table, shot, { record: false });
  if (played.error) throw new Error(played.error);
  actionId += 1;
  const lastAction = { id: actionId, type: "shot", seat: table.turn, shot, from: table.pieces, shots: played.table.shots, outcome: played.outcome };
  return { table: played.table, outcome: played.outcome, state: stateOf(played.table, { lastAction }) };
};

const setup = (options = {}) => {
  const events = [];
  const feed = createTableFeed({ onEvent: (kind, detail) => events.push([kind, detail]), ...options });
  const kinds = () => events.map(([kind]) => kind).filter((kind) => kind !== "hit" && kind !== "wall");
  return { feed, events, kinds, count: (kind) => events.filter(([one]) => one === kind).length };
};
const lengthOf = (pieces, shot, seat) => simulate(pieces, shot, seat).duration + REST_MS;

/** Only what a test needs on the board. */
const tableWith = (spots, extra = {}) => ({
  ...newTable("classic", ["w", "b"]),
  pieces: openingPieces().map((_, id) => spots[id] || null),
  shots: 4,
  ...extra,
});
/** Seat 0 shoots straight from x at a place. */
const at = (x, tx, ty, power) => ({ x, ...wholeAim(0, tx - x, ty - 842), power });

beforeEach(() => {
  jest.useFakeTimers();
  version = 0;
  actionId = 0;
});
afterEach(() => jest.useRealTimers());

test("a shot of the other player plays along its path and only then changes the score and the turn", () => {
  const { feed, events, kinds } = setup();
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  expect(feed.snapshot().settled).toBe(true);
  expect(kinds()).toEqual([]); // the first state is just there

  const { state, table: after } = hostShot(table, BREAK);
  feed.push(state);
  let now = feed.snapshot();
  expect(now.playing.sim.tracks[19].length).toBeGreaterThan(6);
  expect(now.pieces).toEqual(table.pieces); // where they lay when it began
  expect(now.state.shots).toBe(0);
  expect(now.settled).toBe(false);
  expect(kinds()).toEqual(["shot"]);

  jest.advanceTimersByTime(lengthOf(table.pieces, BREAK, 0) - 5);
  expect(feed.snapshot().playing).toBeTruthy();
  jest.advanceTimersByTime(5 + RETURN_MS);
  now = feed.snapshot();
  expect(now.playing).toBe(null);
  expect(now.settled).toBe(true);
  expect(now.state).toBe(state);
  expect(now.pieces).toEqual(after.pieces);
  expect(events.some(([kind]) => kind === "hit")).toBe(true);
  expect(kinds().slice(-2)).toEqual(["outcome", "turn"]);
});

test("the shot on screen ends exactly where the host says", () => {
  const table = newTable("points", ["b", "w"]);
  const shot = { x: 420, ...wholeAim(1, 90, 400), power: 1000 };
  const { state } = hostShot(table, shot);
  const { pieces, potted } = simulate(state.lastAction.from, shot, 1);
  expect(potted).toEqual(state.lastAction.outcome.potted);
  const returned = new Set(state.lastAction.outcome.returned.map((piece) => piece.id));
  const stayed = (list) => list.map((spot, id) => (returned.has(id) ? "came back" : spot));
  expect(stayed(pieces)).toEqual(stayed(state.pieces));
});

test("our own shot is shown at once and not a second time when the host confirms it", () => {
  const { feed, count } = setup();
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  expect(feed.shootLocal(BREAK)).toBe(true);
  expect(feed.shootLocal(BREAK)).toBe(false); // one at a time
  expect(count("shot")).toBe(1);

  const { state } = hostShot(table, BREAK);
  jest.advanceTimersByTime(120);
  feed.push(state); // confirmed while it still rolls
  feed.push({ ...state }); // and once more by the room
  jest.advanceTimersByTime(20000);
  expect(count("shot")).toBe(1);
  expect(count("outcome")).toBe(1);
  expect(feed.snapshot().state).toBe(state);
  expect(feed.snapshot().settled).toBe(true);
});

test("a slow host: the board waits for the word, but nobody can shoot before it", () => {
  const { feed, count } = setup();
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  feed.shootLocal(SOFT);
  jest.advanceTimersByTime(20000);
  expect(feed.snapshot().playing).toBe(null);
  expect(feed.snapshot().state.turnSeat).toBe(1); // what will come, shown already
  expect(feed.snapshot().settled).toBe(false);
  expect(feed.snapshot().canReplay).toBe(false);
  feed.push(hostShot(table, SOFT).state);
  expect(feed.snapshot().settled).toBe(true);
  expect(count("shot")).toBe(1);
});

test("a shot that isn't allowed never starts", () => {
  const { feed, count } = setup();
  feed.push(stateOf(newTable("classic", ["w", "b"])));
  expect(feed.shootLocal({ ...BREAK, dy: 10000 })).toBe(false); // backwards
  expect(feed.shootLocal({ ...BREAK, x: 100 })).toBe(false); // off the line
  expect(feed.shootLocal({ ...BREAK, dx: 0.5 })).toBe(false); // not whole
  expect(count("shot")).toBe(0);
  feed.push({ ...stateOf(newTable("classic", ["w", "b"])), paused: true });
  expect(feed.shootLocal(BREAK)).toBe(false);
});

test("a refused shot goes back to where everything was", () => {
  const { feed } = setup();
  const table = newTable("classic", ["w", "b"]);
  const first = stateOf(table);
  feed.push(first);
  feed.shootLocal(BREAK);
  jest.advanceTimersByTime(200);
  feed.rejectLocal();
  let now = feed.snapshot();
  expect(now.playing).toBe(null);
  expect(now.state).toBe(first);
  expect(now.pieces).toEqual(table.pieces);
  expect(now.settled).toBe(true);
  jest.advanceTimersByTime(20000); // nothing is left over
  expect(feed.snapshot().state).toBe(first);

  // Also when the refusal comes after the shot has ended on screen.
  feed.shootLocal(SOFT);
  jest.advanceTimersByTime(20000);
  feed.rejectLocal();
  now = feed.snapshot();
  expect(now.state).toBe(first);
  expect(now.settled).toBe(true);
});

test("a refusal only takes back the shot it is about", () => {
  const { feed, count } = setup();
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  feed.shootLocal(SOFT);
  const first = hostShot(table, SOFT);
  feed.push(first.state);
  jest.advanceTimersByTime(20000);
  expect(feed.rejectLocal(0)).toBe(false); // confirmed long ago: its answer was lost
  expect(feed.snapshot().state).toBe(first.state);

  const next = { x: 500, ...wholeAim(1, 0, 1), power: 120 };
  expect(feed.shootLocal(next)).toBe(true);
  jest.advanceTimersByTime(100);
  expect(feed.rejectLocal(0)).toBe(false); // that one goes on
  expect(feed.snapshot().playing).toBeTruthy();
  expect(count("shot")).toBe(2);
  expect(feed.rejectLocal(1)).toBe(true);
  expect(feed.snapshot().state).toBe(first.state);

  // Counted by the host while it still rolls here.
  feed.shootLocal(next);
  jest.advanceTimersByTime(100);
  const second = hostShot(first.table, next);
  feed.push(second.state);
  expect(feed.rejectLocal(1)).toBe(false);
  expect(feed.getLatest()).toBe(second.state);
  jest.advanceTimersByTime(20000);
  expect(feed.snapshot().state).toBe(second.state);
  expect(count("shot")).toBe(3);
});

test("back after a lost connection: a state that has our shot on it confirms it, whatever came after", () => {
  const { feed, count } = setup();
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  feed.shootLocal(SOFT);
  jest.advanceTimersByTime(20000);
  const played = hostShot(table, SOFT);
  actionId += 1;
  const resumed = stateOf(played.table, { lastAction: { id: actionId, type: "resume", seat: 1 } });
  feed.push(resumed);
  expect(feed.snapshot().state).toBe(resumed);
  expect(feed.snapshot().settled).toBe(true);
  expect(feed.rejectLocal(0)).toBe(false);
  expect(feed.snapshot().state).toBe(resumed);
  expect([count("shot"), count("resume")]).toEqual([1, 1]);
});

test("a new game has no last shot to show", () => {
  const { feed } = setup();
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  feed.push(hostShot(table, SOFT).state);
  jest.advanceTimersByTime(20000);
  expect(feed.snapshot().canReplay).toBe(true);
  actionId += 1;
  feed.push(stateOf(newTable("classic", ["b", "w"]), { round: 2, lastAction: { id: actionId, type: "start" } }));
  expect(feed.snapshot().canReplay).toBe(false);
  expect(feed.replay()).toBe(false);
});

test("the last shot can be seen again, without changing anything", () => {
  const { feed, count } = setup();
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  expect(feed.replay()).toBe(false); // nothing yet
  const { state } = hostShot(table, BREAK);
  feed.push(state);
  jest.advanceTimersByTime(20000);
  expect(feed.snapshot().canReplay).toBe(true);
  expect(feed.replay()).toBe(true);
  expect(feed.snapshot().playing.replay).toBe(true);
  expect(feed.snapshot().pieces).toEqual(table.pieces);
  expect(feed.snapshot().settled).toBe(false);
  jest.advanceTimersByTime(20000);
  expect(feed.snapshot().state).toBe(state);
  expect(count("shot")).toBe(2);
  expect(count("outcome")).toBe(1);

  feed.replay();
  feed.skip();
  expect(feed.snapshot().settled).toBe(true);
});

test("a game that was loaded again is taken as it is", () => {
  const { feed, count } = setup();
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  const { state } = hostShot(table, BREAK);
  feed.push(state);
  jest.advanceTimersByTime(100);
  const again = { ...state, epoch: "later", version: 1 };
  feed.push(again);
  expect(feed.snapshot().playing).toBe(null);
  expect(feed.snapshot().state).toBe(again);
  expect(feed.snapshot().settled).toBe(true);
  expect(feed.snapshot().canReplay).toBe(true); // its last shot is in the state
  jest.advanceTimersByTime(20000);
  expect(count("outcome")).toBe(0);
  feed.push({ ...again }); // the same one again
  expect(feed.snapshot().state).toBe(again);
});

test("shots that come while one is playing wait for their turn; far behind, only the newest is shown", () => {
  const { feed, count } = setup();
  let table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  const states = [];
  for (let k = 0; k < 6; k += 1) {
    const seat = table.turn;
    const played = hostShot(table, { x: 220 + k * 20, ...wholeAim(seat, 0, seat === 0 ? -1 : 1), power: 90 });
    states.push(played.state);
    table = played.table;
  }
  feed.push(states[0]);
  feed.push(states[1]);
  expect(count("shot")).toBe(1);
  jest.advanceTimersByTime(lengthOf(states[0].lastAction.from, states[0].lastAction.shot, 0) + 1);
  expect(count("shot")).toBe(2);
  expect(feed.snapshot().state).toBe(states[0]);

  states.slice(2).forEach(feed.push);
  jest.advanceTimersByTime(60000);
  expect(feed.snapshot().state).toBe(states[5]);
  expect(count("shot")).toBe(3); // 0, 1 and 5
  expect(feed.snapshot().settled).toBe(true);
});

test("pieces that go back drop into the middle before anybody plays on", () => {
  const { feed, events } = setup();
  // The queen before any piece of one's own: she isn't allowed yet.
  const table = tableWith({ 0: [80, 80], 1: [500, 500], 2: [520, 700], 10: [700, 300] });
  const shot = at(400, 110, 122, 420);
  const { state, outcome } = hostShot(table, shot);
  expect(outcome.potted).toContain(0);
  expect(outcome.returned.map((piece) => piece.id)).toContain(0);
  feed.push(stateOf(table));
  version += 1;
  feed.push({ ...state, version });
  jest.advanceTimersByTime(lengthOf(table.pieces, shot, 0));
  let now = feed.snapshot();
  expect(now.playing).toBe(null);
  expect(now.returning).toContain(0);
  expect(now.pieces[0]).toEqual(state.pieces[0]);
  expect(now.settled).toBe(false);
  jest.advanceTimersByTime(RETURN_MS);
  now = feed.snapshot();
  expect(now.returning).toEqual([]);
  expect(now.settled).toBe(true);
  expect(events.filter(([kind]) => kind === "pocket").map(([, detail]) => detail.kind)).toContain("q");
});

test("the shot that wins tells the result", () => {
  const { feed, events } = setup();
  const table = tableWith({ 1: [70, 70], 10: [700, 300] }, { got: [[2, 3, 4, 5, 6, 7, 8, 9, 0], []], queen: { at: "covered", seat: 0 } });
  feed.push(stateOf(table));
  expect(feed.shootLocal(at(400, 100, 110, 420))).toBe(true);
  jest.advanceTimersByTime(20000);
  const [, end] = events.find(([kind]) => kind === "end");
  expect(end).toEqual({ winner: 0, reason: "cleared", points: 4 });
  expect(feed.snapshot().state.status).toBe("ended");
  expect(events.some(([kind]) => kind === "turn")).toBe(false);
});

test("with reduced motion a shot is over at once", () => {
  const { feed, kinds } = setup({ instant: () => true });
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  feed.push(hostShot(table, SOFT).state);
  expect(feed.snapshot().settled).toBe(true);
  expect(feed.snapshot().state.shots).toBe(1);
  expect(kinds()).toEqual(["shot", "outcome", "turn"]);
});

test("who is online may change while our shot is on its way", () => {
  const { feed } = setup();
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  feed.shootLocal(SOFT);
  feed.push(stateOf(table, { note: "somebody went away" }));
  jest.advanceTimersByTime(20000);
  expect(feed.snapshot().state.note).toBe("somebody went away");
  expect(feed.snapshot().state.shots).toBe(1); // still our shot
  feed.push(hostShot(table, SOFT).state);
  expect(feed.snapshot().settled).toBe(true);
});

test("only what can be heard makes a sound", () => {
  const { events } = simulate(openingPieces(), BREAK, 0);
  const heard = soundsOf(events);
  expect(heard.length).toBeGreaterThan(3);
  expect(heard.length).toBeLessThanOrEqual(44 + 20);
  expect(heard.every((event) => event.type === "pocket" || event.speed >= 45)).toBe(true);
  heard.reduce((before, event) => {
    expect(event.t).toBeGreaterThanOrEqual(before);
    return event.t;
  }, 0);
});

test("something else that reaches the host just before our shot doesn't play it twice", () => {
  const { feed, events, kinds } = setup();
  const table = newTable("classic", ["w", "b"]);
  const other = (more) => stateOf(table, { version: 50, lastAction: { id: "x1", type: "replaced", seat: 1 }, ...more });
  feed.push(stateOf(table));
  feed.shootLocal(SOFT);
  jest.advanceTimersByTime(100);
  feed.push(other());
  const counted = hostShot(table, SOFT);
  feed.push({ ...counted.state, version: 51 });
  jest.advanceTimersByTime(20000);
  expect(kinds().filter((kind) => ["shot", "outcome", "turn"].includes(kind))).toEqual(["shot", "outcome", "turn"]);
  expect(events.filter(([kind]) => kind === "replaced")).toHaveLength(1);
  expect(feed.snapshot().settled).toBe(true);
  expect(feed.snapshot().state.shots).toBe(1);
});

test("a shot refused after something else happened goes back to the newest board", () => {
  const { feed, events } = setup();
  const table = newTable("classic", ["w", "b"]);
  const other = stateOf(table, { version: 50, lastAction: { id: "x1", type: "replaced", seat: 1 } });
  feed.push(stateOf(table));
  feed.shootLocal(SOFT);
  feed.push(other);
  jest.advanceTimersByTime(20000);
  expect(feed.snapshot().settled).toBe(false);
  expect(feed.rejectLocal(0)).toBe(true);
  jest.advanceTimersByTime(20000);
  expect(feed.snapshot().state).toMatchObject({ shots: 0, version: 50 });
  expect(feed.snapshot().settled).toBe(true);
  expect(events.filter(([kind]) => kind === "replaced")).toHaveLength(1);
});

test("a new game doesn't wait for a shot of the old one", () => {
  const { feed } = setup();
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  feed.shootLocal(SOFT);
  jest.advanceTimersByTime(20000);
  const fresh = stateOf(table, { version: 50, round: 2, lastAction: { id: "x2", type: "start" } });
  feed.push(fresh);
  expect(feed.snapshot().state).toBe(fresh);
  expect(feed.snapshot().settled).toBe(true);
});

test("a game that ended while this player was away says so once, however the news comes", () => {
  const table = newTable("classic", ["w", "b"]);
  const result = { winner: 0, reason: "resigned", points: 0 };
  const over = (extra) => ({ status: "ended", result, ...extra });
  const action = (type) => ({ id: (actionId += 1), type, seat: 1 });

  // Straight away, by the action itself.
  let { feed, count } = setup();
  feed.push(stateOf(table));
  feed.push(stateOf(table, over({ lastAction: action("end") })));
  expect(count("end")).toBe(1);

  // The other one asked for a rematch before this player was back.
  ({ feed, count } = setup());
  feed.push(stateOf(table));
  feed.push(stateOf(table, over({ lastAction: action("rematch_offer") })));
  feed.push(stateOf(table, over({ lastAction: action("rematch_declined") })));
  expect([count("end"), count("rematch_offer")]).toEqual([1, 1]);

  // The host started again meanwhile.
  let events;
  ({ feed, count, events } = setup());
  feed.push(stateOf(table));
  feed.push(stateOf(table, over({ epoch: "later", lastAction: action("end") })));
  expect(events.filter(([kind]) => kind === "end")).toEqual([["end", result]]);

  // A whole rematch was missed, from its start to its end.
  for (const epoch of ["e", "later"]) {
    ({ feed, count } = setup());
    feed.push(stateOf(table));
    feed.push(stateOf(table, over({ lastAction: action("end") })));
    feed.push(stateOf(table, over({ epoch, round: 2, lastAction: action("rematch_offer") })));
    feed.push(stateOf(table, over({ epoch, round: 2, lastAction: action("rematch_declined") })));
    expect(count("end")).toBe(2);
  }

  // Opened when it was over already, or another game: nothing to tell.
  ({ feed, count } = setup());
  feed.push(stateOf(table, over()));
  feed.push(stateOf(table, { gameId: "other" }));
  feed.push(stateOf(table, over({ gameId: "third" })));
  expect(count("end")).toBe(0);
});

test("the host ends a game that goes on for too long: the player who shot last is told too", () => {
  const { feed, count } = setup({ instant: () => true });
  const table = newTable("classic", ["w", "b"]);
  feed.push(stateOf(table));
  feed.shootLocal(SOFT);
  expect(count("end")).toBe(0);
  const { state } = hostShot(table, SOFT);
  feed.push({ ...state, status: "ended", result: { winner: null, reason: "too_long", points: 0 } });
  expect(count("end")).toBe(1);
  expect(feed.snapshot().state.status).toBe("ended");
});
