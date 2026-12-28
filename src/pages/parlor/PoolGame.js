import React from "react";
import ParlorGame, { soundSet } from "./ParlorGame";
import { PoolHero } from "./components/art";
import { GAME_NAMES } from "./lib/words";
import { poolGame } from "./lib/pool";
import PoolTable from "./pool/PoolTable";

const GAME = {
  key: "pool",
  name: GAME_NAMES.pool,
  path: "/pool-game",
  definition: poolGame,
  sounds: soundSet("pool"),
  hasRounds: false,
  hero: <PoolHero />,
  Table: PoolTable,
};

const PoolGame = () => <ParlorGame game={GAME} />;

export default PoolGame;
