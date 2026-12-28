import React, { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate, useParams } from "react-router-dom";
import { resumeAudioFromGesture } from "../../utils/audioUnlock";
import { getSessionProfileId } from "../../utils/bootCache";
import { useGameSound } from "../../hooks/useGameSound";
import { renderSound } from "./lib/sounds";
import GameScreen from "./components/GameScreen";
import MenuScreen, { gamePath } from "./components/MenuScreen";
import { useParlorInvites } from "./hooks/useParlorInvites";
import { useParlorLinks } from "./hooks/useParlorLinks";
import "./Parlor.css";

const NOTICE_MS = 5000;

/** `<path>` is the menu of a game; `<path>/:gameId` opens one. `game` is its plug (see README.md). */
const ParlorGame = ({ game }) => {
  const params = useParams();
  const gameId = (params["*"] || "").split("/")[0] || null;
  const navigate = useNavigate();
  const myProfile = useSelector((state) => state.profile);
  // Offline the profile may not be loaded; the stored session still says who this is.
  const me = String(myProfile?._id || getSessionProfileId() || "");
  const links = useParlorLinks(game, me);
  const sound = useGameSound(game.sounds);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(""), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => setNotice(""), [gameId]);

  const openInvite = useCallback(
    (invite) => navigate(gamePath(game, invite.gameId), { state: { acceptInvite: true } }),
    [navigate, game],
  );
  const invites = useParlorInvites(game.key, {
    socket: links.online.socket,
    connected: links.online.connected,
    me,
    currentGameId: gameId,
    onAccept: openInvite,
    playSound: null,
  });

  if (!me) {
    return (
      <div className={`parlor-root ${game.key}-root`}>
        <main className="parlor-message">
          <h2>Sign in to play {game.name}</h2>
        </main>
      </div>
    );
  }

  const shared = { game, links, me, myProfile, sound, invites, notice, setNotice };
  return (
    <div className={`parlor-root ${game.key}-root`} onPointerDown={resumeAudioFromGesture}>
      {gameId ? <GameScreen key={gameId} gameId={gameId} {...shared} /> : <MenuScreen {...shared} />}
    </div>
  );
};

/** What `useGameSound` needs for a game; made once so it never changes. */
export const soundSet = (key) => ({ renderSound, storeKey: `${key}_sounds`, loose: { hit: 0.07, wall: 0.06, card: 0.05 } });

export default ParlorGame;
