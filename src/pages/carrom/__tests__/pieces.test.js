/* eslint-disable testing-library/no-node-access */
/* The board turned to the other player, also when that is taken back halfway. */
import React from "react";
import { act, render, waitFor } from "@testing-library/react";
import Pieces from "../components/Pieces";
import { createAim } from "../hooks/useAim";
import { STRIKER_R, openingPieces } from "../lib/physics";

const NONE = [];
const later = (ms) => act(() => new Promise((done) => setTimeout(done, ms)));

/** How far down the striker is seen, in board units. */
const seenAt = () => {
  const [, y] = document.querySelector('[data-piece="19"]').style.transform.match(/, (-?[\d.]+)%/);
  return Math.round(STRIKER_R + (Number(y) / 100) * 2 * STRIKER_R);
};

/** The board has come to rest on this side, however busy the computer is. */
const rests = async (at) => {
  await waitFor(() => expect(seenAt()).toBe(at), { timeout: 15000, interval: 100 });
  await later(300);
  expect(seenAt()).toBe(at);
};

test("ends on the side that was asked for last", async () => {
  const aim = createAim();
  const pieces = openingPieces();
  const board = (flipped) => <Pieces pieces={pieces} playing={null} returning={NONE} flipped={flipped} aim={aim} waiting />;
  const { rerender } = render(board(false));
  expect(seenAt()).toBe(842);

  rerender(board(true));
  await rests(158);

  // Back again before it is there, and once more before that is done.
  rerender(board(false));
  await later(250);
  rerender(board(true));
  await rests(158);

  // Asked and taken back at once: not even one step was drawn.
  rerender(board(false));
  rerender(board(true));
  await rests(158);

  rerender(board(false));
  await rests(842);
}, 60000);
