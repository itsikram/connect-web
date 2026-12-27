import React from "react";
import { Avatar } from "../../chess/components/PlayerBar";
import { PieceArt } from "./PieceArt";

/** A whole page with one message: opening, or gone. */
export const Message = ({ title, text, action, onAction, testId, busy }) => (
  <main className="chess-message" data-testid={testId}>
    <span className={`carrom-message__art ${busy ? "is-busy" : ""}`} aria-hidden="true">
      {["w", "q", "b"].map((kind) => (
        <PieceArt key={kind} kind={kind} />
      ))}
    </span>
    <h2 className="chess-message__title" role={busy ? "status" : undefined}>
      {title}
    </h2>
    {text && <p className="chess-message__text">{text}</p>}
    <button type="button" className={`chess-btn ${busy ? "" : "chess-btn--main"}`} onClick={onAction}>
      {action}
    </button>
  </main>
);

/** Before the game: waiting for the other player. */
export const LobbyCover = ({ other, isHost, copied, busy, onShare, onInvite, onComputer, onCancel }) => {
  const invited = other?.invited;
  return (
    <div className="chess-cover">
      <div className="chess-cover__card" data-testid="carrom-lobby">
        <span className="chess-pulse">
          <Avatar player={invited ? { name: invited.name, avatar: invited.avatar } : other} size="lg" />
        </span>
        <h2>{invited ? `Waiting for ${invited.name}` : "Waiting for a player"}</h2>
        <p>{invited ? "They get a notification. The game starts when they join." : "Send the link. The game starts when someone joins."}</p>
        <div className="chess-cover__actions">
          <button type="button" className="chess-btn chess-btn--main" onClick={onShare}>
            {copied ? "Link copied" : invited ? "Share link" : "Share the link"}
          </button>
          {isHost && (
            <button type="button" className="chess-btn" onClick={onInvite}>
              {invited ? "Change player" : "Invite a connect"}
            </button>
          )}
          {isHost && (
            <button type="button" className="chess-btn" disabled={busy} onClick={onComputer}>
              Play computer
            </button>
          )}
          <button type="button" className="chess-btn chess-btn--quiet" onClick={onCancel} disabled={busy}>
            Cancel game
          </button>
        </div>
      </div>
    </div>
  );
};

export const PausedCover = ({ by, canResume, busy, onResume, onExit }) => (
  <div className="chess-cover" data-testid="carrom-paused">
    <div className="chess-cover__card">
      <span className="chess-cover__icon">
        <i className="fas fa-pause" aria-hidden="true" />
      </span>
      <h2>Paused</h2>
      <p>{by ? `${by} paused the game.` : "The game is saved. Pick it up whenever you like."}</p>
      {canResume && (
        <div className="chess-cover__actions">
          <button type="button" className="chess-btn chess-btn--main" disabled={busy} onClick={onResume}>
            Resume
          </button>
          <button type="button" className="chess-btn" onClick={onExit}>
            Save and exit
          </button>
        </div>
      )}
    </div>
  </div>
);

export const OfflineCover = ({ slow, onRetry }) => (
  <div className="chess-cover" role="status" data-testid="carrom-reconnecting">
    <div className="chess-cover__card">
      <span className="chess-spinner" aria-hidden="true" />
      <h2>{slow ? "Slow connection" : "Reconnecting…"}</h2>
      <p>Your game is safe and goes on from here.</p>
      <div className="chess-cover__actions">
        <button type="button" className="chess-btn" onClick={onRetry}>
          Try now
        </button>
      </div>
    </div>
  </div>
);
