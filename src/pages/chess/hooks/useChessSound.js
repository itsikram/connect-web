import { useGameSound } from "../../../hooks/useGameSound";
import { renderSound } from "../lib/sounds";

const SOUNDS = {
  renderSound,
  storeKey: "chess_sounds",
  // Wood never sounds exactly the same twice.
  loose: { move: 0.03, capture: 0.03 },
};

/** Sounds for the chess page, with a switch that is remembered. */
export const useChessSound = () => useGameSound(SOUNDS);
