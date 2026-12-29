import { useCallback, useEffect, useState } from "react";
import { keepAskingGameServer } from "../../utils/keepAskingGameServer";

/**
 * The room of a game that waits for players: its ID, and whether it has a
 * password. `open`: this player sits in the waiting room and is connected.
 *
 * room: null or { game, gameId, code, locked, isHost, password }
 * password: set on this screen; the server never says it again
 */
export const useGameRoom = ({ request, game, gameId, open }) => {
  const [room, setRoom] = useState(null);
  const [password, setKept] = useState("");

  useEffect(() => {
    if (!open || !gameId) return undefined;
    let stale = false;
    const stop = keepAskingGameServer(async () => {
      const result = await request("room:get", { game, gameId });
      if (!stale && result?.ok) setRoom(result.room || null);
      return result;
    });
    return () => {
      stale = true;
      stop();
    };
  }, [request, game, gameId, open]);

  /** "" takes the password away. */
  const setPassword = useCallback(
    async (next) => {
      const result = await request("room:password", { game, gameId, password: next });
      if (result?.ok && result.room) {
        setRoom(result.room);
        setKept(next);
      }
      return result;
    },
    [request, game, gameId],
  );

  return { room: open && room ? { ...room, password } : null, setPassword };
};
