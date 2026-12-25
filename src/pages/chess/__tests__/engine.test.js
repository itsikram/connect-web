import { Chess } from "chess.js";
import { cancelThinking, chooseMove, perft } from "../lib/engine";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("the computer opponent", () => {
  // Published counts (chessprogramming.org, "Perft Results"): they only match
  // when every rule is right, castling, en passant and promotion included.
  test.each([
    [START, 3, 8902],
    ["r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 3, 97862],
    ["8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 4, 43238],
    ["r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 3, 9467],
    ["rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 3, 62379],
  ])("knows the rules: %s", (fen, depth, count) => {
    expect(perft(fen, depth)).toBe(count);
  });

  test("finds a mate in one, and takes a queen left hanging", async () => {
    for (const level of ["medium", "hard"]) {
      const mate = await chooseMove({ fen: "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", level });
      expect(mate).toMatchObject({ from: "d1", to: "d8" });
      const queen = await chooseMove({ fen: "4k3/8/8/3q4/4P3/8/8/4K3 w - - 0 1", level });
      expect(queen).toMatchObject({ from: "e4", to: "d5" });
    }
  });

  test("always answers with a legal move, at every level, through a whole game", async () => {
    const chess = new Chess();
    const seen = [];
    const levels = ["easy", "medium", "hard"];
    for (let ply = 0; ply < 60 && !chess.isGameOver(); ply += 1) {
      const move = await chooseMove({ fen: chess.fen(), level: levels[ply % 3], seen, budgetMs: 15 });
      seen.push(chess.fen());
      expect(() => chess.move(move)).not.toThrow();
    }
  });

  test("answers null when there is nothing to play or it was cancelled", async () => {
    expect(await chooseMove({ fen: "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1" })).toBeNull(); // stalemate
    const thinking = chooseMove({ fen: START, level: "hard" });
    cancelThinking();
    expect(await thinking).toBeNull();
  });
});
