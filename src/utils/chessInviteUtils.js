import { createInviteUtils } from "./createInviteUtils";

export const {
  getInviteKey: getChessInviteKey,
  markInviteHandled: markChessInviteHandled,
  isInviteHandled: isChessInviteHandled,
  setActiveGameId: setActiveChessGameId,
  getActiveGameId: getActiveChessGameId,
  clearActiveGameId: clearActiveChessGameId,
  clearHandledInvites: clearHandledChessInvites,
  isUserInGame: isUserInChessGame,
  shouldShowInviteAlert: shouldShowChessInviteAlert,
  resolveInviteNotifications: resolveChessInviteNotifications,
} = createInviteUtils("chess");
