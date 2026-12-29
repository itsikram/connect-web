import React from "react";
import { useNavigate } from "react-router-dom";
import "./GameInviteCard.css";

/** An invitation to a game, in the chat of the two. `invite` comes from gameOfMessage(). */
const GameInviteCard = ({ invite, isMine }) => {
  const navigate = useNavigate();
  const { game, path } = invite;
  return (
    <div className="game-invite" data-testid="game-invite">
      <span className="game-invite__icon" aria-hidden="true">
        <i className={game.icon} />
      </span>
      <span className="game-invite__text">
        <strong>{game.name}</strong>
        <small>{isMine ? "You sent an invitation" : "Invited you to play"}</small>
      </span>
      <button
        type="button"
        className="game-invite__join"
        onClick={(event) => {
          event.stopPropagation();
          // Whoever was invited takes the seat; the host is in the game already.
          navigate(path, isMine ? undefined : { state: { acceptInvite: {} } });
        }}
      >
        {isMine ? "Open" : "Join"}
      </button>
    </div>
  );
};

export default GameInviteCard;
