import React from "react";
import { pointsText } from "../lib/words";
import { Avatar, Button, Confetti, Dialog, shortName } from "./parts";

/** How the game ended: the table of points, and what to do next. */
const ResultCard = ({ game, title, text, outcome, players, result, rematch, busy, onRematch, onNewGame, onShare, onClose }) => {
  const scores = result?.scores || [];
  const winners = result?.winners || (result?.winner === null || result?.winner === undefined ? [] : [result.winner]);
  const ranked = players.slice().sort((a, b) => (scores[b.seat] || 0) - (scores[a.seat] || 0) || a.seat - b.seat);
  return (
    <Dialog
      title={title}
      text={text}
      onClose={onClose}
      className={`parlor-result is-${outcome}`}
      testId={`${game.key}-result`}
      behind={outcome === "won" && <Confetti />}
      art={
        <span className="parlor-result__cup" aria-hidden="true">
          <i className={`fas ${outcome === "won" ? "fa-trophy" : "fa-flag"}`} />
        </span>
      }
      actions={
        <>
          {rematch && (
            <Button tone="main" wide onClick={onRematch} disabled={busy || rematch.waiting}>
              {rematch.label}
            </Button>
          )}
          <div className="parlor-pair">
            <Button onClick={onClose}>See the table</Button>
            {onShare ? <Button onClick={onShare}>Share win</Button> : <Button onClick={onNewGame}>Back</Button>}
          </div>
          {onShare && (
            <Button tone="quiet" wide onClick={onNewGame}>
              Back to games
            </Button>
          )}
        </>
      }
    >
      <ol className="parlor-result__list">
        {ranked.map((p) => (
          <li key={p.seat} className={winners.includes(p.seat) ? "is-winner" : ""}>
            <Avatar player={p} size="sm" />
            <span>{shortName(p)}</span>
            {game.key !== "pool" && <strong>{pointsText(game.key, scores[p.seat] || 0)}</strong>}
          </li>
        ))}
      </ol>
    </Dialog>
  );
};

export default ResultCard;
