/* eslint-disable no-restricted-globals */
// Runs the computer opponent away from the page, so the board stays smooth.
import { chooseMove } from "./engine";

self.onmessage = async ({ data }) => {
  const { id, ...position } = data || {};
  try {
    const move = await chooseMove(position);
    self.postMessage({ id, move });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) });
  }
};
