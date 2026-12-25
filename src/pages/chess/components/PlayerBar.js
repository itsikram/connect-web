import React from "react";
import { PieceArt } from "./Piece";

export const LEVEL_NAMES = { easy: "Easy", medium: "Medium", hard: "Hard" };

export const Avatar = ({ player, size = "md" }) => (
  <span className={`chess-avatar chess-avatar--${size} ${player?.kind === "bot" ? "is-bot" : ""}`}>
    {player?.avatar ? (
      <img src={player.avatar} alt="" />
    ) : player?.kind === "bot" ? (
      <i className="fas fa-robot" aria-hidden="true" />
    ) : player?.kind === "open" ? (
      <i className="fas fa-user-plus" aria-hidden="true" />
    ) : (
      <span className="chess-avatar__letter">{String(player?.name || "?").trim().charAt(0).toUpperCase() || "?"}</span>
    )}
  </span>
);

/** The computer's own name repeats its level, which has a tag of its own. */
export const shortName = (player) => String(player?.name || "Player").replace(/^Computer \(\w+\)$/, "Computer");

const Thinking = () => (
  <span className="chess-dots" aria-hidden="true">
    <span />
    <span />
    <span />
  </span>
);

/** One player: who, whose turn, what they captured, and the score so far. */
const PlayerBar = ({ player, status, active, thinking, speaking, tray, showScore, score, onEdit }) => {
  if (!player) return <div className="chess-player chess-player--empty" />;
  const body = (
    <>
      <span className="chess-player__face">
        <Avatar player={player} />
        <span className={`chess-player__color is-${player.color}`} title={player.color === "w" ? "White" : "Black"} />
      </span>
      <span className="chess-player__text">
        <span className="chess-player__name">
          <span className="chess-player__label">{shortName(player)}</span>
          {player.kind === "bot" && <span className="chess-tag">{LEVEL_NAMES[player.level] || "Computer"}</span>}
          {onEdit && <i className="fas fa-pen chess-player__pen" aria-hidden="true" />}
        </span>
        <span className="chess-player__status">
          {status}
          {thinking && <Thinking />}
        </span>
      </span>
    </>
  );
  return (
    <div
      className={`chess-player ${active ? "is-active" : ""} ${speaking ? "is-speaking" : ""} ${player.isOffline ? "is-away" : ""} ${player.color === "w" ? "has-dark-tray" : ""}`}
      data-testid={`chess-player-${player.color}`}
    >
      {onEdit ? (
        <button type="button" className="chess-player__who" onClick={onEdit} aria-label={`Edit ${shortName(player)}`}>
          {body}
        </button>
      ) : (
        <span className="chess-player__who">{body}</span>
      )}
      <span className="chess-tray" aria-label={tray?.taken.length ? `${tray.taken.length} pieces captured` : undefined}>
        {(tray?.taken || []).map((type, index) => (
          <span
            key={`${type}-${index}`}
            className={`chess-tray__piece ${index > 0 && tray.taken[index - 1] !== type ? "is-new-kind" : ""}`}
          >
            <PieceArt type={type} color={player.color === "w" ? "b" : "w"} />
          </span>
        ))}
        {tray?.lead > 0 && <span className="chess-tray__lead">+{tray.lead}</span>}
      </span>
      {showScore && <span className="chess-player__score" aria-label={`${score} games won`}>{score}</span>}
    </div>
  );
};

export default PlayerBar;
