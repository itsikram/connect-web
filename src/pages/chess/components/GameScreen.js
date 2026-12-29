import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { openCreatePost } from "../../../utils/openComposer";
import { resumeAudioFromGesture } from "../../../utils/audioUnlock";
import {
  clearActiveChessGameId,
  markChessInviteHandled,
  resolveChessInviteNotifications,
  setActiveChessGameId,
} from "../../../utils/chessInviteUtils";
import { LockedRoom, RoomPanel, useGameRoom } from "../../../components/GameRoom";
import { useConnectionHealth } from "../../ludo/hooks/useConnectionHealth";
import { useBoardRoom } from "../../ludo/hooks/useBoardRoom";
import { useConnectSearch } from "../../ludo/hooks/useConnectSearch";
import { useLudoVoice } from "../../ludo/hooks/useLudoVoice";
import { useBoardEffects } from "../hooks/useBoardEffects";
import { useChessGame } from "../hooks/useChessGame";
import { useComputerPlayer } from "../hooks/useComputerPlayer";
import { capturedFrom, resultText } from "../lib/boardFeed";
import Board from "./Board";
import ConnectPicker from "./ConnectPicker";
import Dialog from "./Dialog";
import Header from "./Header";
import { chessPath } from "./MenuScreen";
import MoveList from "./MoveList";
import PlayerBar, { Avatar, LEVEL_NAMES, shortName } from "./PlayerBar";
import ResultCard from "./ResultCard";
import SeatEditor from "./SeatEditor";

const TURN_KEY = "chess_turn_board"; // "0" when the board should stay still in pass & play
const TURN_AFTER_MS = 650;
const RESULT_AFTER_MS = 1100;
const RESULT_AFTER_FALL_MS = 2100; // the beaten king goes down first
const OFFER_TEXT = {
  draw: (name) => `${name} offers a draw`,
  takeback: (name) => `${name} wants to take back a move`,
  rematch: (name) => `${name} wants a rematch`,
};
const ASKED_TEXT = { draw: "Draw offered", takeback: "Asked to take back your move", rematch: "Asked for a rematch" };
const ANSWER_TEXT = {
  draw_declined: "They want to play on.",
  takeback_declined: "They didn't allow the take back.",
  rematch_declined: "They don't want a rematch now.",
};
const GONE = {
  not_found: ["Game not found", "It was finished or deleted, or the link is wrong."],
  replaced: ["The computer plays for you now", "You were away and the other player went on without you."],
  host_left: ["This game was deleted", "The player who started it removed it."],
  default: ["This game has ended", "It isn't available any more."],
};

const Message = ({ title, text, action, onAction, testId, busy }) => (
  <main className="chess-message" data-testid={testId}>
    <span className={`chess-message__board ${busy ? "is-busy" : ""}`} aria-hidden="true">
      {Array.from({ length: 16 }, (_, i) => (
        <span key={i} style={{ animationDelay: `${((i % 4) + Math.floor(i / 4)) * 90}ms` }} />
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

const Tool = ({ icon, label, onClick, disabled, danger }) => (
  <button type="button" className={`chess-tool ${danger ? "is-danger" : ""}`} onClick={onClick} disabled={disabled}>
    <i className={`fas ${icon}`} aria-hidden="true" />
    <span>{label}</span>
  </button>
);

/** One game: the board, both players, the moves, and everything around it. */
const GameScreen = ({ conn, gameId, me, myProfile, sound, invites, notice, setNotice }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { effects, shaking, onMoveEvent, onEnd, later } = useBoardEffects(sound.play);
  const boardRoom = useBoardRoom(".chess-frame", { max: 760 });
  const [removed, setRemoved] = useState(null);
  const [flipped, setFlipped] = useState(false); // against the usual side
  const [turnBoard, setTurnBoard] = useState(() => {
    try {
      return localStorage.getItem(TURN_KEY) !== "0";
    } catch (_e) {
      return true;
    }
  });
  const [facing, setFacing] = useState(null); // pass & play: the side the board is turned to
  const [showResult, setShowResult] = useState(false);
  const [ask, setAsk] = useState(null); // "resign" | "restart" | "leave" | "draw"
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [copied, setCopied] = useState(false);
  const leavingRef = useRef(false);
  const autoAcceptRef = useRef(false);
  const [acceptFailed, setAcceptFailed] = useState(false);
  const live = useRef({});

  const { snapshot, joinInfo, actions } = useChessGame({
    socket: conn.socket,
    connected: conn.connected,
    request: conn.request,
    gameId,
    onEvent: (kind, detail) => {
      if (live.current.gone) return; // the game goes on without this player, or not at all
      if (kind === "end") {
        onEnd(detail, live.current.outcomeOf?.(detail));
        later(detail?.winner ? RESULT_AFTER_FALL_MS : RESULT_AFTER_MS, () => setShowResult(true));
        return;
      }
      if (kind === "start") setShowResult(false);
      if (kind === "offer" && detail.seat === live.current.mySeat) return;
      onMoveEvent(kind, detail);
    },
    onRemoved: (reason) => {
      if (!leavingRef.current) setRemoved(reason);
    },
  });

  const { state, review } = snapshot;
  const gone = Boolean(removed) || joinInfo.status === "not_found";
  const players = state?.players || [];
  const mySeat = players.findIndex((p) => p.kind === "human" && String(p.profileId) === String(me));
  const isMember = mySeat >= 0;
  const isHost = Boolean(state && String(state.hostId) === String(me));
  const mode = state?.mode;
  const lobby = state?.status === "lobby";
  const playing = state?.status === "playing";
  const ended = state?.status === "ended";
  const paused = Boolean(state?.paused);
  const other = players[mySeat === 1 ? 0 : 1];
  const withPerson = isMember && other?.kind === "human";
  const myColor = isMember ? players[mySeat].color : "w";

  const outcomeOf = (result) => {
    if (!result?.winner) return "drawn";
    if (mode === "local" || !isMember) return "won";
    return result.winner === myColor ? "won" : "lost";
  };
  live.current = { gone, outcomeOf, mySeat };

  const health = useConnectionHealth(Boolean(gameId), conn.connected, conn.socketRef, isMember && !gone ? gameId : null, "chess:ping");
  const ready = health === "ok" && conn.connected;

  const turnSeat = state?.turnSeat ?? 0;
  const iMoveNow = isMember && (turnSeat === mySeat || (mode === "local" && isHost));
  const movable = playing && !paused && ready && review == null && !snapshot.sending && iMoveNow ? state.turn : null;

  const computerThinks = useComputerPlayer({ state, active: isHost && ready && !gone && !snapshot.sending, play: actions.move });

  const voice = useLudoVoice({
    enabled: Boolean(state && withPerson && !ended && !gone && me),
    gameId,
    profileId: me,
    channelPrefix: "chess",
    startMuted: true,
  });
  const search = useConnectSearch(me, inviting);

  // Pass & play: the board turns to whoever moves next, once the piece landed.
  const turnsAround = mode === "local" && isMember && turnBoard;
  useEffect(() => {
    if (!turnsAround || !playing) return undefined;
    const timer = setTimeout(() => setFacing(state.turn), facing === null ? 0 : TURN_AFTER_MS);
    return () => clearTimeout(timer);
  }, [turnsAround, playing, state?.turn, facing]);
  const bottom = (turnsAround && facing) || myColor;
  const isFlipped = (bottom === "b") !== flipped;

  // A game that was already over when it was opened shows its result at once.
  const openedRef = useRef(false);
  useEffect(() => {
    if (!state || openedRef.current) return;
    openedRef.current = true;
    if (state.status === "ended") setShowResult(true);
  }, [state]);

  // While this game is open, invitations to it are answered here.
  useEffect(() => {
    if (!isMember) return undefined;
    setActiveChessGameId(gameId);
    return () => clearActiveChessGameId();
  }, [isMember, gameId]);

  const report = useCallback(
    (result) => {
      if (result && !result.ok && !["stale", "illegal_move", "paused"].includes(result.error)) {
        setNotice(result.message || "Something went wrong.");
      }
      return result;
    },
    [setNotice],
  );

  const run = async (action) => {
    setBusy(true);
    const result = report(await action());
    setBusy(false);
    return result;
  };

  // Tell this player what the other one answered.
  const lastAction = state?.lastAction;
  const toldRef = useRef(null);
  useEffect(() => {
    if (!lastAction) return;
    const first = toldRef.current === null;
    if (toldRef.current === lastAction.id) return;
    toldRef.current = lastAction.id;
    if (first) return;
    if (ANSWER_TEXT[lastAction.type] && lastAction.seat !== mySeat && isMember) setNotice(ANSWER_TEXT[lastAction.type]);
    if (lastAction.type === "left" && lastAction.seat !== mySeat) setNotice("The other player has left.");
    if (lastAction.type === "declined" && isHost) setNotice("Your invitation was declined.");
  }, [lastAction, mySeat, isMember, isHost, setNotice]);

  // Opened from an invitation (toast, bell or link): take the seat.
  const acceptInvite = location.state?.acceptInvite;
  useEffect(() => {
    if (!acceptInvite || autoAcceptRef.current || joinInfo.status !== "ready" || !state) return;
    autoAcceptRef.current = true;
    if (isMember) return;
    if (!joinInfo.canJoin) {
      setNotice(lobby ? "This seat is kept for someone else." : "This game has already started. You can watch it.");
      return;
    }
    markChessInviteHandled(gameId, joinInfo.invite?.from || state.hostId);
    resolveChessInviteNotifications(gameId, state.hostId);
    actions.accept().then((result) => setAcceptFailed(!report(result)?.ok));
  }, [acceptInvite, joinInfo, state, isMember, lobby, gameId, actions, report, setNotice]);

  const toMenu = useCallback(() => navigate("/chess-game"), [navigate]);
  const { room, setPassword } = useGameRoom({ request: conn.request, game: "chess", gameId, open: lobby && isMember && conn.connected });

  const move = async (step) => {
    resumeAudioFromGesture();
    setNotice("");
    report(await actions.move(step));
  };

  // Arrow keys walk through the moves, F turns the board.
  useEffect(() => {
    const onKey = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target?.closest?.("input, textarea, [contenteditable], [role=dialog]")) return;
      const at = snapshot.ply;
      if (event.key === "ArrowLeft") actions.lookAt(at - 1);
      else if (event.key === "ArrowRight") actions.lookAt(at + 1);
      else if (event.key === "ArrowUp") actions.lookAt(0);
      else if (event.key === "ArrowDown") actions.lookAt(null);
      else if (event.key.toLowerCase() === "f") setFlipped((v) => !v);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions, snapshot.ply]);

  const shareLink = async () => {
    const url = `${window.location.origin}${chessPath(gameId)}`;
    try {
      if (navigator.share && window.matchMedia?.("(pointer: coarse)")?.matches) {
        await navigator.share({ title: "Chess on Connect", text: "Play chess with me", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      later(2000, () => setCopied(false));
    } catch (error) {
      if (error?.name !== "AbortError") setNotice("Couldn't copy the link.");
    }
  };

  const leave = async () => {
    setAsk(null);
    leavingRef.current = true;
    const result = await run(actions.leave);
    if (result?.ok || result?.error === "not_found") toMenu();
    else leavingRef.current = false;
  };

  const tray = useMemo(() => capturedFrom(snapshot.fen), [snapshot.fen]);

  // ------------------------------------------------------------- screens

  if (gone) {
    const [title, text] = GONE[removed || "not_found"] || GONE.default;
    return (
      <>
        <Header title="Chess" onBack={toMenu} backLabel="Back to chess" />
        <Message title={title} text={text} action="Back to chess" onAction={toMenu} testId="chess-gone" />
      </>
    );
  }
  if (joinInfo.status === "password") {
    return (
      <>
        <Header title="Chess" onBack={toMenu} backLabel="Back to chess" />
        <LockedRoom request={conn.request} connected={conn.connected} game="chess" gameId={gameId} onEntered={actions.join} onBack={toMenu} />
      </>
    );
  }
  if (!state) {
    const failed = joinInfo.status === "error";
    return (
      <>
        <Header title="Chess" onBack={toMenu} backLabel="Back to chess" live="wait" />
        <Message
          busy
          title={failed ? "Still trying to open the game…" : "Opening the game…"}
          text={failed ? joinInfo.message : ""}
          action="Back to chess"
          onAction={toMenu}
        />
      </>
    );
  }

  const statusOf = (player) => {
    if (!player) return "";
    if (player.kind === "open") return player.invited ? "Invited" : "Waiting for a player";
    if (ended) {
      if (!state.result?.winner) return "Draw";
      return state.result.winner === player.color ? "Winner" : player.colorName;
    }
    if (player.isOffline) return "Away";
    if (paused) return "Paused";
    if (lobby || state.turnSeat !== player.seat) return player.colorName;
    const inCheck = state.check ? " · check" : "";
    if (player.kind === "bot") return "Thinking";
    if (player.seat === mySeat) return `Your turn${inCheck}`;
    return mode === "local" ? `To move${inCheck}` : "Thinking";
  };

  const barFor = (color) => {
    const player = players.find((p) => p.color === color);
    if (!player) return <PlayerBar />;
    const active = playing && !paused && state.turnSeat === player.seat;
    return (
      <PlayerBar
        player={player}
        status={statusOf(player)}
        active={active}
        thinking={active && player.seat !== mySeat && mode !== "local" && !player.isOffline}
        speaking={voice.isSpeakingUid(player.profileId)}
        tray={tray[color]}
        showScore={state.round > 1 || state.score.wins[0] + state.score.wins[1] + state.score.draws > 0}
        score={state.score.wins[player.seat] + state.score.draws / 2}
        onEdit={isHost && (player.kind === "bot" || player.kind === "local") ? () => setEditing(player.seat) : undefined}
      />
    );
  };

  const offers = [
    ["draw", state.drawOffer],
    ["takeback", state.takeback],
    ["rematch", state.rematch],
  ].filter(([, offer]) => offer);
  const theirOffer = isMember && offers.find(([, offer]) => offer.seat !== mySeat);
  const myOffer = isMember && offers.find(([, offer]) => offer.seat === mySeat);

  const modeText = mode === "computer" ? `Computer · ${LEVEL_NAMES[other?.level] || "Medium"}` : mode === "local" ? "Pass & play" : "Online";
  const names = Object.fromEntries(players.map((p) => [p.color, withPerson && p.seat === mySeat ? "You" : shortName(p)]));
  const subtitle = ended
    ? resultText(state.result, names)
    : lobby
      ? "Waiting for a player"
      : `${state.round > 1 ? `Game ${state.round}` : modeText} · move ${Math.floor(state.ply / 2) + 1}`;

  const rematchButton = !isMember
    ? null
    : withPerson
      ? { label: state.rematch?.seat === mySeat ? "Waiting for their answer…" : theirOffer?.[0] === "rematch" ? "Accept rematch" : "Rematch", waiting: state.rematch?.seat === mySeat }
      : { label: "Play again" };
  const outcome = ended ? outcomeOf(state.result) : null;
  const winnerSeat = players.find((p) => p.color === state.result?.winner);
  const resultTitle = !ended
    ? ""
    : outcome === "drawn"
      ? state.result?.reason === "aborted"
        ? "Game called off"
        : "It's a draw"
      : mode === "local" || !isMember
        ? `${shortName(winnerSeat)} wins!`
        : outcome === "won"
          ? "You win!"
          : "You lost";
  const canUndo = playing && !paused && ready && isMember && state.ply > 0;
  // Read from the game as it is now: somebody else may have taken the seat.
  const seatFree = lobby && players.some((p) => p.kind === "open" && (!p.invited || String(p.invited.profileId) === String(me)));
  const showJoin = !isMember && joinInfo.status === "ready" && seatFree && (!acceptInvite || acceptFailed);
  const peerAway = withPerson && playing && other.isOffline;

  const banner = theirOffer ? (
    <div className="chess-banner is-ask" role="alert" data-testid="chess-offer">
      <p>{OFFER_TEXT[theirOffer[0]](shortName(other))}</p>
      <button type="button" className="chess-btn chess-btn--small" disabled={busy} onClick={() => run(() => actions.answer(theirOffer[0], false))}>
        Decline
      </button>
      <button
        type="button"
        className="chess-btn chess-btn--small chess-btn--main"
        disabled={busy}
        onClick={() => run(() => actions.answer(theirOffer[0], true))}
      >
        Accept
      </button>
    </div>
  ) : peerAway ? (
    <div className="chess-banner is-wait" role="status" data-testid="chess-peer-away">
      <p>
        <strong>{shortName(other)}</strong> is away. The game is saved.
      </p>
      <button
        type="button"
        className="chess-btn chess-btn--small"
        disabled={busy}
        onClick={async () => {
          const result = await run(actions.reinvite);
          if (result?.ok) setNotice(result.sent ? "We let them know you're waiting." : "They're already back.");
        }}
      >
        Nudge
      </button>
      <button type="button" className="chess-btn chess-btn--small chess-btn--main" disabled={busy} onClick={() => run(() => actions.replaceWithComputer())}>
        Use computer
      </button>
    </div>
  ) : myOffer ? (
    <div className="chess-banner" role="status">
      <p>{ASKED_TEXT[myOffer[0]]}. Waiting for an answer…</p>
      <button type="button" className="chess-btn chess-btn--small" disabled={busy} onClick={() => run(() => actions.answer(myOffer[0], false))}>
        Cancel
      </button>
    </div>
  ) : review != null ? (
    <div className="chess-banner" role="status">
      <p>
        {review === 0 ? "The start of the game" : `After move ${review} of ${state.ply}`}
      </p>
      <button type="button" className="chess-btn chess-btn--small chess-btn--main" onClick={() => actions.lookAt(null)}>
        Back to now
      </button>
    </div>
  ) : !isMember ? (
    <div className="chess-banner" role="status">
      <p>You're watching this game.</p>
    </div>
  ) : null;

  const lastSan = state.moves[state.moves.length - 1];

  return (
    <>
      <Header
        title="Chess"
        subtitle={subtitle}
        live={ready ? "ok" : "wait"}
        onBack={toMenu}
        backLabel="Back to your games"
        buttons={[
          withPerson &&
            !ended && {
              icon: voice.micOn ? "fa-microphone" : "fa-microphone-slash",
              label: "Voice chat",
              hint: voice.voiceError || (voice.micOn ? "Turn your microphone off" : "Talk to the other player"),
              on: voice.micOn,
              disabled: voice.voiceConnecting,
              onClick: voice.toggleMic,
            },
          { icon: sound.enabled ? "fa-volume-up" : "fa-volume-mute", label: "Sound", on: sound.enabled, onClick: sound.toggle },
          { icon: "turn", label: "Turn the board", onClick: () => setFlipped((v) => !v) },
          isMember && playing && { icon: "fa-pause", label: "Pause", disabled: paused || !ready || busy, onClick: () => run(actions.pause) },
        ]}
      />

      <main
        className={`chess-game ${ended ? "is-over" : ""}`}
        ref={boardRoom.pageRef}
        style={boardRoom.size ? { "--board": `${boardRoom.size}px` } : undefined}
      >
        <div className="chess-table">
          {barFor(isFlipped ? "w" : "b")}
          <Board
            snapshot={snapshot}
            flipped={isFlipped}
            movable={movable}
            onMove={move}
            onRefuse={() => sound.play("error")}
            effects={effects}
            shaking={shaking}
            result={ended && review == null ? state.result : null}
          >
            {lobby && isMember && (
              <div className="chess-cover">
                <div className="chess-cover__card" data-testid="chess-lobby">
                  <span className="chess-pulse">
                    <Avatar player={other?.invited ? { name: other.invited.name, avatar: other.invited.avatar } : other} size="lg" />
                  </span>
                  <h2>{other?.invited ? `Waiting for ${other.invited.name}` : "Waiting for a player"}</h2>
                  <p>{other?.invited ? "They get a notification. The game starts when they join." : "Share the room ID. The game starts when someone joins."}</p>
                  <RoomPanel room={room} name="Chess" setPassword={setPassword} />
                  <div className="chess-cover__actions">
                    <button type="button" className="chess-btn" onClick={shareLink}>
                      {copied ? "Link copied" : "Share link"}
                    </button>
                    {isHost && (
                      <button type="button" className="chess-btn" onClick={() => setInviting(true)}>
                        {other?.invited ? "Change player" : "Invite a connect"}
                      </button>
                    )}
                    {isHost && (
                      <button type="button" className="chess-btn" disabled={busy} onClick={() => run(() => actions.start())}>
                        Play computer
                      </button>
                    )}
                    <button type="button" className="chess-btn chess-btn--quiet" onClick={leave} disabled={busy}>
                      Cancel game
                    </button>
                  </div>
                </div>
              </div>
            )}
            {paused && playing && (
              <div className="chess-cover" data-testid="chess-paused">
                <div className="chess-cover__card">
                  <span className="chess-cover__icon">
                    <i className="fas fa-pause" aria-hidden="true" />
                  </span>
                  <h2>Paused</h2>
                  <p>
                    {String(state.pausedBy?.profileId) === String(me) || !isMember
                      ? "The game is saved. Pick it up whenever you like."
                      : `${state.pausedBy?.name || "The other player"} paused the game.`}
                  </p>
                  {isMember && (
                    <div className="chess-cover__actions">
                      <button type="button" className="chess-btn chess-btn--main" disabled={busy} onClick={() => run(actions.resume)}>
                        Resume
                      </button>
                      <button type="button" className="chess-btn" onClick={toMenu}>
                        Save and exit
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
            {!ready && (
              <div className="chess-cover" role="status" data-testid="chess-reconnecting">
                <div className="chess-cover__card">
                  <span className="chess-spinner" aria-hidden="true" />
                  <h2>{health === "slow" ? "Slow connection" : "Reconnecting…"}</h2>
                  <p>Your game is safe and goes on from here.</p>
                  <div className="chess-cover__actions">
                    <button
                      type="button"
                      className="chess-btn"
                      onClick={() => {
                        conn.socket?.disconnect();
                        conn.socket?.connect();
                      }}
                    >
                      Try now
                    </button>
                  </div>
                </div>
              </div>
            )}
          </Board>
          {barFor(isFlipped ? "b" : "w")}
        </div>

        <aside className="chess-side">
          <div className="chess-side__banner">{banner}</div>
          {notice && (
            <p className="chess-notice" role="alert">
              {notice}
            </p>
          )}
          <MoveList moves={state.moves} shownPly={review} livePly={state.ply} onLook={actions.lookAt} />
          {isMember && !lobby && (
            <div className="chess-tools">
              {ended ? (
                <>
                  <Tool
                    icon="fa-redo"
                    label={withPerson ? "Rematch" : "Again"}
                    disabled={busy || !ready || rematchButton?.waiting}
                    onClick={() => run(actions.rematch)}
                  />
                  <Tool icon="fa-trophy" label="Result" onClick={() => setShowResult(true)} />
                  <Tool icon="fa-plus" label="New game" onClick={toMenu} />
                </>
              ) : (
                <>
                  <Tool icon="fa-undo" label="Undo" disabled={!canUndo || busy || Boolean(myOffer)} onClick={() => run(actions.undo)} />
                  {mode !== "computer" && (
                    <Tool
                      icon="fa-handshake"
                      label="Draw"
                      disabled={!playing || paused || !ready || busy || Boolean(myOffer)}
                      onClick={() => (mode === "local" ? setAsk("draw") : run(actions.draw))}
                    />
                  )}
                  {!withPerson && <Tool icon="fa-redo" label="Restart" disabled={!ready || busy} onClick={() => setAsk("restart")} />}
                  <Tool icon="fa-flag" label="Give up" danger disabled={!ready || busy} onClick={() => setAsk("resign")} />
                </>
              )}
            </div>
          )}
          {mode === "local" && isMember && playing && (
            <label className="chess-switch">
              <input
                type="checkbox"
                checked={turnBoard}
                onChange={(event) => {
                  const on = event.target.checked;
                  setTurnBoard(on);
                  setFacing(null);
                  try {
                    localStorage.setItem(TURN_KEY, on ? "1" : "0");
                  } catch (_e) {}
                }}
              />
              <span className="chess-switch__track" aria-hidden="true" />
              Turn the board to each player
            </label>
          )}
          <p className="chess-sr" aria-live="polite">
            {lastSan ? `${state.ply % 2 ? "White" : "Black"} played ${lastSan}. ` : ""}
            {playing ? (iMoveNow && mode !== "local" ? "Your turn." : `${state.turn === "w" ? "White" : "Black"} to move.`) : ""}
            {computerThinks ? "The computer is thinking." : ""}
          </p>
        </aside>
      </main>

      {showJoin && (
        <Dialog
          title={`Play ${shortName(players[0])}?`}
          text={`You play ${players.find((p) => p.kind === "open")?.color === "w" ? "White" : "Black"}. The game starts when you join.`}
          art={<Avatar player={players[0]} size="lg" />}
          testId="chess-join"
          onClose={toMenu}
          actions={
            <div className="chess-dialog__pair">
              <button
                type="button"
                className="chess-btn"
                onClick={async () => {
                  markChessInviteHandled(gameId, state.hostId);
                  resolveChessInviteNotifications(gameId, state.hostId);
                  await actions.decline();
                  toMenu();
                }}
              >
                Not now
              </button>
              <button
                type="button"
                className="chess-btn chess-btn--main"
                disabled={busy}
                onClick={() => {
                  markChessInviteHandled(gameId, state.hostId);
                  resolveChessInviteNotifications(gameId, state.hostId);
                  run(actions.accept);
                }}
              >
                Play
              </button>
            </div>
          }
        />
      )}

      {inviting && (
        <Dialog title="Invite a connect" onClose={() => setInviting(false)} className="chess-dialog--sheet">
          <ConnectPicker
            search={search}
            picked={other?.invited?.profileId}
            onPick={async (person) => {
              if (!person) return;
              setInviting(false);
              await run(() => actions.invite(String(person._id)));
            }}
          />
        </Dialog>
      )}

      {editing !== false && players[editing] && (
        <SeatEditor
          player={players[editing]}
          me={me}
          busy={busy}
          onClose={() => setEditing(false)}
          onSave={async (seat) => {
            const result = await run(() => actions.updateSeat(editing, seat));
            if (result?.ok) setEditing(false);
          }}
        />
      )}

      {ask && playing && (
        <Dialog
          title={{ resign: "Give up?", restart: "Start over?", draw: "End as a draw?" }[ask]}
          text={
            {
              resign:
                mode === "local"
                  ? `${state.turn === "w" ? "White" : "Black"} gives up and the other side wins.`
                  : `${shortName(other)} wins this game.`,
              restart: "The pieces go back to their first squares.",
              draw: "Do this only when both players agree.",
            }[ask]
          }
          onClose={() => setAsk(null)}
          testId={`chess-ask-${ask}`}
          actions={
            <>
              <div className="chess-dialog__pair">
                <button type="button" className="chess-btn" onClick={() => setAsk(null)}>
                  Play on
                </button>
                <button
                  type="button"
                  className={`chess-btn ${ask === "resign" ? "chess-btn--danger" : "chess-btn--main"}`}
                  onClick={() => {
                    setAsk(null);
                    run({ resign: actions.resign, restart: actions.restart, draw: actions.draw }[ask]);
                  }}
                >
                  {{ resign: "Give up", restart: "Start over", draw: "Agree a draw" }[ask]}
                </button>
              </div>
              {ask === "resign" && !withPerson && (
                <button type="button" className="chess-btn chess-btn--quiet chess-btn--wide" onClick={leave}>
                  Delete the game instead
                </button>
              )}
            </>
          }
        />
      )}

      {ended && showResult && (
        <ResultCard
          title={resultTitle}
          reason={resultText(state.result, names)}
          outcome={outcome}
          winner={state.result?.winner}
          players={players}
          score={state.score}
          rematch={rematchButton}
          busy={busy || !ready}
          onRematch={() => run(actions.rematch)}
          onNewGame={toMenu}
          onShare={
            outcome === "won" && isMember
              ? () =>
                  openCreatePost({
                    caption: `${mode === "local" ? shortName(winnerSeat) : myProfile?.fullName || "I"} just won a chess game on Connect!`,
                    audience: 1,
                    navigate,
                  })
              : null
          }
          onClose={() => setShowResult(false)}
        />
      )}

      {invites.invites.length > 0 && !playing && (
        <div className="chess-corner">
          {invites.invites.slice(0, 1).map((invite) => (
            <button key={invite.gameId} type="button" className="chess-btn chess-btn--main" onClick={() => invites.accept(invite)}>
              Play {invite.name || "a connect"}
            </button>
          ))}
        </div>
      )}
    </>
  );
};

export default GameScreen;
