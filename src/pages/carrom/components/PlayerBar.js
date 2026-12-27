import React from "react";
import { Avatar, LEVEL_NAMES, shortName } from "../../chess/components/PlayerBar";
import { POINTS_TO_WIN } from "../lib/rules";
import { PieceArt } from "./PieceArt";

const PLACES = Array.from({ length: 9 }, (_, index) => index);

const Dots = () => (
  <span className="chess-dots" aria-hidden="true">
    <span />
    <span />
    <span />
  </span>
);

const QUEEN_TEXT = { covered: "has the queen", held: "has to cover the queen" };

const QueenPlace = ({ queen }) => (
  <span className={`carrom-tray__place is-q ${queen ? `is-${queen}` : ""}`}>{queen && <PieceArt kind="q" flat />}</span>
);

/** What a player has pocketed. `queen`: null, or 'held' | 'covered' when this player has her. */
const Tray = ({ player, variant, queen }) => {
  const extra = queen ? `, ${QUEEN_TEXT[queen]}` : "";
  if (variant === "points") {
    return (
      <span className="carrom-points" role="img" aria-label={`${player.score} of ${POINTS_TO_WIN} points${extra}`}>
        <span className="carrom-points__row">
          <span key={player.score} className="carrom-points__number">
            {player.score}
          </span>
          <span className="carrom-points__of">/ {POINTS_TO_WIN}</span>
          <QueenPlace queen={queen} />
        </span>
        <span className="carrom-points__line">
          <span style={{ width: `${Math.min(100, (player.score / POINTS_TO_WIN) * 100)}%` }} />
        </span>
      </span>
    );
  }
  return (
    <span className="carrom-tray" role="img" aria-label={`${player.score} of 9 pieces pocketed${extra}`}>
      {PLACES.map((place) => (
        <span key={place} className={`carrom-tray__place is-${player.color}`}>
          {place < player.score && <PieceArt kind={player.color} flat />}
        </span>
      ))}
      <QueenPlace queen={queen} />
    </span>
  );
};

/** One player: who, whose turn, what they pocketed, and the games won so far. */
const PlayerBar = ({ player, variant, queen, status, active, thinking, speaking, online, showWins, wins, onEdit }) => {
  if (!player) return <div className="chess-player chess-player--empty" />;
  const body = (
    <>
      <span className="chess-player__face">
        <Avatar player={player} />
        {online !== undefined && <span className={`carrom-online ${online ? "is-on" : ""}`} title={online ? "Online" : "Away"} />}
      </span>
      <span className="chess-player__text">
        <span className="chess-player__name">
          <span className="chess-player__label">{shortName(player)}</span>
          {player.kind === "bot" && <span className="chess-tag">{LEVEL_NAMES[player.level] || "Computer"}</span>}
          {onEdit && <i className="fas fa-pen chess-player__pen" aria-hidden="true" />}
        </span>
        <span className="chess-player__status">
          {status}
          {thinking && <Dots />}
        </span>
      </span>
    </>
  );
  return (
    <div
      className={`chess-player carrom-player ${active ? "is-active" : ""} ${speaking ? "is-speaking" : ""} ${player.isOffline ? "is-away" : ""}`}
      data-testid={`carrom-player-${player.seat}`}
    >
      {onEdit ? (
        <button type="button" className="chess-player__who" onClick={onEdit} aria-label={`Edit ${shortName(player)}`}>
          {body}
        </button>
      ) : (
        <span className="chess-player__who">{body}</span>
      )}
      <Tray player={player} variant={variant} queen={queen} />
      {showWins && (
        <span className="chess-player__score" aria-label={`${wins} games won`}>
          {wins}
        </span>
      )}
    </div>
  );
};

export default PlayerBar;
