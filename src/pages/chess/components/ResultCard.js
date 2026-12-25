import React from "react";
import Confetti from "./Confetti";
import Dialog from "./Dialog";
import { PieceArt } from "./Piece";
import { Avatar, shortName } from "./PlayerBar";

/** How the game ended, and what to do next. */
const ResultCard = ({ title, reason, outcome, winner, players, score, rematch, busy, onRematch, onNewGame, onShare, onClose }) => (
  <Dialog
    title={title}
    text={reason}
    onClose={onClose}
    className={`chess-result is-${outcome}`}
    testId="chess-result"
    behind={outcome === "won" && <Confetti />}
    art={
      <div className="chess-result__art" aria-hidden="true">
        <span className="chess-result__glow" />
        {winner ? (
          <span className="chess-result__king">
            <PieceArt type="k" color={winner} />
          </span>
        ) : (
          <span className="chess-result__kings">
            <PieceArt type="k" color="w" />
            <PieceArt type="k" color="b" />
          </span>
        )}
      </div>
    }
    actions={
      <>
        {rematch && (
          <button type="button" className="chess-btn chess-btn--main chess-btn--wide" onClick={onRematch} disabled={busy || rematch.waiting}>
            {rematch.label}
          </button>
        )}
        <div className="chess-result__row">
          <button type="button" className="chess-btn" onClick={onClose}>
            Look at the board
          </button>
          {onShare ? (
            <button type="button" className="chess-btn" onClick={onShare}>
              Share win
            </button>
          ) : (
            <button type="button" className="chess-btn" onClick={onNewGame}>
              New game
            </button>
          )}
        </div>
      </>
    }
  >
    <div className="chess-result__score">
      <span className="chess-result__side">
        <Avatar player={players[0]} />
        <span>{shortName(players[0])}</span>
      </span>
      <span className="chess-result__points">
        {score.wins[0]} <span>–</span> {score.wins[1]}
        {score.draws > 0 && <small>{score.draws === 1 ? "1 draw" : `${score.draws} draws`}</small>}
      </span>
      <span className="chess-result__side">
        <Avatar player={players[1]} />
        <span>{shortName(players[1])}</span>
      </span>
    </div>
  </Dialog>
);

export default ResultCard;
