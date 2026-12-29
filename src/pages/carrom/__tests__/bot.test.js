import { chooseShot, straightShots, thinkAhead } from "../lib/bot";
import { openingPieces, shotProblem, wholeAim } from "../lib/physics";
import { newTable, playShot, scoreOf } from "../lib/rules";

/** Random numbers that are the same in every run (mulberry32). */
const seeded = (seed) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** A table some shots into a game. */
const played = (variant, seed, shots) => {
  const random = seeded(seed);
  let table = newTable(variant, seed % 2 ? ["w", "b"] : ["b", "w"]);
  for (let k = 0; k < shots; k += 1) {
    const result = playShot(table, chooseShot(table, "medium", random), { record: false });
    if (result.error) throw new Error(result.error);
    if (result.outcome.winner !== null) break;
    table = result.table;
  }
  return table;
};

const LEVELS = ["easy", "medium", "hard"];

test.each(LEVELS)("the %s computer always answers a shot that is allowed", (level) => {
  ["classic", "points"].forEach((variant) => {
    [1, 2, 3, 4].forEach((seed) => {
      const table = played(variant, seed, seed * 3);
      const before = JSON.stringify(table);
      const shot = chooseShot(table, level, seeded(seed * 100));
      expect(shotProblem(table.pieces, table.turn, shot)).toBe(null);
      expect([shot.x, shot.dx, shot.dy, shot.power].every(Number.isInteger)).toBe(true);
      expect(JSON.stringify(table)).toBe(before); // trying things out leaves the table alone
    });
  });
});

test("it opens the game from both sides", () => {
  [
    ["w", "b"],
    ["b", "w"],
  ].forEach((colors) => {
    const table = newTable("classic", colors);
    const shot = chooseShot(table, "easy", seeded(5));
    expect(shotProblem(table.pieces, table.turn, shot)).toBe(null);
    expect(Math.sign(shot.dy)).toBe(table.turn === 0 ? -1 : 1);
  });
});

test("the hard one takes a piece that lies in front of a pocket", () => {
  const pieces = openingPieces().map(() => null);
  pieces[1] = [120, 120];
  pieces[2] = [500, 420];
  pieces[10] = [560, 300];
  pieces[0] = [480, 520];
  const table = { ...newTable("classic", ["w", "b"]), pieces, shots: 7 };
  expect(straightShots(table, 0)[0].id).toBe(1);
  const wins = [1, 2, 3, 4, 5].filter((seed) => {
    const result = playShot(table, chooseShot(table, "hard", seeded(seed)), { record: false });
    return scoreOf(result.table, 0) > 0;
  });
  expect(wins.length).toBeGreaterThanOrEqual(4);
});

test("thinking in slices answers too, and a cancelled one answers null", async () => {
  const table = played("classic", 1, 4);
  const shot = await thinkAhead(table, "hard", { random: seeded(9) }).promise;
  expect(shot).toEqual(chooseShot(table, "hard", seeded(9)));

  const thinking = thinkAhead(table, "hard", { random: seeded(9), sliceMs: 0 });
  thinking.cancel();
  await expect(thinking.promise).resolves.toBe(null);
});

test("it takes a piece that lies behind its own line, straight into the near pocket", () => {
  [0, 1].forEach((seat) => {
    const pieces = new Array(19).fill(null);
    pieces[seat === 0 ? 1 : 10] = seat === 0 ? [120, 915] : [120, 85];
    pieces[seat === 0 ? 10 : 1] = [500, 500];
    pieces[0] = [560, 500];
    const table = { ...newTable("classic", ["w", "b"]), pieces, shots: 7, turn: seat };
    table.got = [[2, 3], [11, 12]];
    const direct = straightShots(table, seat).filter(({ id, shot }) => id === (seat === 0 ? 1 : 10) && (seat === 0 ? shot.dy > 0 : shot.dy < 0));
    expect(direct.length).toBeGreaterThan(0);
    expect(playShot(table, direct[0].shot, { record: false }).outcome.potted).toContain(seat === 0 ? 1 : 10);
  });
});

test("a shot back at the own side is allowed", () => {
  expect(shotProblem(openingPieces(), 0, { x: 300, ...wholeAim(500, 400), power: 500 })).toBe(null);
  expect(shotProblem(openingPieces(), 1, { x: 300, ...wholeAim(-500, -400), power: 500 })).toBe(null);
});
