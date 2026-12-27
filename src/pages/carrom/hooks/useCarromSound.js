import { useGameSound } from "../../../hooks/useGameSound";
import { renderSound } from "../lib/sounds";

const SOUNDS = {
  renderSound,
  storeKey: "carrom_sounds",
  // Two touches never sound the same; many of them play in one shot.
  loose: { hit: 0.07, wall: 0.06 },
};

/** Sounds for the carrom page: play(name, { volume }), with a switch that is remembered. */
export const useCarromSound = () => useGameSound(SOUNDS);
