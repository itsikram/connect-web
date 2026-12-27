import { Chess } from "chess.js";
import { capturedFrom, createBoardFeed, matchPieces, placementOf, START_FEN, targetsFrom } from "../lib/boardFeed";

let version = 0;
let actionId = 0;
const stateOf = (chess, extra = {}) => {
  const history = chess.history({ verbose: true });
  const last = history[history.length - 1];
  version += 1;
  return {
    gameId: "g",
    epoch: "e",
    version,
    round: 1,
    status: "playing",
    fen: chess.fen(),
    turn: chess.turn(),
    ply: history.length,
    moves: history.map((m) => m.san),
    lastMove: last ? { from: last.from, to: last.to, color: last.color } : null,
    check: chess.inCheck(),
    ...extra,
  };
};
const moveState = (chess, extra = {}) => {
  const last = chess.history({ verbose: true }).at(-1);
  actionId += 1;
  return stateOf(chess, {
    lastAction: {
      id: actionId,
      type: "move",
      from: last.from,
      to: last.to,
      san: last.san,
      color: last.color,
      captured: last.captured || null,
      promotion: last.promotion || null,
      check: chess.inCheck(),
      ...extra,
    },
  });
};
const at = (snapshot, square) => snapshot.pieces.find((p) => p.square === square && !p.taken);

const setup = (fen) => {
  const events = [];
  const feed = createBoardFeed({ onEvent: (kind) => events.push(kind), takenMs: 20 });
  const chess = new Chess(fen);
  feed.push(stateOf(chess));
  return { feed, chess, events };
};

test("a piece keeps its identity while it moves, castles, promotes and is taken back", () => {
  const ids = () => {
    let n = 0;
    return () => `p${(n += 1)}`;
  };
  const start = matchPieces([], START_FEN, ids()).pieces;
  const find = (list, square) => list.find((p) => p.square === square);
  const e2 = find(start, "e2").id;
  const chess = new Chess();
  chess.move("e4");
  const moved = matchPieces(start, chess.fen(), () => "new").pieces;
  expect(find(moved, "e4").id).toBe(e2);
  expect(moved.some((p) => p.id === "new")).toBe(false);

  const castle = new Chess("4k3/8/8/8/8/8/8/4K2R w K - 0 1");
  const before = matchPieces([], castle.fen(), ids()).pieces;
  castle.move("O-O");
  const after = matchPieces(before, castle.fen(), () => "new").pieces;
  expect(find(after, "g1").id).toBe(find(before, "e1").id);
  expect(find(after, "f1").id).toBe(find(before, "h1").id);

  const promote = new Chess("3r1k2/4P3/8/8/8/8/8/4K3 w - - 0 1");
  const pawn = matchPieces([], promote.fen(), ids()).pieces;
  promote.move("exd8=Q");
  const queened = matchPieces(pawn, promote.fen(), () => "new");
  expect(find(queened.pieces, "d8")).toMatchObject({ id: find(pawn, "e7").id, type: "q" });
  expect(queened.gone.map((p) => p.type)).toEqual(["r"]);
  promote.undo();
  const back = matchPieces(queened.pieces, promote.fen(), () => "new").pieces;
  expect(find(back, "e7")).toMatchObject({ id: find(pawn, "e7").id, type: "p" });
});

test("our own move shows at once and is not repeated when the server confirms it", () => {
  const { feed, chess, events } = setup();
  expect(feed.playLocal({ from: "e2", to: "e5" })).toBe(false);
  expect(feed.playLocal({ from: "e2", to: "e4" })).toBe(true);
  expect(at(feed.snapshot(), "e4")).toBeTruthy();
  expect(feed.snapshot().sending).toBe(true);
  // Something else happens first (the other player goes away).
  feed.push(stateOf(new Chess()));
  expect(at(feed.snapshot(), "e4")).toBeTruthy();
  chess.move("e4");
  feed.push(moveState(chess));
  expect(feed.snapshot().sending).toBe(false);
  expect(events).toEqual(["move"]);
  chess.move("e5");
  feed.push(moveState(chess));
  expect(events).toEqual(["move", "move"]);
});

test("only the pieces that changed are new objects, so the board redraws nothing else", () => {
  const chess = new Chess();
  const feed = createBoardFeed();
  feed.push(stateOf(chess));
  const changed = (action) => {
    const before = new Set(feed.snapshot().pieces);
    action();
    return feed.snapshot().pieces.filter((piece) => !before.has(piece)).map((piece) => piece.square);
  };
  const play = (from, to) => {
    chess.move({ from, to });
    return changed(() => feed.push(moveState(chess)));
  };
  expect(changed(() => feed.playLocal({ from: "e2", to: "e4" }))).toEqual(["e4"]);
  // The server's answer to our own move changes nothing on the board.
  expect(play("e2", "e4")).toEqual([]);
  expect(play("d7", "d5")).toEqual(["d5"]);
  // The pawn that takes, and the taken one on its way out.
  expect(play("e4", "d5")).toHaveLength(2);
  feed.dispose();
});

test("a refused move goes back", () => {
  const { feed } = setup();
  feed.playLocal({ from: "e2", to: "e4" });
  feed.rejectLocal();
  expect(at(feed.snapshot(), "e2")).toBeTruthy();
  expect(at(feed.snapshot(), "e4")).toBeUndefined();
});

test("a captured piece stays for a moment, then leaves", async () => {
  const { feed, chess, events } = setup("4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1");
  chess.move("exd5");
  feed.push(moveState(chess));
  expect(events).toEqual(["capture"]);
  expect(feed.snapshot().pieces.filter((p) => p.taken)).toHaveLength(1);
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(feed.snapshot().pieces.filter((p) => p.taken)).toHaveLength(0);
});

test("old and repeated states are ignored; a reloaded game is taken as it is", () => {
  const { feed, chess } = setup();
  const old = stateOf(new Chess());
  chess.move("e4");
  const now = moveState(chess);
  feed.push(now);
  feed.push(old);
  feed.push(now);
  expect(feed.snapshot().ply).toBe(1);
  feed.push({ ...old, epoch: "other", version: 1 });
  expect(feed.snapshot().ply).toBe(0);
});

test("looking back shows an earlier board and a new move returns to the game", () => {
  const { feed, chess } = setup();
  ["e4", "e5", "Nf3"].forEach((san) => {
    chess.move(san);
    feed.push(moveState(chess));
  });
  feed.lookAt(1);
  expect(feed.snapshot()).toMatchObject({ review: 1, ply: 1 });
  expect(at(feed.snapshot(), "g1").type).toBe("n");
  feed.lookAt(3);
  expect(feed.snapshot().review).toBeNull();
  feed.lookAt(0);
  chess.move("Nc6");
  feed.push(moveState(chess));
  expect(feed.snapshot()).toMatchObject({ review: null, ply: 4 });
});

test("the trays: captured pieces and who is ahead, also after a promotion", () => {
  expect(capturedFrom(START_FEN)).toEqual({ w: { taken: [], lead: 0 }, b: { taken: [], lead: 0 } });
  const down = capturedFrom("rnb1kbnr/pppppppp/8/8/8/8/PPPPPPP1/RNBQKBNR w KQkq - 0 1");
  expect(down.w).toEqual({ taken: ["q"], lead: 8 });
  expect(down.b).toEqual({ taken: ["p"], lead: 0 });
  // A second white queen: White is a pawn short, but nobody took it.
  expect(capturedFrom("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPP1/RNBQKBQR w KQkq - 0 1").b.taken).toEqual(["n"]);
});

test("where a piece can go", () => {
  expect(targetsFrom(START_FEN, "e2").map((t) => t.to).sort()).toEqual(["e3", "e4"]);
  expect(targetsFrom(START_FEN, "e7")).toEqual([]);
  expect(targetsFrom("3r1k2/4P3/8/8/8/8/8/4K3 w - - 0 1", "e7")).toEqual(
    expect.arrayContaining([{ to: "d8", capture: true, promotion: true }]),
  );
  expect(placementOf(START_FEN)).toHaveLength(32);
});

test("a game that ended while this player was away still says so, once", () => {
  const result = { winner: "w", seat: 0, reason: "resign" };
  const over = (chess, extra) => stateOf(chess, { status: "ended", result, ...extra });

  const offered = setup(); // the end was followed by an offer
  offered.feed.push(over(offered.chess, { lastAction: { id: 900, type: "rematch_offer", seat: 1 } }));
  expect(offered.events).toEqual(["offer", "end"]);
  offered.feed.push(over(offered.chess, { lastAction: { id: 901, type: "rematch_declined", seat: 1 } }));
  expect(offered.events).toEqual(["offer", "end"]);

  const restarted = setup(); // the server loaded the game again meanwhile
  restarted.feed.push(over(restarted.chess, { epoch: "e2", lastAction: { id: 1, type: "end", end: result } }));
  expect(restarted.events).toEqual(["end"]);
});
