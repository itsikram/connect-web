import React, { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Avatar, LEVEL_NAMES } from "./PlayerBar";
import Dialog from "./Dialog";
import Header from "./Header";
import MiniBoard from "./MiniBoard";
import NewGame, { MODES } from "./NewGame";
import { PieceArt } from "./Piece";
import { JoinRoomButton, JoinRoomDialog, useRoomInAddress } from "../../../components/GameRoom";
import { keepAskingGameServer } from "../../../utils/keepAskingGameServer";

export const chessPath = (gameId) => `/chess-game/${encodeURIComponent(gameId)}`;

const HERO = ["r", "n", "b", "q", "k", "b", "n", "r"];

const opponentOf = (game) => (game.players || []).find((p) => p.seat !== (game.mySeat >= 0 ? game.mySeat : 0));

const gameTitle = (game) => {
  const other = opponentOf(game);
  if (game.mode === "computer") return `Computer · ${LEVEL_NAMES[other?.level] || "Medium"}`;
  if (game.mode === "local") return `Pass & play with ${other?.name || "Player 2"}`;
  return other?.name || "Online game";
};

const gameStatus = (game) => {
  if (game.status === "lobby") return { text: "Waiting for a player", tone: "wait" };
  if (game.paused) return { text: "Paused", tone: "wait" };
  if (game.mode === "local") return { text: "In progress", tone: "ok" };
  return game.turnSeat === game.mySeat ? { text: "Your turn", tone: "turn" } : { text: "Their turn", tone: "ok" };
};

const PendingInvites = ({ invites, onAccept, onDecline }) =>
  invites.length > 0 && (
    <section className="chess-invites" aria-label="Invitations">
      {invites.map((invite) => (
        <div key={invite.gameId} className="chess-invite" data-testid="chess-invite">
          <Avatar player={{ name: invite.name, avatar: invite.avatar }} size="sm" />
          <p className="chess-invite__text">
            <strong>{invite.name || "A connect"}</strong> invited you to play
          </p>
          <button type="button" className="chess-btn chess-btn--small chess-btn--quiet" onClick={() => onDecline(invite)}>
            Decline
          </button>
          <button type="button" className="chess-btn chess-btn--small chess-btn--main" onClick={() => onAccept(invite)}>
            Play
          </button>
        </div>
      ))}
    </section>
  );

/** The first screen: a new game, invitations, and the games to go on with. */
const MenuScreen = ({ conn, me, myProfile, sound, invites, notice, setNotice }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { request, connected, socket } = conn;
  const roomInAddress = useRoomInAddress();
  const [mode, setMode] = useState(location.state?.newGame ? "online" : null);
  const [joining, setJoining] = useState(roomInAddress !== null);
  const [games, setGames] = useState(null);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState(null);

  // Notifications and older links point here with "?gameId=<id>". A link can
  // come from anybody, so the game asks before it takes a seat.
  const linked = new URLSearchParams(location.search).get("gameId");
  useEffect(() => {
    if (linked) navigate(chessPath(linked), { replace: true });
  }, [linked, navigate]);

  const refresh = useCallback(async () => {
    const result = await request("chess:games:get", {});
    if (result?.ok) setGames(Array.isArray(result.games) ? result.games : []);
    return result;
  }, [request]);

  useEffect(() => {
    return connected ? keepAskingGameServer(refresh) : undefined;
  }, [connected, refresh]);

  useEffect(() => {
    if (!socket) return undefined;
    const onGames = (payload) => setGames(Array.isArray(payload?.games) ? payload.games : []);
    socket.on("chess:games", onGames);
    socket.on("chess:seat:replaced", refresh);
    return () => {
      socket.off("chess:games", onGames);
      socket.off("chess:seat:replaced", refresh);
    };
  }, [socket, refresh]);

  const start = async (setup) => {
    if (creating) return;
    setCreating(true);
    const result = await request("chess:create", {
      ...setup,
      host: { name: myProfile?.fullName, avatar: myProfile?.profilePic, cover: myProfile?.coverPic },
    });
    setCreating(false);
    if (!result?.ok) {
      setNotice(result?.message || "Couldn't start the game. Try again.");
      setMode(null);
      return;
    }
    navigate(chessPath(result.gameId));
  };

  const remove = async () => {
    const game = removing;
    setRemoving(null);
    const result = await request("chess:leave", { gameId: game.gameId });
    if (!result?.ok && result?.error !== "not_found") setNotice(result?.message || "Couldn't remove the game.");
    refresh();
  };

  const givesUp = removing && removing.mode === "online" && removing.status === "playing";

  return (
    <>
      <Header
        title="Chess"
        onBack={() => navigate("/")}
        backLabel="Back to Connect"
        buttons={[
          { icon: sound.enabled ? "fa-volume-up" : "fa-volume-mute", label: "Sound", on: sound.enabled, onClick: sound.toggle },
        ]}
      />
      <main className="chess-menu">
        <section className="chess-hero" aria-hidden="true">
          <div className="chess-hero__board">
            {HERO.map((type, index) => (
              <span key={index} className="chess-hero__square">
                <span className="chess-hero__piece" style={{ animationDelay: `${index * 70}ms` }}>
                  <PieceArt type={type} color={index % 2 ? "b" : "w"} />
                </span>
              </span>
            ))}
          </div>
        </section>
        {notice && (
          <p className="chess-notice" role="alert">
            {notice}
          </p>
        )}
        <PendingInvites invites={invites.invites} onAccept={invites.accept} onDecline={invites.decline} />

        <section className="chess-modes" aria-label="New game">
          {MODES.map(({ id, title, text, piece }, index) => (
            <button
              key={id}
              type="button"
              className={`chess-mode chess-mode--${id}`}
              style={{ animationDelay: `${120 + index * 70}ms` }}
              onClick={() => {
                sound.play("click");
                setNotice("");
                setMode(id);
              }}
            >
              <span className="chess-mode__art" aria-hidden="true">
                <PieceArt type={piece[0]} color={piece[1]} />
              </span>
              <span className="chess-mode__title">{title}</span>
              <span className="chess-mode__text">{text}</span>
            </button>
          ))}
        </section>

        <JoinRoomButton
          onClick={() => {
            sound.play("click");
            setJoining(true);
          }}
        />

        <section className="chess-saved" aria-label="Your games">
          <h2 className="chess-saved__title">Your games</h2>
          {games === null && (
            <p className="chess-saved__none" role="status">
              {connected ? "Loading your games…" : "Connecting to the game server…"}
            </p>
          )}
          {games?.length === 0 && <p className="chess-saved__none">Games you start are saved here, on every device.</p>}
          <div className="chess-saved__list" data-testid="chess-your-games">
            {(games || []).map((game, index) => {
              const status = gameStatus(game);
              const mine = game.players?.[game.mySeat >= 0 ? game.mySeat : 0];
              return (
                <div key={game.gameId} className="chess-saved__game" style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}>
                  <button type="button" className="chess-saved__open" onClick={() => navigate(chessPath(game.gameId))}>
                    <MiniBoard fen={game.fen} flipped={mine?.color === "b"} lastMove={game.lastMove} />
                    <span className="chess-saved__text">
                      <span className="chess-saved__name">{gameTitle(game)}</span>
                      <span className={`chess-saved__status is-${status.tone}`}>{status.text}</span>
                      <span className="chess-saved__meta">
                        {game.ply > 0 ? `Move ${Math.floor(game.ply / 2) + 1}` : "Not started"}
                        {game.updatedAt ? ` · ${new Date(game.updatedAt).toLocaleDateString()}` : ""}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="chess-saved__remove"
                    onClick={() => setRemoving(game)}
                    aria-label={`Remove ${gameTitle(game)}`}
                  >
                    <i className="fas fa-times" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {joining && <JoinRoomDialog request={request} connected={connected} code={roomInAddress} onClose={() => setJoining(false)} />}
      {mode && <NewGame mode={mode} me={me} busy={creating || !connected} onStart={start} onClose={() => setMode(null)} />}
      {removing && (
        <Dialog
          title={givesUp ? "Give up this game?" : "Delete this game?"}
          text={givesUp ? `${opponentOf(removing)?.name || "The other player"} wins, and the game leaves your list.` : "It can't be brought back."}
          onClose={() => setRemoving(null)}
          testId="chess-remove"
          actions={
            <div className="chess-dialog__pair">
              <button type="button" className="chess-btn" onClick={() => setRemoving(null)}>
                Keep it
              </button>
              <button type="button" className="chess-btn chess-btn--danger" onClick={remove}>
                {givesUp ? "Give up" : "Delete"}
              </button>
            </div>
          }
        />
      )}
    </>
  );
};

export default MenuScreen;
