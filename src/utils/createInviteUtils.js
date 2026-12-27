import api from "../api/api";

/**
 * What this browser tab remembers about one game's invites (chess, carrom):
 * the ones already answered and the game that is open, so an invite is never
 * shown twice. `game` is the game's name in the storage keys and on the server.
 */
export const createInviteUtils = (game) => {
  const HANDLED_KEY = `${game}_handled_invites`;
  const ACTIVE_GAME_KEY = `${game}_active_game_id`;

  const getInviteKey = (gameId, from) => `${gameId}:${from || ""}`;

  const readHandledSet = () => {
    try {
      const raw = sessionStorage.getItem(HANDLED_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch (_) {
      return new Set();
    }
  };

  const writeHandledSet = (set) => {
    try {
      sessionStorage.setItem(HANDLED_KEY, JSON.stringify([...set]));
    } catch (_) {}
  };

  const markInviteHandled = (gameId, from) => {
    if (!gameId) return;
    const set = readHandledSet();
    set.add(getInviteKey(gameId, from));
    writeHandledSet(set);
  };

  const isInviteHandled = (gameId, from) => {
    if (!gameId) return false;
    return readHandledSet().has(getInviteKey(gameId, from));
  };

  const setActiveGameId = (gameId) => {
    if (!gameId) return;
    try {
      sessionStorage.setItem(ACTIVE_GAME_KEY, String(gameId));
    } catch (_) {}
  };

  const getActiveGameId = () => {
    try {
      return sessionStorage.getItem(ACTIVE_GAME_KEY) || "";
    } catch (_) {
      return "";
    }
  };

  const clearActiveGameId = () => {
    try {
      sessionStorage.removeItem(ACTIVE_GAME_KEY);
    } catch (_) {}
  };

  const clearHandledInvites = () => {
    try {
      sessionStorage.removeItem(HANDLED_KEY);
    } catch (_) {}
  };

  const isUserInGame = (gameId) => {
    if (!gameId) return false;
    return getActiveGameId() === String(gameId);
  };

  const shouldShowInviteAlert = (gameId, from, invite = null) => {
    if (!gameId) return false;
    if (invite?.reinvite === true) return true;
    if (isInviteHandled(gameId, from)) return false;
    if (isUserInGame(gameId)) return false;
    return true;
  };

  const resolveInviteNotifications = async (gameId, inviterId) => {
    if (!gameId) return;
    try {
      await api.post(`/notification/resolve-${game}-invite`, {
        gameId,
        inviterId,
      });
    } catch (_e) {
      // Local handled/active-game checks still hide the invite if this fails.
    }
  };

  return {
    getInviteKey,
    markInviteHandled,
    isInviteHandled,
    setActiveGameId,
    getActiveGameId,
    clearActiveGameId,
    clearHandledInvites,
    isUserInGame,
    shouldShowInviteAlert,
    resolveInviteNotifications,
  };
};
