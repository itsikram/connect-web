import React, { useEffect, useRef, useState } from "react";
import { codeDigits, isWholeCode, spacedCode } from "./roomCode";
import "./GameRoom.css";

/**
 * Takes a seat in somebody's game: with the room ID, or, when `target` says
 * which game, with only the password. Any game's ID works in any game's menu.
 *
 * onEntered(game, gameId): the seat is taken.
 */
const RoomEntry = ({ request, target = null, code: given = "", connected = true, onEntered, onCancel, cancelLabel = "Cancel" }) => {
  const [code, setCode] = useState(codeDigits(given));
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState(null); // { error, message }
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef(null);
  const firstRef = useRef(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    firstRef.current?.focus({ preventScroll: true });
    return () => {
      alive.current = false;
    };
  }, []);

  const wantsPassword = problem?.error === "password" || problem?.error === "wrong_password";
  const ready = connected && !busy && (target ? password.trim() : isWholeCode(code));

  const submit = async (event) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setProblem(null);
    const typed = password.trim();
    const result = await request("room:enter", { ...(target || { code }), ...(typed ? { password: typed } : {}) });
    if (!alive.current) return;
    setBusy(false);
    if (result?.ok) {
      onEntered(result.game, result.gameId);
      return;
    }
    setProblem({ error: result?.error, message: result?.message || "Couldn't join. Try again." });
    if (result?.error === "password" || result?.error === "wrong_password") {
      passwordRef.current?.focus();
      passwordRef.current?.select();
    }
  };

  return (
    <form className="room-entry" onSubmit={submit} data-testid="room-entry">
      {!target && (
        <label>
          <span>Room ID</span>
          <input
            ref={firstRef}
            className="room-field room-field--code"
            value={spacedCode(code)}
            onChange={(event) => {
              setCode(codeDigits(event.target.value));
              setProblem(null);
            }}
            placeholder="1234 5678"
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={problem?.error === "not_found" || undefined}
          />
        </label>
      )}
      <label>
        <span>{target || wantsPassword ? "Password" : "Password (if it has one)"}</span>
        <input
          ref={(node) => {
            passwordRef.current = node;
            if (target) firstRef.current = node;
          }}
          className="room-field"
          value={password}
          maxLength={32}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck="false"
          aria-invalid={wantsPassword || undefined}
        />
      </label>
      <p className="room-problem" role="alert">
        {problem?.message || (connected ? "" : "Connecting to the game server…")}
      </p>
      <div className="room-entry__actions">
        <button type="button" className="room-btn" onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="submit" className="room-btn room-btn--main" disabled={!ready}>
          {busy ? "Joining…" : "Join game"}
        </button>
      </div>
    </form>
  );
};

export default RoomEntry;
