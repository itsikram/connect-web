import React, { useEffect, useRef, useState } from "react";
import { roomPath, shareText, spacedCode } from "./roomCode";
import "./GameRoom.css";

const MIN = 4;
const MAX = 32;

/** In the waiting room: the ID to join by, and for the host an optional password. */
const RoomPanel = ({ room, name, setPassword }) => {
  const [copied, setCopied] = useState(false);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!room?.code) return null;
  const { code, locked, isHost, game, gameId, password: kept } = room;

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch (_e) {
      setProblem("Couldn't copy. Type the ID instead.");
    }
  };

  const share = async () => {
    const text = shareText({ name, code, locked });
    const url = `${window.location.origin}${roomPath(game, gameId)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${name} on Connect`, text, url });
        return;
      }
    } catch (error) {
      if (error?.name === "AbortError") return;
    }
    copy(`${text}\n${url}`);
  };

  const save = async (password) => {
    if (saving) return;
    setSaving(true);
    setProblem("");
    const result = await setPassword(password);
    setSaving(false);
    if (!result?.ok) {
      setProblem(result?.message || "Couldn't save the password. Try again.");
      return;
    }
    setTyped("");
  };

  const onSubmit = (event) => {
    event.preventDefault();
    const password = typed.trim();
    if (password.length < MIN) setProblem(`Use at least ${MIN} characters.`);
    else save(password);
  };

  return (
    <section className="room-panel" aria-label="Room" data-testid="room-panel">
      <div className="room-panel__row">
        <button type="button" className="room-panel__code" onClick={() => copy(code)} aria-label={`Copy room ID ${spacedCode(code)}`}>
          <small>Room ID</small>
          <strong data-testid="room-code">{spacedCode(code)}</strong>
        </button>
        <button type="button" className="room-btn" onClick={() => copy(code)}>
          <i className={`fas ${copied ? "fa-check" : "fa-copy"}`} aria-hidden="true" />
          <span role="status">{copied ? "Copied" : "Copy"}</span>
        </button>
        <button type="button" className="room-btn" onClick={share}>
          <i className="fas fa-share-alt" aria-hidden="true" />
          Share
        </button>
      </div>

      {isHost && !locked && (
        <form className="room-panel__row" onSubmit={onSubmit}>
          <input
            className="room-field"
            value={typed}
            maxLength={MAX}
            onChange={(event) => {
              setTyped(event.target.value);
              setProblem("");
            }}
            placeholder="Password (optional)"
            aria-label="Room password, optional"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck="false"
          />
          <button type="submit" className="room-btn" disabled={saving || !typed.trim()}>
            Set
          </button>
        </form>
      )}
      {locked && (
        <div className="room-panel__row room-panel__locked" data-testid="room-locked">
          <i className="fas fa-lock" aria-hidden="true" />
          <span>{isHost && kept ? <>Password: <b>{kept}</b></> : "This room has a password"}</span>
          {isHost && (
            <button type="button" className="room-btn" onClick={() => save("")} disabled={saving}>
              Remove
            </button>
          )}
        </div>
      )}
      {problem && (
        <p className="room-problem" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
};

export default RoomPanel;
