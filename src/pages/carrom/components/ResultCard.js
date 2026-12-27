import React from "react";
import Confetti from "../../chess/components/Confetti";
import Dialog from "../../chess/components/Dialog";
import { Avatar, shortName } from "../../chess/components/PlayerBar";
import { PieceArt } from "./PieceArt";

/** How the game ended, and what to do next. `outcome`: 'won' | 'lost' | 'drawn'. */
const ResultCard = ({ title, text, outcome, color, players, score, rematch, busy, onRematch, onNewGame, onShare, onClose }) => (
  <Dialog
    title={title}
    text={text}
    onClose={onClose}
    className={`chess-result is-${outcome}`}
    testId="carrom-result"
    behind={outcome === "won" && <Confetti />}
    art={
      <div className="chess-result__art carrom-result__art" aria-hidden="true">
        <span className="chess-result__glow" />
        <span className="carrom-result__piece is-left">
          <PieceArt kind={color === "b" ? "w" : "b"} />
        </span>
        <span className="carrom-result__piece is-right">
          <PieceArt kind="q" />
        </span>
        <span className="carrom-result__piece is-front">
          <PieceArt kind={color || "s"} />
        </span>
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
            See the board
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
      </span>
      <span className="chess-result__side">
        <Avatar player={players[1]} />
        <span>{shortName(players[1])}</span>
      </span>
    </div>
  </Dialog>
);

export default ResultCard;
