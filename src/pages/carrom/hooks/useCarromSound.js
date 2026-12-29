import { useGameSound } from "../../../hooks/useGameSound";
import { SOUND_NAMES, renderSound } from "../../../utils/gameSounds/carrom";
import { VOICES } from "../../../utils/gameSounds/heard";

const SOUNDS = {
  renderSound,
  storeKey: "carrom_sounds",
  // Two touches never sound the same; many of them play in one shot.
  loose: { hit_soft: 0.08, hit: 0.05, hit_hard: 0.05, wall: 0.05, pocket: 0.04, strike: 0.04, strike_hard: 0.03 },
  voices: VOICES,
  ready: SOUND_NAMES,
  busy: true,
};

/** Sounds for the carrom page: play(name, { volume, pan }), with a switch that is remembered. */
export const useCarromSound = () => useGameSound(SOUNDS);
