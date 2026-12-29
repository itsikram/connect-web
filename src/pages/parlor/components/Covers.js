import React from "react";
import { firstName } from "../lib/words";
import { Avatar, Button, shortName } from "./parts";

/** A whole page with one message: opening, or gone. */
export const Message = ({ title, text, action, onAction, testId, busy }) => (
  <main className="parlor-message" data-testid={testId}>
    {busy && <span className="parlor-spinner" aria-hidden="true" />}
    <h2 role={busy ? "status" : undefined}>{title}</h2>
    {text && <p>{text}</p>}
    <Button tone={busy ? undefined : "main"} onClick={onAction}>
      {action}
    </Button>
  </main>
);

const Cover = ({ testId, children, className = "", role }) => (
  <div className={`parlor-cover ${className}`} data-testid={testId} role={role}>
    <div className="parlor-cover__card">{children}</div>
  </div>
);

/** The waiting room: who sits where, and what the host can do about empty seats. */
export const LobbyCover = ({ game, players, isHost, copied, busy, room, onShare, onInvite, onComputer, onCancel }) => (
  <Cover testId={`${game.key}-lobby`}>
    <h2>Waiting for players</h2>
    <ul className="parlor-seats">
      {players.map((p) => {
        const invited = p.invited;
        const free = p.kind === "open";
        return (
          <li key={p.seat} className={free ? "is-free" : ""}>
            <Avatar player={invited ? { name: invited.name, avatar: invited.avatar } : p} size="sm" />
            <span>{free ? (invited ? invited.name : "Free seat") : shortName(p)}</span>
            {free && invited && <em>Invited</em>}
            {free && isHost && (
              <button type="button" onClick={() => onInvite(p.seat)}>
                {invited ? "Change" : "Invite"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
    {room}
    <div className="parlor-cover__actions">
      <Button onClick={onShare}>
        {copied ? "Link copied" : "Share link"}
      </Button>
      {isHost && (
        <Button disabled={busy} onClick={onComputer}>
          Fill with computer
        </Button>
      )}
      <Button tone="quiet" disabled={busy} onClick={onCancel}>
        {isHost ? "Cancel game" : "Leave"}
      </Button>
    </div>
  </Cover>
);

export const PausedCover = ({ game, by, busy, onResume, onExit }) => (
  <Cover testId={`${game.key}-paused`}>
    <span className="parlor-cover__icon" aria-hidden="true">
      <i className="fas fa-pause" />
    </span>
    <h2>Paused</h2>
    <p>{by ? `${firstName(by)} paused the game.` : "The game is saved. Pick it up whenever you like."}</p>
    <div className="parlor-cover__actions">
      <Button tone="main" disabled={busy} onClick={onResume}>
        Resume
      </Button>
      <Button onClick={onExit}>Save and exit</Button>
    </div>
  </Cover>
);

export const OfflineCover = ({ game, slow, onRetry }) => (
  <Cover testId={`${game.key}-reconnecting`} role="status">
    <span className="parlor-spinner" aria-hidden="true" />
    <h2>{slow ? "Slow connection" : "Connection lost. Rejoining…"}</h2>
    <p>Your game is safe and goes on from here.</p>
    <Button onClick={onRetry}>Try now</Button>
  </Cover>
);
