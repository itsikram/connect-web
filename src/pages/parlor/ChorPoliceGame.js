import React from "react";
import ParlorGame, { soundSet } from "./ParlorGame";
import { PoliceHero } from "./components/art";
import { GAME_NAMES } from "./lib/words";
import { policeGame } from "./lib/police";
import PoliceTable from "./police/PoliceTable";

const GAME = {
  key: "police",
  name: GAME_NAMES.police,
  path: "/chor-police-game",
  definition: policeGame,
  sounds: soundSet("police"),
  hasRounds: true,
  hero: <PoliceHero />,
  Table: PoliceTable,
};

const ChorPoliceGame = () => <ParlorGame game={GAME} />;

export default ChorPoliceGame;
