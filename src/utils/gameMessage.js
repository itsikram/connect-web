import { GAMES } from "../constants/games";

/** The server writes these when a host invites somebody (server/sockets/rooms/invitation.js). */
export const GAME_MESSAGE = "game";

export const isGameMessage = (msg) => msg?.messageType === GAME_MESSAGE;

/** One line for lists and alerts, without the address: "🎲 Let's play Ludo!" */
export const gameMessagePreview = (msg) => String(msg?.message || "").split("\n")[0].trim() || "🎲 Game invitation";

/**
 * The game an invitation in a chat leads to: { game, gameId, path }, or null.
 * Only the names of our games and an id are taken from the text, never the address.
 */
export const gameOfMessage = (msg) => {
  if (!isGameMessage(msg)) return null;
  const [, page, gameId] = /https?:\/\/[^\s/]+\/([a-z-]+)\/([A-Za-z0-9_-]{1,64})(?=\s|$)/.exec(String(msg.message || "")) || [];
  const game = GAMES.find(({ path }) => path === `/${page}`);
  return game ? { game, gameId, path: `${game.path}/${gameId}` } : null;
};
