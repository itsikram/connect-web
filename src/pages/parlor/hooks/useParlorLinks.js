import { useCallback, useEffect, useMemo } from "react";
import { createDeviceTable, isDeviceGame } from "../lib/device";
import { useLudoSocket } from "../../ludo/hooks/useLudoSocket";

export const gamesKey = (key) => `parlor_${key}_games`;

/** Games on this device, kept for the signed-in account (utils/accountData). */
export const deviceStorage = (key) => ({
  load: () => {
    try {
      return JSON.parse(localStorage.getItem(gamesKey(key))) || [];
    } catch (_e) {
      return [];
    }
  },
  save: (records) => {
    try {
      localStorage.setItem(gamesKey(key), JSON.stringify(records));
    } catch (_e) {}
  },
});

/**
 * The two places a game can live: the server (online games, over the socket)
 * and this device (computer and Pass & play, no internet needed). Both speak
 * the same events, so a screen only asks for `linkFor(gameId)`.
 */
export const useParlorLinks = (game, me) => {
  const online = useLudoSocket(me || null);
  const table = useMemo(
    () => createDeviceTable({ game: game.definition, profileId: me, storage: deviceStorage(game.key) }),
    [game, me],
  );
  useEffect(() => () => table.close(), [table]);

  const askDevice = useCallback((event, payload = {}) => new Promise((resolve) => table.emit(event, payload, resolve)), [table]);
  const device = useMemo(
    () => ({ socket: table, socketRef: { current: table }, connected: true, request: askDevice, device: true }),
    [table, askDevice],
  );
  const linkFor = useCallback((gameId) => (isDeviceGame(gameId) ? device : online), [device, online]);

  return { online, device, linkFor };
};
