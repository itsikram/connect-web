import React, { memo } from "react";
import { kindOf } from "../lib/poolPhysics";
import { Avatar, shortName } from "../components/parts";
import { colourOf } from "./BallArt";
import { GROUP_NAMES } from "./words";

const IDS = Array.from({ length: 15 }, (_, i) => i + 1);

const Mini = ({ id }) => (
  <span className={`pool-mini ${id > 8 ? "is-stripe" : ""}`} style={{ "--ball": colourOf(id) }} data-mini={id}>
    <span>{id}</span>
  </span>
);

/** The balls of a group that are down, then empty places for the rest. */
const Tray = ({ balls, group, need }) => {
  const down = IDS.filter((id) => kindOf(id) === group && !balls[id]);
  return (
    <span className="pool-tray" role="img" aria-label={need === "eight" ? "All down, on the 8" : `${down.length} of 7 down`}>
      {down.map((id) => (
        <Mini key={id} id={id} />
      ))}
      {Array.from({ length: 7 - down.length }, (_, i) => (
        <span key={`free${i}`} className="pool-mini is-free" />
      ))}
      {need === "eight" && <Mini id={8} />}
    </span>
  );
};

const PlayersBar = memo(({ state }) => {
  const { match, players } = state;
  const open = !match.groups[0];
  const downEarly = open ? IDS.filter((id) => id !== 8 && !match.balls[id]) : [];
  return (
    <div className="pool-players">
      {[0, 1].map((seat) => {
        const turn = state.status === "playing" && match.turn === seat;
        const group = match.groups[seat];
        return (
          <div key={seat} className={`pool-player ${turn ? "is-turn" : ""}`} data-testid={`pool-player-${seat}`} aria-current={turn || undefined}>
            <Avatar player={players[seat]} size="sm" />
            <div className="pool-player__text">
              <strong>{shortName(players[seat])}</strong>
              <span>
                {group ? GROUP_NAMES[group] : "Open table"}
                {group && <Tray balls={match.balls} group={group} need={match.need[seat]} />}
              </span>
            </div>
          </div>
        );
      })}
      {downEarly.length > 0 && (
        <span className="pool-down" role="img" aria-label={`Down on the break: ${downEarly.join(", ")}`}>
          {downEarly.map((id) => (
            <Mini key={id} id={id} />
          ))}
        </span>
      )}
    </div>
  );
});

export default PlayersBar;
