import React, { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { JoinRoomButton, JoinRoomDialog, useRoomInAddress } from "../../../components/GameRoom";
import { keepAskingGameServer } from "../../../utils/keepAskingGameServer";
import { GAME_TAGLINES, LEVEL_NAMES, firstName } from "../lib/words";
import NewGame, { MODES } from "./NewGame";
import { Avatar, Button, Header, HowToPlay, Question, shortName } from "./parts";

export const gamePath = (game, gameId) => `${game.path}/${encodeURIComponent(gameId)}`;

const others = (g) => (g.players || []).filter((p) => p.seat !== (g.mySeat >= 0 ? g.mySeat : 0));

export const gameTitle = (g) => {
  if (g.mode === "computer") return `Computer · ${LEVEL_NAMES[others(g)[0]?.level] || "Medium"}`;
  const people = others(g).filter((p) => p.kind === "local" || p.kind === "human");
  const names = people.map((p) => firstName(shortName(p))).join(", ");
  if (g.mode === "local") return `Pass and play with ${names || "friends"}`;
  return names || "Online game";
};

const gameStatus = (g) => {
  if (g.status === "lobby") return { text: "Waiting for players", tone: "wait" };
  if (g.paused) return { text: "Paused", tone: "wait" };
  if (g.mode === "online" && g.turnSeat === g.mySeat) return { text: "Your turn", tone: "turn" };
  return { text: "In progress", tone: "ok" };
};

const dayText = (time) => new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });

const Invites = ({ game, invites, onAccept, onDecline }) =>
  invites.length > 0 && (
    <section className="parlor-invites" aria-label="Invitations">
      {invites.slice(0, 3).map((invite) => (
        <div key={invite.gameId} className="parlor-invite" data-testid={`${game.key}-invite`}>
          <Avatar player={{ name: invite.name, avatar: invite.avatar }} size="sm" />
          <p>
            <strong>{invite.name || "A connect"}</strong> invited you to play
          </p>
          <Button tone="quiet" onClick={() => onDecline(invite)}>
            Decline
          </Button>
          <Button tone="main" onClick={() => onAccept(invite)}>
            Play
          </Button>
        </div>
      ))}
    </section>
  );

/** The first screen: a new game, invitations, and the games to go on with. */
const MenuScreen = ({ game, links, me, myProfile, sound, invites, notice, setNotice }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { online, device } = links;
  const roomInAddress = useRoomInAddress();
  const [mode, setMode] = useState(location.state?.newGame ? "online" : null);
  const [joining, setJoining] = useState(roomInAddress !== null);
  const [local, setLocal] = useState([]);
  const [remote, setRemote] = useState(null);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [reading, setReading] = useState(false);

  // Notifications and older links point here with "?gameId=<id>". A link can
  // come from anybody, so the game asks before it takes a seat.
  const linked = new URLSearchParams(location.search).get("gameId");
  useEffect(() => {
    if (linked) navigate(gamePath(game, linked), { replace: true });
  }, [linked, navigate, game]);

  const refreshDevice = useCallback(async () => {
    const result = await device.request(`${game.key}:games:get`, {});
    if (result?.ok) setLocal(result.games);
  }, [device, game]);
  const refreshOnline = useCallback(async () => {
    const result = await online.request(`${game.key}:games:get`, {});
    if (result?.ok) setRemote(Array.isArray(result.games) ? result.games : []);
    return result;
  }, [online.request, game]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    refreshDevice();
  }, [refreshDevice]);
  useEffect(
    () => (online.connected ? keepAskingGameServer(refreshOnline) : undefined),
    [online.connected, refreshOnline],
  );
  useEffect(() => {
    const socket = online.socket;
    if (!socket) return undefined;
    const onGames = (payload) => setRemote(Array.isArray(payload?.games) ? payload.games : []);
    socket.on(`${game.key}:games`, onGames);
    socket.on(`${game.key}:seat:replaced`, refreshOnline);
    return () => {
      socket.off(`${game.key}:games`, onGames);
      socket.off(`${game.key}:seat:replaced`, refreshOnline);
    };
  }, [online.socket, refreshOnline, game]);

  const start = async (kind, setup) => {
    if (creating) return;
    setCreating(true);
    const link = kind === "online" ? online : device;
    const result = await link.request(`${game.key}:create`, {
      ...setup,
      host: { name: myProfile?.fullName, avatar: myProfile?.profilePic, cover: myProfile?.coverPic },
    });
    setCreating(false);
    if (!result?.ok) {
      setNotice(result?.message || "Couldn't start the game. Try again.");
      setMode(null);
      return;
    }
    sound.play("start");
    navigate(gamePath(game, result.gameId));
  };

  const remove = async () => {
    const g = removing;
    setRemoving(null);
    const result = await links.linkFor(g.gameId).request(`${game.key}:leave`, { gameId: g.gameId });
    if (!result?.ok && result?.error !== "not_found") setNotice(result?.message || "Couldn't remove the game.");
    refreshDevice();
    if (online.connected) refreshOnline();
  };

  const list = local.concat(remote || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  return (
    <>
      <Header
        title={game.name}
        onBack={() => navigate("/")}
        backLabel="Back to Connect"
        buttons={[
          { icon: "fa-question-circle", label: "How to play", onClick: () => setReading(true) },
          { icon: sound.enabled ? "fa-volume-up" : "fa-volume-mute", label: "Sound", on: sound.enabled, onClick: sound.toggle },
        ]}
      />
      <main className="parlor-menu">
        <div className="parlor-hero">
          {game.hero}
          <p>{GAME_TAGLINES[game.key]}</p>
        </div>
        {notice && (
          <p className="parlor-notice" role="alert">
            {notice}
          </p>
        )}
        <Invites game={game} invites={invites.invites} onAccept={invites.accept} onDecline={invites.decline} />

        <section className="parlor-modes" aria-label="New game">
          {MODES.map(({ id, title, text, icon }) => (
            <button
              key={id}
              type="button"
              className={`parlor-mode parlor-mode--${id}`}
              onClick={() => {
                sound.play("click");
                setNotice("");
                setMode(id);
              }}
            >
              <i className={`fas ${icon}`} aria-hidden="true" />
              <strong>{title}</strong>
              <span>{text}</span>
            </button>
          ))}
        </section>

        <JoinRoomButton
          onClick={() => {
            sound.play("click");
            setJoining(true);
          }}
        />

        <section className="parlor-saved" aria-label="Your games">
          <h2>Your games</h2>
          <div className="parlor-saved__list" data-testid={`${game.key}-your-games`}>
            {list.length === 0 && <p className="parlor-muted">Games you start are kept here.</p>}
            {list.map((g) => {
              const status = gameStatus(g);
              return (
                <div key={g.gameId} className="parlor-saved__game">
                  <button type="button" className="parlor-saved__open" onClick={() => navigate(gamePath(game, g.gameId))}>
                    <Avatar player={others(g)[0]} />
                    <span>
                      <strong>{gameTitle(g)}</strong>
                      <em className={`is-${status.tone}`}>{status.text}</em>
                      <small>
                        {g.device ? "On this device" : "Online"}
                        {g.updatedAt ? ` · ${dayText(g.updatedAt)}` : ""}
                      </small>
                    </span>
                  </button>
                  <button type="button" className="parlor-icon" onClick={() => setRemoving(g)} aria-label={`Remove ${gameTitle(g)}`}>
                    <i className="fas fa-times" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
            {!online.connected && <p className="parlor-muted">Online games show up when you're connected.</p>}
          </div>
        </section>
      </main>

      {joining && (
        <JoinRoomDialog request={online.request} connected={online.connected} code={roomInAddress} onClose={() => setJoining(false)} />
      )}
      {mode && (
        <NewGame
          game={game}
          mode={mode}
          me={me}
          busy={creating}
          offline={!online.connected}
          onStart={start}
          onClose={() => setMode(null)}
        />
      )}
      {reading && <HowToPlay game={game} onClose={() => setReading(false)} />}
      {removing && (
        <Question
          title={removing.mode === "online" ? "Leave this game?" : "Delete this game?"}
          text={
            removing.mode !== "online"
              ? "It can't be brought back."
              : game.key === "pool" && removing.status === "playing"
                ? "The other player wins, and the game leaves your list."
                : "The game leaves your list."
          }
          no="Keep it"
          yes={removing.mode === "online" ? "Leave" : "Delete"}
          onNo={() => setRemoving(null)}
          onYes={remove}
          testId={`${game.key}-remove`}
        />
      )}
    </>
  );
};

export default MenuScreen;
