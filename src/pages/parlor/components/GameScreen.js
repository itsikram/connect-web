import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { openCreatePost } from "../../../utils/openComposer";
import { resumeAudioFromGesture } from "../../../utils/audioUnlock";
import { PARLOR_INVITES } from "../../../utils/parlorInviteUtils";
import { LockedRoom, RoomPanel, useGameRoom } from "../../../components/GameRoom";
import { useConnectionHealth } from "../../ludo/hooks/useConnectionHealth";
import { useConnectSearch } from "../../ludo/hooks/useConnectSearch";
import { useLudoVoice } from "../../ludo/hooks/useLudoVoice";
import { useParlorGame } from "../hooks/useParlorGame";
import { prefersStill } from "../hooks/useStill";
import { firstName, resultText } from "../lib/words";
import ConnectPicker from "./ConnectPicker";
import { LobbyCover, Message, OfflineCover, PausedCover } from "./Covers";
import { gamePath } from "./MenuScreen";
import { Avatar, Button, Dialog, Header, HowToPlay, Question, shortName } from "./parts";
import ResultCard from "./ResultCard";

export const RESULT_AFTER_MS = 1800; // the last trick or guess is seen first

const GONE = {
  not_found: ["Game not found", "It was finished or deleted, or the link is wrong."],
  replaced: ["The computer plays for you now", "You were away and the others went on without you."],
  host_left: ["This game was deleted", "The player who started it removed it."],
  default: ["This game has ended", "It isn't available any more."],
};
const QUIET_ERRORS = ["stale", "paused"]; // the table already shows what is right

/** One game: the table of this game, and everything around it. */
const GameScreen = ({ game, links, gameId, me, myProfile, sound, invites, notice, setNotice }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const link = links.linkFor(gameId);
  const { state, joinInfo, removed, actions, sendAim, onAim } = useParlorGame({ key: game.key, link, gameId });
  const [ask, setAsk] = useState(null); // "leave"
  const [busy, setBusy] = useState(false);
  const [inviting, setInviting] = useState(null); // the seat
  const [copied, setCopied] = useState(false);
  const [reading, setReading] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [acceptFailed, setAcceptFailed] = useState(false);
  // A table that is still showing a shot holds back the result and the turn sound.
  const [tableBusy, setTableBusy] = useState(false);
  const tableBusyRef = useRef(false);
  const onTableBusy = useCallback((value) => {
    tableBusyRef.current = value;
    setTableBusy(value);
  }, []);
  const leavingRef = useRef(false);
  const autoAcceptRef = useRef(false);
  const copyTimer = useRef(null);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const gone = (Boolean(removed) && !leavingRef.current) || joinInfo.status === "not_found";
  const players = state?.players || [];
  const mySeat = state ? state.mySeat : -1;
  const isMember = mySeat >= 0;
  const isHost = Boolean(state && String(state.hostId) === String(me));
  const mode = state?.mode;
  const status = state?.status;
  const lobby = status === "lobby";
  const playing = status === "playing";
  const ended = status === "ended";
  const paused = Boolean(state?.paused);
  const people = players.filter((p) => p.kind === "human" && p.seat !== mySeat);
  const withPeople = isMember && people.length > 0;

  const health = useConnectionHealth(
    !link.device && isMember && !gone,
    link.connected,
    link.socketRef,
    gameId,
    `${game.key}:ping`,
  );
  const ready = Boolean(link.device || (health === "ok" && link.connected));

  const turnSeat = state?.turnSeat ?? null;
  const canAct = isMember && playing && !paused && ready && turnSeat !== null && state.mySeats.includes(turnSeat);
  const turnPlayer = turnSeat === null ? null : players[turnSeat];
  // Pool: the host's device works out what the computer does.
  const computerTurn =
    game.definition.botClient && isHost && playing && !paused && ready && turnPlayer?.kind === "bot"
      ? { seat: turnSeat, level: turnPlayer.level }
      : null;

  const report = useCallback(
    (result) => {
      if (result && !result.ok && !QUIET_ERRORS.includes(result.error)) {
        setNotice(result.message || "Something went wrong.");
        sound.play("error");
      }
      return result;
    },
    [setNotice, sound.play], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const run = async (action) => {
    setBusy(true);
    const result = report(await action());
    setBusy(false);
    return result;
  };
  const send = useCallback(async (move) => report(await actions.move(move)), [actions, report]);

  // Sounds every game shares: the start, my turn, and the end.
  const heard = useRef(null);
  useEffect(() => {
    if (!state || tableBusyRef.current) return;
    const before = heard.current;
    heard.current = { status, turnSeat, round: state.round };
    if (!before) return;
    if (status === "playing" && before.status !== "playing") sound.play("start");
    if (status === "ended" && before.status === "playing") {
      const winners = state.result?.winners || [state.result?.winner];
      sound.play(mode === "local" || winners.includes(mySeat) ? "win" : "lose");
    } else if (status === "playing" && mode !== "local" && turnSeat === mySeat && before.turnSeat !== mySeat) {
      sound.play("turn");
    }
  }, [state, tableBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  // The result appears after the last move was seen; at once for an old game.
  const sawPlaying = useRef(false);
  useEffect(() => {
    if (playing) {
      sawPlaying.current = true;
      setShowResult(false);
    }
    if (!ended || tableBusyRef.current) return undefined;
    const timer = setTimeout(() => setShowResult(true), sawPlaying.current && !prefersStill() ? RESULT_AFTER_MS : 0);
    return () => clearTimeout(timer);
  }, [playing, ended, tableBusy]);

  // While this game is open, invitations to it are answered here.
  useEffect(() => {
    if (!isMember) return undefined;
    const invite = PARLOR_INVITES[game.key];
    invite.setActiveGameId(gameId);
    return () => invite.clearActiveGameId();
  }, [isMember, gameId, game]);

  const answered = useCallback(
    (from) => {
      PARLOR_INVITES[game.key].markInviteHandled(gameId, from);
      PARLOR_INVITES[game.key].resolveInviteNotifications(gameId, from);
    },
    [game, gameId],
  );

  // Opened from an invitation (toast, bell or link): take the seat.
  const acceptInvite = location.state?.acceptInvite;
  useEffect(() => {
    if (!acceptInvite || autoAcceptRef.current || joinInfo.status !== "ready" || !state) return;
    autoAcceptRef.current = true;
    if (isMember) return;
    if (!joinInfo.canJoin) {
      setNotice("This game has no free seat for you.");
      return;
    }
    answered(joinInfo.invite?.from || state.hostId);
    actions.accept().then((result) => setAcceptFailed(!report(result)?.ok));
  }, [acceptInvite, joinInfo, state, isMember, actions, report, answered, setNotice]);

  // Tell this player what the others did.
  const lastAction = state?.lastAction;
  const toldRef = useRef(null);
  useEffect(() => {
    if (!lastAction) return;
    const first = toldRef.current === null;
    if (toldRef.current === lastAction.id) return;
    toldRef.current = lastAction.id;
    if (first || lastAction.seat === mySeat || !isMember) return;
    const who = firstName(shortName(players[lastAction.seat]));
    if (lastAction.type === "rematch_declined") setNotice(`${who} doesn't want a rematch now.`);
    if (lastAction.type === "replaced") setNotice("The computer took an empty seat.");
    if (lastAction.type === "declined" && isHost) setNotice("Your invitation was declined.");
  }, [lastAction]); // eslint-disable-line react-hooks/exhaustive-deps

  const toMenu = useCallback(() => navigate(game.path), [navigate, game]);
  const { room, setPassword } = useGameRoom({
    request: link.request,
    game: game.key,
    gameId,
    open: lobby && isMember && link.connected && !link.device,
  });

  const shareLink = async () => {
    const url = `${window.location.origin}${gamePath(game, gameId)}`;
    try {
      if (navigator.share && window.matchMedia?.("(pointer: coarse)")?.matches) {
        await navigator.share({ title: `${game.name} on Connect`, text: `Play ${game.name} with me`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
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

  const search = useConnectSearch(me, inviting !== null);
  const voice = useLudoVoice({
    enabled: Boolean(state && withPeople && !ended && !gone && me),
    gameId,
    profileId: me,
    channelPrefix: game.key,
    startMuted: true,
  });

  if (gone) {
    const [title, text] = GONE[removed || "not_found"] || GONE.default;
    return (
      <>
        <Header title={game.name} onBack={toMenu} backLabel={`Back to ${game.name}`} />
        <Message title={title} text={text} action="Back to games" onAction={toMenu} testId={`${game.key}-gone`} />
      </>
    );
  }
  if (joinInfo.status === "password") {
    return (
      <>
        <Header title={game.name} onBack={toMenu} backLabel={`Back to ${game.name}`} />
        <LockedRoom request={link.request} connected={link.connected} game={game.key} gameId={gameId} onEntered={actions.join} onBack={toMenu} />
      </>
    );
  }
  if (!state) {
    const offline = !link.device && !link.connected;
    return (
      <>
        <Header title={game.name} onBack={toMenu} backLabel={`Back to ${game.name}`} live="wait" />
        <Message
          busy
          title={offline ? "Waiting for a connection…" : "Opening the game…"}
          text={joinInfo.status === "error" ? joinInfo.message : offline ? "Online games need the internet." : ""}
          action="Back to games"
          onAction={toMenu}
        />
      </>
    );
  }

  const theirOffer = isMember && state.rematch && !state.rematch.seats.includes(mySeat);
  const myOffer = isMember && state.rematch?.seats.includes(mySeat);
  const away = withPeople && playing ? people.find((p) => p.isOffline) : null;
  const names = players.map(shortName);
  const local = mode === "local";
  const meForWords = isMember && !local ? mySeat : -1;
  const result = ended ? resultText({ game: game.key, result: state.result, names, me: meForWords }) : null;
  const winnerSeat = state.result?.winner;
  const rematch = !isMember
    ? null
    : withPeople
      ? { label: myOffer ? "Waiting for the others…" : theirOffer ? "Accept rematch" : "Rematch", waiting: myOffer }
      : { label: "Play again" };
  const freeSeat = lobby && players.some((p) => p.isOpen && (!p.invited || String(p.invited.profileId) === String(me)));
  const showJoin = !isMember && joinInfo.status === "ready" && freeSeat && (!acceptInvite || acceptFailed);

  const modeText = mode === "computer" ? "Computer" : local ? "Pass and play" : "Online";
  const round = state.match?.rounds ? `Round ${state.match.round} of ${state.match.rounds}` : modeText;
  const subtitle = ended ? result.title : lobby ? "Waiting for players" : round;

  const banner = theirOffer ? (
    <div className="parlor-banner" role="alert" data-testid={`${game.key}-offer`}>
      <p>A rematch is asked for</p>
      <Button disabled={busy} onClick={() => run(() => actions.answer("rematch", false))}>
        Decline
      </Button>
      <Button tone="main" disabled={busy} onClick={() => run(() => actions.answer("rematch", true))}>
        Accept
      </Button>
    </div>
  ) : away ? (
    <div className="parlor-banner is-wait" role="status" data-testid={`${game.key}-away`}>
      <p>
        <strong>{firstName(away.name)}</strong> is away
      </p>
      <Button
        disabled={busy}
        onClick={async () => {
          const sent = await run(actions.reinvite);
          if (sent?.ok) setNotice(sent.sent ? "We let them know you're waiting." : "They're already back.");
        }}
      >
        Nudge
      </Button>
      <Button tone="main" disabled={busy} onClick={() => run(() => actions.replaceWithComputer(away.seat, "medium"))}>
        Let the computer play
      </Button>
    </div>
  ) : myOffer ? (
    <div className="parlor-banner" role="status">
      <p>Asked for a rematch. Waiting…</p>
      <Button disabled={busy} onClick={() => run(() => actions.answer("rematch", false))}>
        Cancel
      </Button>
    </div>
  ) : ended && !showResult && !tableBusy ? (
    <div className="parlor-banner" role="status">
      <p>{result.title}</p>
      <Button onClick={() => setShowResult(true)}>Result</Button>
    </div>
  ) : null;

  const Table = game.Table;
  const twoSeats = players.length === 2;

  // What the question before leaving says.
  let question = null;
  if (ask === "leave") {
    if (twoSeats && playing) {
      question = {
        title: "Give up?",
        text: local ? "The other player wins." : "The other player wins this game.",
        yes: "Give up",
        onYes: () => {
          setAsk(null);
          run(actions.resign);
        },
      };
    } else if (withPeople) {
      question = { title: "Leave this game?", text: "The computer plays your seat from now on.", yes: "Leave", onYes: leave };
    } else {
      question = { title: "Delete this game?", text: "Back keeps it saved. Deleting can't be undone.", yes: "Delete", onYes: leave };
    }
  }

  return (
    <>
      <Header
        title={game.name}
        subtitle={subtitle}
        live={link.device ? undefined : ready ? "ok" : "wait"}
        onBack={toMenu}
        backLabel="Back to your games"
        buttons={[
          withPeople &&
            !ended && {
              icon: voice.micOn ? "fa-microphone" : "fa-microphone-slash",
              label: "Voice chat",
              on: voice.micOn,
              disabled: voice.voiceConnecting,
              onClick: voice.toggleMic,
            },
          isMember && playing && { icon: "fa-pause", label: "Pause", disabled: paused || !ready || busy, onClick: () => run(actions.pause) },
          { icon: sound.enabled ? "fa-volume-up" : "fa-volume-mute", label: "Sound", on: sound.enabled, onClick: sound.toggle },
          { icon: "fa-question-circle", label: "How to play", onClick: () => setReading(true) },
          isMember && playing && { icon: "fa-flag", label: twoSeats ? "Give up" : "Leave game", disabled: !ready || busy, onClick: () => setAsk("leave") },
        ]}
      />

      <main className={`parlor-game ${game.key}-game`}>
        {!lobby && state.match && (
          <Table
            key={`${state.epoch}:${state.round}`}
            state={state}
            me={mySeat}
            canAct={canAct}
            send={send}
            sendAim={sendAim}
            onAim={onAim}
            computerTurn={computerTurn}
            play={sound.play}
            onBusy={onTableBusy}
          />
        )}
        {banner}
        {notice && (
          <p className="parlor-notice parlor-notice--over" role="alert">
            {notice}
          </p>
        )}
        {lobby && isMember && (
          <LobbyCover
            game={game}
            players={players}
            isHost={isHost}
            copied={copied}
            busy={busy}
            room={<RoomPanel room={room} name={game.name} setPassword={setPassword} />}
            onShare={shareLink}
            onInvite={setInviting}
            onComputer={() => run(() => actions.start("medium"))}
            onCancel={leave}
          />
        )}
        {paused && playing && (
          <PausedCover
            game={game}
            by={String(state.pausedBy?.profileId) === String(me) ? null : state.pausedBy?.name}
            busy={busy}
            onResume={() => run(actions.resume)}
            onExit={toMenu}
          />
        )}
        {!ready && (
          <OfflineCover
            game={game}
            slow={health === "slow"}
            onRetry={() => {
              link.socket?.disconnect();
              link.socket?.connect();
            }}
          />
        )}
      </main>

      {showJoin && (
        <Dialog
          title={`Play ${game.name}?`}
          text={`${firstName(players[0]?.name)} started a game. Take a free seat?`}
          art={<Avatar player={players[0]} size="lg" />}
          testId={`${game.key}-join`}
          onClose={toMenu}
          actions={
            <div className="parlor-pair">
              <Button
                onClick={async () => {
                  answered(state.hostId);
                  await actions.decline();
                  toMenu();
                }}
              >
                Not now
              </Button>
              <Button
                tone="main"
                disabled={busy}
                onClick={() => {
                  resumeAudioFromGesture();
                  answered(state.hostId);
                  run(actions.accept);
                }}
              >
                Play
              </Button>
            </div>
          }
        />
      )}

      {inviting !== null && (
        <Dialog title="Invite a connect" onClose={() => setInviting(null)} className="parlor-dialog--sheet">
          <ConnectPicker
            search={search}
            picked={[]}
            max={1}
            onChange={async (picked) => {
              const seat = inviting;
              setInviting(null);
              if (picked[0]) await run(() => actions.invite(String(picked[0]._id), seat));
            }}
          />
        </Dialog>
      )}

      {question && (
        <Question
          {...question}
          onNo={() => setAsk(null)}
          testId={`${game.key}-ask`}
          extra={
            !withPeople && (
              <>
                <Button
                  wide
                  onClick={() => {
                    setAsk(null);
                    run(actions.restart);
                  }}
                >
                  Start over
                </Button>
                {twoSeats && (
                  <Button tone="quiet" wide onClick={leave}>
                    Delete the game instead
                  </Button>
                )}
              </>
            )
          }
        />
      )}

      {reading && <HowToPlay game={game} onClose={() => setReading(false)} />}

      {ended && showResult && (
        <ResultCard
          game={game}
          title={result.title}
          text={result.text}
          outcome={result.outcome}
          players={players}
          result={state.result}
          rematch={rematch}
          busy={busy || !ready}
          onRematch={() => run(actions.rematch)}
          onNewGame={toMenu}
          onShare={
            result.outcome === "won" && isMember && winnerSeat !== null && winnerSeat !== undefined
              ? () =>
                  openCreatePost({
                    caption: `${local ? names[winnerSeat] : myProfile?.fullName || "I"} just won a game of ${game.name} on Connect!`,
                    audience: 1,
                    navigate,
                  })
              : null
          }
          onClose={() => setShowResult(false)}
        />
      )}

      {invites.invites.length > 0 && !playing && !ended && (
        <Button tone="main" className="parlor-corner" onClick={() => invites.accept(invites.invites[0])}>
          Play {invites.invites[0].name || "a connect"}
        </Button>
      )}
    </>
  );
};

export default GameScreen;
