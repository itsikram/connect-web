import React from "react";
import ParlorGame, { soundSet } from "./ParlorGame";
import { CallBreakHero } from "./components/art";
import { GAME_NAMES } from "./lib/words";
import { callbreakGame } from "./lib/callbreak";
import CallBreakTable from "./callbreak/CallBreakTable";

const GAME = {
  key: "callbreak",
  name: GAME_NAMES.callbreak,
  path: "/call-break-game",
  definition: callbreakGame,
  sounds: soundSet("callbreak"),
  hasRounds: false,
  hero: <CallBreakHero />,
  Table: CallBreakTable,
};

const CallBreakGame = () => <ParlorGame game={GAME} />;

export default CallBreakGame;
