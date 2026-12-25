import React, { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate, useParams } from "react-router-dom";
import { resumeAudioFromGesture } from "../../utils/audioUnlock";
import { useLudoSocket } from "../ludo/hooks/useLudoSocket";
import { useChessInvites } from "./hooks/useChessInvites";
import { useChessSound } from "./hooks/useChessSound";
import GameScreen from "./components/GameScreen";
import MenuScreen, { chessPath } from "./components/MenuScreen";
import { PieceDefs } from "./components/Piece";
import "./ChessGame.css";

const NOTICE_MS = 5000;

/** /chess-game is the menu; /chess-game/:gameId opens a game. */
const ChessGame = () => {
  const params = useParams();
  const gameId = (params["*"] || "").split("/")[0] || null;
  const navigate = useNavigate();
  const myProfile = useSelector((state) => state.profile);
  const me = myProfile?._id ? String(myProfile._id) : "";
  const conn = useLudoSocket(me || null);
  const sound = useChessSound();
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(""), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => setNotice(""), [gameId]);

  const openInvite = useCallback(
    (invite) => navigate(chessPath(invite.gameId), { state: { acceptInvite: true } }),
    [navigate],
  );
  const invites = useChessInvites({
    socket: conn.socket,
    connected: conn.connected,
    me,
    currentGameId: gameId,
    onAccept: openInvite,
    playSound: sound.play,
  });

  if (!me) {
    return (
      <div className="chess-root">
        <PieceDefs />
        <main className="chess-message">
          <h2 className="chess-message__title">Sign in to play chess</h2>
        </main>
      </div>
    );
  }

  const shared = { conn, me, myProfile, sound, invites, notice, setNotice };
  return (
    <div className="chess-root" onPointerDown={resumeAudioFromGesture}>
      <PieceDefs />
      {gameId ? <GameScreen key={gameId} gameId={gameId} {...shared} /> : <MenuScreen {...shared} />}
    </div>
  );
};

export default ChessGame;
