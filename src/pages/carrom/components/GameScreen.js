import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { openCreatePost } from "../../../utils/openComposer";
import { resumeAudioFromGesture } from "../../../utils/audioUnlock";
import {
  clearActiveCarromGameId,
  markCarromInviteHandled,
  resolveCarromInviteNotifications,
  setActiveCarromGameId,
} from "../../../utils/carromInviteUtils";
import { LockedRoom, RoomPanel, useGameRoom } from "../../../components/GameRoom";
import ConnectPicker from "../../chess/components/ConnectPicker";
import Dialog from "../../chess/components/Dialog";
import Header from "../../chess/components/Header";
import { Avatar, LEVEL_NAMES, shortName } from "../../chess/components/PlayerBar";
import SeatEditor from "../../chess/components/SeatEditor";
import { useBoardRoom } from "../../ludo/hooks/useBoardRoom";
import { useConnectionHealth } from "../../ludo/hooks/useConnectionHealth";
import { useConnectSearch } from "../../ludo/hooks/useConnectSearch";
import { useLudoVoice } from "../../ludo/hooks/useLudoVoice";
import { useAim } from "../hooks/useAim";
import { useCarromGame } from "../hooks/useCarromGame";
import { useComputerPlayer } from "../hooks/useComputerPlayer";
import { useTableEffects } from "../hooks/useTableEffects";
import { POINTS_TO_WIN } from "../lib/rules";
import { TURN_MS, isStill } from "../lib/view";
import { VARIANT_NAMES, VARIANT_TEXT, outcomeText, resultText } from "../lib/words";
import { LobbyCover, Message, OfflineCover, PausedCover } from "./Covers";
import HowToPlay, { FirstHint, isHintSeen, rememberHint } from "./HowToPlay";
import { carromPath } from "./MenuScreen";
import { LEVEL_TEXT } from "./NewGame";
import PlayerBar from "./PlayerBar";
import ResultCard from "./ResultCard";
import StrikerSlider from "./StrikerSlider";
import Table from "./Table";

const TURN_KEY = "carrom_turn_board"; // "0" when the board should stay still in pass & play
const TURN_AFTER_MS = 500;
const RESULT_AFTER_MS = 1100;
const OTHER_GLIDE_MS = 110; // from one of the other person's aims to the next
const ANSWER_TEXT = { rematch_declined: "They don't want a rematch now." };
const QUIET_ERRORS = ["stale", "bad_shot", "paused"]; // the board already shows what is right
const GONE = {
  not_found: ["Game not found", "It was finished or deleted, or the link is wrong."],
  replaced: ["The computer plays for you now", "You were away and the other player went on without you."],
  host_left: ["This game was deleted", "The player who started it removed it."],
  default: ["This game has ended", "It isn't available any more."],
};

const Tool = ({ icon, label, onClick, disabled, danger }) => (
  <button type="button" className={`chess-tool ${danger ? "is-danger" : ""}`} onClick={onClick} disabled={disabled}>
    <i className={`fas ${icon}`} aria-hidden="true" />
    <span>{label}</span>
  </button>
);

/** One game: the table, both players, and everything around it. */
const GameScreen = ({ conn, gameId, me, myProfile, sound, invites, notice, setNotice }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { effects, said, shaking, onTableEvent, onEnd, say, later } = useTableEffects(sound.play);
  const boardRoom = useBoardRoom(".carrom-frame", { max: 760 });
  const [removed, setRemoved] = useState(null);
  const [turnBoard, setTurnBoard] = useState(() => {
    try {
      return localStorage.getItem(TURN_KEY) !== "0";
    } catch (_e) {
      return true;
    }
  });
  const [facing, setFacing] = useState(null); // pass & play: the seat the board is turned to
  const [arrived, setArrived] = useState(0); // the same, once it has stopped turning
  const [showResult, setShowResult] = useState(false);
  const [ask, setAsk] = useState(null); // "resign" | "restart"
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reading, setReading] = useState(false);
  const [acceptFailed, setAcceptFailed] = useState(false);
  const [hint, setHint] = useState(() => !isHintSeen());
  const leavingRef = useRef(false);
  const autoAcceptRef = useRef(false);
  const live = useRef({});

  const { snapshot, joinInfo, actions, shareAim } = useCarromGame({
    socket: conn.socket,
    connected: conn.connected,
    request: conn.request,
    gameId,
    onEvent: (kind, detail) => {
      const now = live.current;
      if (now.gone) return; // the game goes on without this player, or not at all
      if (kind === "shot") now.aim?.set({ shot: null });
      if (kind === "end") {
        // From a shot it is the result itself, else the action that ended the game.
        onEnd(now.outcomeOf?.(detail?.end || detail));
        later(RESULT_AFTER_MS, () => setShowResult(true));
        return;
      }
      if (kind === "start") setShowResult(false);
      if (kind === "rematch_offer" && detail.seat === now.mySeat) return;
      if (kind === "turn" && now.withPerson && !detail.again && detail.seat === now.mySeat) sound.play("turn");
      if (kind === "outcome") {
        const { variant, players: seats } = detail.state;
        say(outcomeText({ ...detail, variant, names: seats.map(shortName), me: now.meForWords }));
      }
      onTableEvent(kind, detail, now.flipped);
    },
    onAim: ({ seat, shots, x, dx, dy, power }) => {
      const now = live.current;
      if (seat === now.mySeat || !now.settled || seat !== now.turnSeat || shots !== now.shots) return;
      now.aim.set({ x, shot: power ? { dx, dy, power } : null, by: "other", glide: OTHER_GLIDE_MS });
    },
    onRemoved: (reason) => {
      if (!leavingRef.current) setRemoved(reason);
    },
  });

  const gone = Boolean(removed) || joinInfo.status === "not_found";
  const { state, settled, playing: running } = snapshot;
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
  const meForWords = isMember && mode !== "local" ? mySeat : -1; // whom the words call "you"
  const turnSeat = state?.turnSeat ?? 0;

  const outcomeOf = (result) => {
    if (result?.winner !== 0 && result?.winner !== 1) return "drawn";
    if (meForWords < 0) return "won";
    return result.winner === mySeat ? "won" : "lost";
  };

  const health = useConnectionHealth(Boolean(gameId), conn.connected, conn.socketRef, isMember && !gone ? gameId : null, "carrom:ping");
  const ready = health === "ok" && conn.connected;

  // Pass & play: the board turns to whoever shoots next, once everything rests.
  const turnsAround = mode === "local" && isMember && turnBoard;
  useEffect(() => {
    if (!turnsAround || !playing || running) return undefined;
    const timer = setTimeout(() => setFacing(turnSeat), facing === null ? 0 : TURN_AFTER_MS);
    return () => clearTimeout(timer);
  }, [turnsAround, playing, running, turnSeat, facing]);
  useEffect(() => {
    if (facing === null || facing === arrived) return undefined;
    const timer = setTimeout(() => setArrived(facing), isStill() ? 0 : TURN_MS);
    return () => clearTimeout(timer);
  }, [facing, arrived]);
  const bottom = turnsAround && facing !== null ? facing : isMember ? mySeat : 0;
  const flipped = bottom === 1;

  const myTurn = isMember && playing && (turnSeat === mySeat || (mode === "local" && isHost));
  const canShoot = myTurn && !paused && ready && settled && !(turnsAround && (facing !== turnSeat || arrived !== turnSeat));

  const { aim, moveTo, step } = useAim({ state, share: canShoot && withPerson ? shareAim : null });
  live.current = { gone, aim, flipped, mySeat, meForWords, withPerson, turnSeat, settled, shots: state?.shots, outcomeOf };

  const { play: playSound } = sound;
  const onPlaced = useCallback(() => playSound("place"), [playSound]);

  useComputerPlayer({ snapshot, active: isHost && ready && !gone, aim, play: actions.shoot });

  const voice = useLudoVoice({
    enabled: Boolean(state && withPerson && !ended && !gone && me),
    gameId,
    profileId: me,
    channelPrefix: "carrom",
    startMuted: true,
  });
  const search = useConnectSearch(me, inviting);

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
    setActiveCarromGameId(gameId);
    return () => clearActiveCarromGameId();
  }, [isMember, gameId]);

  const report = useCallback(
    (result) => {
      if (result && !result.ok && !QUIET_ERRORS.includes(result.error)) setNotice(result.message || "Something went wrong.");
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

  // Tell this player what the other one did.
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

  const answered = useCallback(
    (from) => {
      markCarromInviteHandled(gameId, from);
      resolveCarromInviteNotifications(gameId, from);
    },
    [gameId],
  );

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
    answered(joinInfo.invite?.from || state.hostId);
    actions.accept().then((result) => setAcceptFailed(!report(result)?.ok));
  }, [acceptInvite, joinInfo, state, isMember, lobby, actions, report, answered, setNotice]);

  const toMenu = useCallback(() => navigate("/carrom-game"), [navigate]);
  const { room, setPassword } = useGameRoom({ request: conn.request, game: "carrom", gameId, open: lobby && isMember && conn.connected });

  const closeHint = () => {
    setHint(false);
    rememberHint();
  };

  const shoot = async (shot) => {
    resumeAudioFromGesture();
    setNotice("");
    if (hint) closeHint();
    const result = report(await actions.shoot(shot));
    if (result && !result.ok) sound.play("error");
  };

  const shareLink = async () => {
    const url = `${window.location.origin}${carromPath(gameId)}`;
    try {
      if (navigator.share && window.matchMedia?.("(pointer: coarse)")?.matches) {
        await navigator.share({ title: "Carrom on Connect", text: "Play carrom with me", url });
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

  // ------------------------------------------------------------- screens

  if (gone) {
    const [title, text] = GONE[removed || "not_found"] || GONE.default;
    return (
      <>
        <Header title="Carrom" onBack={toMenu} backLabel="Back to carrom" />
        <Message title={title} text={text} action="Back to carrom" onAction={toMenu} testId="carrom-gone" />
      </>
    );
  }
  if (joinInfo.status === "password") {
    return (
      <>
        <Header title="Carrom" onBack={toMenu} backLabel="Back to carrom" />
        <LockedRoom request={conn.request} connected={conn.connected} game="carrom" gameId={gameId} onEntered={actions.join} onBack={toMenu} />
      </>
    );
  }
  if (!state) {
    const failed = joinInfo.status === "error";
    return (
      <>
        <Header title="Carrom" onBack={toMenu} backLabel="Back to carrom" live="wait" />
        <Message
          busy
          title={failed ? "Still trying to open the game…" : "Opening the game…"}
          text={failed ? joinInfo.message : ""}
          action="Back to carrom"
          onAction={toMenu}
        />
      </>
    );
  }

  const { variant, queen } = state;
  const names = players.map(shortName);

  /** How far a player is: what the line under the name says when it isn't their turn. */
  const standingOf = (player) =>
    variant === "points" ? `${Math.max(0, POINTS_TO_WIN - player.score)} to go` : `${player.colorName} · ${player.left} left`;

  const statusOf = (player) => {
    if (player.kind === "open") return player.invited ? "Invited" : "Waiting for a player";
    if (ended) return state.result?.winner === player.seat ? "Winner" : standingOf(player);
    if (player.isOffline) return "Away";
    if (paused) return "Paused";
    if (lobby || turnSeat !== player.seat) return standingOf(player);
    if (player.kind === "bot") return "Aiming";
    const again = lastAction?.type === "shot" && lastAction.seat === player.seat && lastAction.outcome?.again;
    if (player.seat === mySeat || mode === "local") return again ? "Shoot again" : mode === "local" ? "To shoot" : "Your turn";
    return "Aiming";
  };

  const barFor = (seat) => {
    const player = players[seat];
    if (!player) return <PlayerBar />;
    const active = playing && !paused && turnSeat === seat;
    return (
      <PlayerBar
        player={player}
        variant={variant}
        queen={queen?.seat === seat && queen.at !== "board" ? queen.at : null}
        status={statusOf(player)}
        active={active}
        thinking={active && seat !== mySeat && mode !== "local" && !player.isOffline}
        speaking={voice.isSpeakingUid(player.profileId)}
        online={mode === "online" && player.kind === "human" ? !player.isOffline : undefined}
        showWins={state.round > 1 || state.score.wins[0] + state.score.wins[1] > 0}
        wins={state.score.wins[seat]}
        onEdit={isHost && (player.kind === "bot" || player.kind === "local") ? () => setEditing(seat) : undefined}
      />
    );
  };

  const theyWantRematch = isMember && state.rematch && state.rematch.seat !== mySeat;
  const iWantRematch = isMember && state.rematch?.seat === mySeat;
  const result = resultText({ result: state.result, variant, names, me: meForWords });
  const outcome = ended ? outcomeOf(state.result) : null;
  const winner = players[state.result?.winner];
  const modeText = mode === "computer" ? `Computer · ${LEVEL_NAMES[other?.level] || "Medium"}` : mode === "local" ? "Pass & play" : "Online";
  const subtitle = ended
    ? result.title
    : lobby
      ? "Waiting for a player"
      : `${state.round > 1 ? `Game ${state.round}` : modeText} · ${VARIANT_NAMES[variant]}`;
  const rematchButton = !isMember
    ? null
    : withPerson
      ? { label: iWantRematch ? "Waiting for their answer…" : theyWantRematch ? "Accept rematch" : "Rematch", waiting: iWantRematch }
      : { label: "Play again" };
  // From the game as it is now: the seat may be taken while the question is open.
  const seatFree = lobby && players.some((p) => p.kind === "open" && (!p.invited || String(p.invited.profileId) === String(me)));
  const showJoin = !isMember && joinInfo.status === "ready" && seatFree && (!acceptInvite || acceptFailed);
  const peerAway = withPerson && playing && other.isOffline;
  const turnText = !playing || running ? "" : myTurn && mode !== "local" ? "Your turn." : `${names[turnSeat]} to shoot.`;
  const boardLabel = `Carrom board. ${players.map((p) => `${p.seat === meForWords ? "You" : names[p.seat]} ${p.score}`).join(", ")}. ${ended ? result.title : turnText}`;

  const banner = theyWantRematch ? (
    <div className="chess-banner is-ask" role="alert" data-testid="carrom-offer">
      <p>{shortName(other)} wants a rematch</p>
      <button type="button" className="chess-btn chess-btn--small" disabled={busy} onClick={() => run(() => actions.answer("rematch", false))}>
        Decline
      </button>
      <button
        type="button"
        className="chess-btn chess-btn--small chess-btn--main"
        disabled={busy}
        onClick={() => run(() => actions.answer("rematch", true))}
      >
        Accept
      </button>
    </div>
  ) : peerAway ? (
    <div className="chess-banner is-wait" role="status" data-testid="carrom-peer-away">
      <p>
        <strong>{shortName(other)}</strong> is away. The game is saved.
      </p>
      <button
        type="button"
        className="chess-btn chess-btn--small"
        disabled={busy}
        onClick={async () => {
          const sent = await run(actions.reinvite);
          if (sent?.ok) setNotice(sent.sent ? "We let them know you're waiting." : "They're already back.");
        }}
      >
        Nudge
      </button>
      <button type="button" className="chess-btn chess-btn--small chess-btn--main" disabled={busy} onClick={() => run(() => actions.replaceWithComputer())}>
        Use computer
      </button>
    </div>
  ) : iWantRematch ? (
    <div className="chess-banner" role="status">
      <p>Asked for a rematch. Waiting for an answer…</p>
      <button type="button" className="chess-btn chess-btn--small" disabled={busy} onClick={() => run(() => actions.answer("rematch", false))}>
        Cancel
      </button>
    </div>
  ) : !isMember ? (
    <div className="chess-banner" role="status">
      <p>You're watching this game.</p>
    </div>
  ) : null;

  return (
    <>
      <Header
        title="Carrom"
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
          { icon: "fa-question-circle", label: "How to play", onClick: () => setReading(true) },
          { icon: sound.enabled ? "fa-volume-up" : "fa-volume-mute", label: "Sound", on: sound.enabled, onClick: sound.toggle },
          isMember && playing && { icon: "fa-pause", label: "Pause", disabled: paused || !ready || busy, onClick: () => run(actions.pause) },
        ]}
      />

      <main
        className={`chess-game carrom-game ${ended ? "is-over" : ""}`}
        ref={boardRoom.pageRef}
        style={boardRoom.size ? { "--board": `${boardRoom.size}px` } : undefined}
      >
        <div className="chess-table carrom-table">
          {barFor(1 - bottom)}
          <Table
            snapshot={snapshot}
            flipped={flipped}
            canShoot={canShoot}
            waiting={!ended}
            aim={aim}
            onStep={step}
            onShoot={shoot}
            onSkip={actions.skip}
            effects={effects}
            said={said}
            shaking={shaking}
            label={boardLabel}
          >
            {hint && canShoot && <FirstHint onClose={closeHint} onMore={() => setReading(true)} />}
            {lobby && isMember && (
              <LobbyCover
                other={other}
                isHost={isHost}
                copied={copied}
                busy={busy}
                room={<RoomPanel room={room} name="Carrom" setPassword={setPassword} />}
                onShare={shareLink}
                onInvite={() => setInviting(true)}
                onComputer={() => run(() => actions.start())}
                onCancel={leave}
              />
            )}
            {paused && playing && (
              <PausedCover
                by={String(state.pausedBy?.profileId) === String(me) || !isMember ? null : state.pausedBy?.name || "The other player"}
                canResume={isMember}
                busy={busy}
                onResume={() => run(actions.resume)}
                onExit={toMenu}
              />
            )}
            {!ready && (
              <OfflineCover
                slow={health === "slow"}
                onRetry={() => {
                  conn.socket?.disconnect();
                  conn.socket?.connect();
                }}
              />
            )}
          </Table>
          {barFor(bottom)}
          {isMember && (
            <StrikerSlider aim={aim} pieces={snapshot.pieces} flipped={flipped} active={canShoot} onMove={moveTo} onStep={step} onPlaced={onPlaced} />
          )}
        </div>

        <aside className="chess-side carrom-side">
          <section className="carrom-rules">
            <h2>{VARIANT_NAMES[variant]}</h2>
            <p>{VARIANT_TEXT[variant]}</p>
            <button type="button" onClick={() => setReading(true)}>
              How to play
            </button>
          </section>
          <div className="chess-side__banner">{banner}</div>
          {notice && (
            <p className="chess-notice" role="alert">
              {notice}
            </p>
          )}
          {isMember && !lobby && (
            <div className="chess-tools">
              {ended && (
                <Tool
                  icon="fa-redo"
                  label={withPerson ? "Rematch" : "Again"}
                  disabled={busy || !ready || rematchButton?.waiting}
                  onClick={() => run(actions.rematch)}
                />
              )}
              <Tool icon="fa-history" label="Replay" disabled={!snapshot.canReplay} onClick={actions.replay} />
              {ended ? (
                <>
                  <Tool icon="fa-trophy" label="Result" onClick={() => setShowResult(true)} />
                  <Tool icon="fa-plus" label="New game" onClick={toMenu} />
                </>
              ) : (
                <>
                  {!withPerson && <Tool icon="fa-redo" label="Restart" disabled={!ready || busy} onClick={() => setAsk("restart")} />}
                  <Tool icon="fa-flag" label="Give up" danger disabled={!ready || busy || (mode === "local" && !settled)} onClick={() => setAsk("resign")} />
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
            {said ? `${said.text}. ` : ""}
            {turnText}
          </p>
        </aside>
      </main>

      {showJoin && (
        <Dialog
          title={`Play ${names[0]}?`}
          text={`${VARIANT_NAMES[variant]} carrom. The game starts when you join.`}
          art={<Avatar player={players[0]} size="lg" />}
          testId="carrom-join"
          onClose={toMenu}
          actions={
            <div className="chess-dialog__pair">
              <button
                type="button"
                className="chess-btn"
                onClick={async () => {
                  answered(state.hostId);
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
                  answered(state.hostId);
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
          levelTexts={LEVEL_TEXT}
          onClose={() => setEditing(false)}
          onSave={async (seat) => {
            const saved = await run(() => actions.updateSeat(editing, seat));
            if (saved?.ok) setEditing(false);
          }}
        />
      )}

      {ask && playing && (
        <Dialog
          title={ask === "resign" ? "Give up?" : "Start over?"}
          text={
            ask === "restart"
              ? "All pieces go back to the middle."
              : mode === "local"
                ? `${names[turnSeat]} gives up and ${names[1 - turnSeat]} wins.`
                : `${shortName(other)} wins this game.`
          }
          onClose={() => setAsk(null)}
          testId={`carrom-ask-${ask}`}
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
                    run(ask === "resign" ? actions.resign : actions.restart);
                  }}
                >
                  {ask === "resign" ? "Give up" : "Start over"}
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

      {reading && <HowToPlay variant={variant} onClose={() => setReading(false)} />}

      {ended && showResult && (
        <ResultCard
          title={result.title}
          text={result.text}
          outcome={outcome}
          color={winner?.color}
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
                    caption: `${mode === "local" ? names[winner.seat] : myProfile?.fullName || "I"} just won a carrom game on Connect!`,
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
