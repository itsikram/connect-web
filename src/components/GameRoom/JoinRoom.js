import React, { useEffect, useId, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import RoomEntry from "./RoomEntry";
import { roomPath } from "./roomCode";
import "./GameRoom.css";

const Card = ({ title, text, children, dialog, testId }) => {
  const id = useId();
  return (
    <div
      className="room-card"
      role={dialog ? "dialog" : undefined}
      aria-modal={dialog || undefined}
      aria-labelledby={id}
      data-testid={testId}
      onClick={(event) => event.stopPropagation()}
    >
      <span className="room-card__icon" aria-hidden="true">
        <i className={`fas ${dialog ? "fa-key" : "fa-lock"}`} />
      </span>
      <h2 id={id}>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  );
};

/** `?room` in the address of a game's menu opens the dialog, `?room=12345678` with the ID filled in. */
export const useRoomInAddress = () => {
  const { search } = useLocation();
  return new URLSearchParams(search).get("room");
};

/** The dialog of a game's menu: somebody gave me a room ID. */
export const JoinRoomDialog = ({ request, connected, code, onClose }) => {
  const navigate = useNavigate();
  const boxRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = [...(boxRef.current?.querySelectorAll("button:not(:disabled), input") || [])];
      const [first, last] = [items[0], items[items.length - 1]];
      const at = document.activeElement;
      const next = event.shiftKey ? at === first && last : at === last && first;
      if (!next) return;
      event.preventDefault();
      next.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div className="room-backdrop" role="presentation" ref={boxRef} onClick={onClose}>
      <Card dialog title="Join with room ID" text="Ask the host for the ID on their screen." testId="join-room">
        <RoomEntry
          request={request}
          connected={connected}
          code={code}
          onCancel={onClose}
          onEntered={(game, gameId) => {
            const path = roomPath(game, gameId);
            if (path) navigate(path);
            else onClose();
          }}
        />
      </Card>
    </div>
  );
};

/** Instead of a game that was opened by its link: the host set a password. */
export const LockedRoom = ({ request, connected, game, gameId, onEntered, onBack }) => (
  <main className="room-locked">
    <Card title="This room has a password" text="Ask the host for it to join the game." testId="room-needs-password">
      <RoomEntry
        request={request}
        connected={connected}
        target={{ game, gameId }}
        onCancel={onBack}
        cancelLabel="Back"
        onEntered={onEntered}
      />
    </Card>
  </main>
);

/** The way in, on a game's menu. */
export const JoinRoomButton = ({ onClick }) => (
  <button type="button" className="room-join" onClick={onClick} data-testid="join-room-button">
    <i className="fas fa-key" aria-hidden="true" />
    <span>
      <strong>Join with room ID</strong>
      <small>Type the ID a friend gave you</small>
    </span>
    <i className="fas fa-chevron-right" aria-hidden="true" />
  </button>
);
