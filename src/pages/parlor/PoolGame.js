import React from "react";
import { VOICES } from "../../utils/gameSounds/heard";
import { SOUND_NAMES, renderSound } from "../../utils/gameSounds/pool";
import ParlorGame from "./ParlorGame";
import { PoolHero } from "./components/art";
import { GAME_NAMES } from "./lib/words";
import { poolGame } from "./lib/pool";
import PoolTable from "./pool/PoolTable";

const SOUNDS = {
  renderSound,
  storeKey: "pool_sounds",
  // Two touches never sound the same; many of them play in one shot.
  loose: { hit_soft: 0.07, hit: 0.045, hit_hard: 0.045, wall: 0.05, pocket: 0.04, cue: 0.04, cue_hard: 0.03 },
  voices: VOICES,
  ready: SOUND_NAMES,
  busy: true,
};

const GAME = {
  key: "pool",
  name: GAME_NAMES.pool,
  path: "/pool-game",
  definition: poolGame,
  sounds: SOUNDS,
  hasRounds: false,
  hero: <PoolHero />,
  Table: PoolTable,
};

const PoolGame = () => <ParlorGame game={GAME} />;

export default PoolGame;
